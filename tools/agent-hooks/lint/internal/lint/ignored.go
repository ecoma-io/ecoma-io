package lint

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// configEnvKeep là biến GIT_* được giữ lại qua scrub: con trỏ file config của
// developer, không phải trạng thái repo — scrub phải chống GIT_DIR stale kế
// thừa từ tiến trình cha thắng cwd khiến check-ignore đọc nhầm repo.
var configEnvKeep = map[string]bool{
	"GIT_CONFIG_GLOBAL":   true,
	"GIT_CONFIG_SYSTEM":   true,
	"GIT_CONFIG_NOSYSTEM": true,
}

func gitEnv(base []string) []string {
	environ := base
	if environ == nil {
		environ = os.Environ()
	}
	scrubbed := make([]string, 0, len(environ))
	for _, entry := range environ {
		name, _, _ := strings.Cut(entry, "=")
		if !strings.HasPrefix(entry, "GIT_") || configEnvKeep[name] {
			scrubbed = append(scrubbed, entry)
		}
	}
	return scrubbed
}

// FilterIgnored giữ lại các file trong files không nằm trong vùng gitignore
// của repo root (file mới chưa stage nhưng không bị ignore vẫn được giữ),
// đúng thứ tự đầu vào. check-ignore thoát 1 khi không có path nào bị ignore
// — đó là kết quả hợp lệ chứ không phải lỗi. Trả lỗi khi git không chạy nổi
// — caller quyết định chính sách fail-open.
func FilterIgnored(run RunToolFn, root string, env []string, files []string) ([]string, error) {
	if len(files) == 0 {
		return []string{}, nil
	}

	rels := make([]string, len(files))
	for i, file := range files {
		relative, err := filepath.Rel(root, file)
		if err != nil {
			return nil, fmt.Errorf("rel %q under %q: %w", file, root, err)
		}
		rels[i] = filepath.ToSlash(relative)
	}

	// Path đi qua stdin thay vì argv: check-ignore không hỗ trợ pathspec magic
	// :(literal), còn stdin -z nhận path thuần và in out NUL-separated — tên
	// file chứa glob ký tự hay non-ASCII không bị diễn giải lại.
	result := run([]string{"git", "check-ignore", "-z", "--stdin"}, root, gitEnv(env), strings.Join(rels, "\x00")+"\x00")
	if !result.Spawned || (result.Exit != 0 && result.Exit != 1) {
		status := "signal"
		if result.Spawned {
			status = strconv.Itoa(result.Exit)
		}
		detail := strings.TrimSpace(result.Stderr)
		if detail == "" {
			detail = strings.TrimSpace(result.Stdout)
		}
		return nil, fmt.Errorf("git check-ignore exit %s: %s", status, detail)
	}

	ignored := make(map[string]bool, len(files))
	if result.Exit == 0 {
		for entry := range strings.SplitSeq(result.Stdout, "\x00") {
			if entry != "" {
				ignored[filepath.ToSlash(entry)] = true
			}
		}
	}

	var kept []string
	for i, file := range files {
		if !ignored[rels[i]] {
			kept = append(kept, file)
		}
	}
	return kept, nil
}
