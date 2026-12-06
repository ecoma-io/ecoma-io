// Package payload parse payload JSON của hook PostToolUse và trích danh sách
// file bị đụng tới.
//
// Payload chuẩn Claude Code/OpenCode: `{ tool_name, tool_input, cwd }` với
// `tool_input` mang path ở field khác nhau tuỳ tool (`file_path` cho
// Edit/Write, `path` cho một số tool V2, `notebook_path` cho NotebookEdit,
// `files[]`/`edits[]` cho tool dạng danh sách). Tool dạng patch không có
// field path mà mang nội dung unified diff (`patch`/`diff`/`content`), nên
// path được bóc từ header `+++` của diff. Chỉ giữ file tồn tại, là file
// thường và nằm trong project root; file ngoài root không thuộc quyền của
// hook này.
package payload

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// Payload là subset payload hook mà lint cần.
type Payload struct {
	ToolInput map[string]any `json:"tool_input"`
}

// ReadPayload đọc payload JSON từ stdin; JSON hỏng hoặc rỗng coi như không
// có gì để làm.
func ReadPayload(reader io.Reader) Payload {
	text, err := io.ReadAll(reader)
	if err != nil {
		return Payload{}
	}

	var payload Payload
	if err := json.Unmarshal(text, &payload); err != nil {
		return Payload{}
	}
	return payload
}

// patchTextFields là field mang nội dung diff thay vì path tường minh.
var patchTextFields = []string{"patch", "diff", "content"}

// rawPathField là các field path đơn của tool_input, theo thứ tự xuất hiện.
var rawPathFields = []string{"path", "filePath", "file_path", "notebook_path"}

// rawListFields là các field danh sách path/object của tool_input.
var rawListFields = []string{"files", "edits"}

var lineBreakPattern = regexp.MustCompile(`\r?\n`)

var diffShapePattern = regexp.MustCompile(`(?m)^diff --|^@+ -`)

var diffEscapePattern = regexp.MustCompile(`\\(["\\])`)

// RawPathsFromToolInput trích các giá trị path thô từ `tool_input`, bất kể
// field nào tool dùng.
//
// Trả về chuỗi thô (có thể relative), chưa resolve; việc resolve thuộc
// ExtractHookFiles để dễ test logic root-boundary riêng.
func RawPathsFromToolInput(toolInput map[string]any) []string {
	var raw []string

	for _, field := range rawPathFields {
		if value, ok := toolInput[field].(string); ok {
			raw = append(raw, value)
		}
	}

	for _, field := range rawListFields {
		list, ok := toolInput[field].([]any)
		if !ok {
			continue
		}
		for _, entry := range list {
			switch typed := entry.(type) {
			case string:
				raw = append(raw, typed)
			case map[string]any:
				for _, subField := range []string{"path", "filePath", "file_path"} {
					if value, ok := typed[subField].(string); ok {
						raw = append(raw, value)
					}
				}
			}
		}
	}

	// `content` kèm path field tường minh là nội dung MỚI của file đó chứ
	// không phải patch đã áp dụng: dòng `+++ b/...` bên trong (markdown có
	// fenced diff, source code) chỉ là text, bóc ra sẽ lint nhầm file không
	// hề bị đụng tới.
	hasExplicitPath := false
	for _, field := range rawPathFields {
		if _, ok := toolInput[field].(string); ok {
			hasExplicitPath = true
			break
		}
	}
	for _, field := range patchTextFields {
		value, ok := toolInput[field].(string)
		if !ok {
			continue
		}
		if field == "content" && hasExplicitPath {
			continue
		}
		raw = append(raw, PathsFromDiffText(value)...)
	}

	return raw
}

// PathsFromDiffText bóc path đích của mỗi file trong unified diff từ header
// `+++` (path mới sau khi patch; file bị xoá là `/dev/null`). Diff chuẩn
// luôn có dòng `diff --` (kể cả combined `diff --cc`) hoặc hunk `@@`/`@@@` —
// thiếu cả hai nghĩa là text không phải diff (ví dụ `content` là nội dung
// file thường có dòng trùng ngẫu nhiên) nên bỏ qua, tránh bóc nhầm path từ
// nội dung file.
func PathsFromDiffText(text string) []string {
	if !diffShapePattern.MatchString(text) {
		return []string{}
	}

	var paths []string
	for _, line := range lineBreakPattern.Split(text, -1) {
		if !strings.HasPrefix(line, "+++ ") {
			continue
		}
		target := line[len("+++ "):]
		if idx := strings.IndexByte(target, '\t'); idx >= 0 {
			target = target[:idx]
		}
		target = UnquoteDiffPath(target)
		target = strings.TrimPrefix(target, "b/")
		if target == "" || target == "/dev/null" {
			continue
		}
		paths = append(paths, target)
	}
	return paths
}

// UnquoteDiffPath xử lý git C-quote path chứa ký tự đặc biệt
// (`+++ "b/x y.ts"`): bóc dấu quote bao quanh và revert escape `\"`/`\\`,
// nếu không path không khớp file thật trên đĩa. Escape khác (`\t`...) giữ
// nguyên vì hiếm và an toàn hơn đoán sai.
func UnquoteDiffPath(target string) string {
	if len(target) < 2 || !strings.HasPrefix(target, `"`) || !strings.HasSuffix(target, `"`) {
		return target
	}
	return diffEscapePattern.ReplaceAllString(target[1:len(target)-1], "$1")
}

// ExtractHookFiles resolve các path trong payload theo root, lọc theo ranh
// giới root và chỉ giữ file thường đang tồn tại; dedupe giữ thứ tự xuất hiện
// đầu tiên.
func (p Payload) ExtractHookFiles(root string) []string {
	normalizedRoot, err := filepath.Abs(root)
	if err != nil {
		return []string{}
	}

	seen := map[string]bool{}
	var files []string

	for _, value := range RawPathsFromToolInput(p.ToolInput) {
		absolute := resolveUnderRoot(normalizedRoot, value)

		// Bỏ file nằm ngoài project root (resolve đã gộp `..` nên so sánh
		// prefix an toàn) và chính root.
		if absolute == normalizedRoot || !strings.HasPrefix(absolute, normalizedRoot+string(filepath.Separator)) {
			continue
		}

		stat, err := os.Stat(absolute)
		if err != nil || !stat.Mode().IsRegular() {
			continue
		}

		if !seen[absolute] {
			seen[absolute] = true
			files = append(files, absolute)
		}
	}

	return files
}

// resolveUnderRoot tương đương path.resolve(root, value): path tuyệt đối được
// clean giữ nguyên, path tương đối được ghép vào root rồi clean.
func resolveUnderRoot(root, value string) string {
	if filepath.IsAbs(value) {
		return filepath.Clean(value)
	}
	return filepath.Join(root, value)
}
