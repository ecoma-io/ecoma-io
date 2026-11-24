package engine

import (
	"fmt"
	"path/filepath"

	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/route"
)

// Status phân loại kết quả một run.
type Status string

// Trạng thái run: ok = sạch; files-failed = tool còn vi phạm trên file; tool-error = binary thiếu/crash; formatter-failed = formatter thoát non-zero.
const (
	StatusOK              Status = "ok"
	StatusFilesFailed     Status = "files-failed"
	StatusToolError       Status = "tool-error"
	StatusFormatterFailed Status = "formatter-failed"
)

// Mode là pipeline được yêu cầu.
type Mode string

// Các mode: format-write là ghi tại chỗ của lefthook pre-commit; format-check chỉ kiểm cho pre-push; lint-fix là format-write rồi lint --fix cho agent-hooks; lint-check là lint thuần không ghi, cacheable cho target `lint` của Nx.
const (
	ModeFormatWrite Mode = "format-write"
	ModeFormatCheck Mode = "format-check"
	ModeLintFix     Mode = "lint-fix"
	ModeLintCheck   Mode = "lint-check"
)

// Run là kết quả một lần gọi tool.
type Run struct {
	Class  string   `json:"class"`
	Tool   string   `json:"tool"`
	Mode   Mode     `json:"mode"`
	Status Status   `json:"status"`
	Exit   int      `json:"exit"`
	Dir    string   `json:"dir,omitempty"`
	Files  []string `json:"files,omitempty"`
	Output string   `json:"output,omitempty"`
}

// Result là toàn bộ kết quả pipeline, xuất ra qua --result json.
type Result struct {
	Runs []Run `json:"runs"`
}

// ExitCode rút ra exit code cho mode. Mode format và lint-check chặn mọi
// status không-ok (kể cả tool-error: binary thiếu phải làm hỏng gate thay vì
// lặng lẽ bỏ qua). Mode lint-fix chỉ files-failed mới chặn — formatter-failed
// và tool-error để consumer quyết qua result JSON (policy của agent-hooks:
// chỉ lỗi lint còn sót mới chặn agent).
func (r *Result) ExitCode(mode Mode) int {
	for _, run := range r.Runs {
		if mode == ModeLintFix {
			if run.Status == StatusFilesFailed {
				return 1
			}
			continue
		}
		if run.Status != StatusOK {
			return 1
		}
	}
	return 0
}

// Execute chạy pipeline cho files. File path tuyệt đối hoặc tương đối root
// đều được chấp nhận; routing chạy trên đường dẫn relative-to-root dạng
// slash. baseEnv là env kế thừa cho process con.
func Execute(m *manifest.Manifest, mode Mode, root string, files []string, baseEnv []string, spawn SpawnFn) (*Result, error) {
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, fmt.Errorf("resolve root: %w", err)
	}
	// Route và spec đều dùng đường dẫn tuyệt đối (glob `**/` khớp prefix
	// nào cũng được); chỉ output JSON mới rel về root.
	absFiles := make([]string, 0, len(files))
	for _, file := range files {
		if !filepath.IsAbs(file) {
			file = filepath.Join(absRoot, file)
		}
		absFiles = append(absFiles, file)
	}

	groups, err := route.Route(m, absFiles)
	if err != nil {
		return nil, fmt.Errorf("route: %w", err)
	}

	formatClasses, lintClasses, err := buildSpecs(m, mode, absRoot, groups)
	if err != nil {
		return nil, err
	}

	result := &Result{}
	// Phase format song song giữa các class (file set rời nhau), chốt barrier
	// trước phase lint để linter thấy nội dung đã format.
	result.Runs = append(result.Runs, execute(formatClasses, absRoot, baseEnv, spawn)...)
	result.Runs = append(result.Runs, execute(lintClasses, absRoot, baseEnv, spawn)...)
	return result, nil
}
