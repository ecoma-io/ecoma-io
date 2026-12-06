// Package root resolve workspace root bằng walk-up tìm nx.json thay vì biến
// môi trường (OPENCODE_PROJECT_DIR / CLAUDE_PROJECT_DIR). Nếu cwd nằm ngoài
// workspace, trả về cwd: hook lint khi đó lọc hết file (no-op, không block).
package root

import (
	"os"
	"path/filepath"
)

// Resolve đi từ start đi ngược lên ancestor tới khi thấy nx.json; không thấy
// thì trả về start.
func Resolve(start string) string {
	dir, err := filepath.Abs(start)
	if err != nil {
		return start
	}
	for {
		if _, err := os.Stat(filepath.Join(dir, "nx.json")); err == nil {
			return dir
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			return start
		}
		dir = parent
	}
}
