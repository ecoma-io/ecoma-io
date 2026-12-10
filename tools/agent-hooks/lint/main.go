// lint là hook PostToolUse của agent (Claude Code, OpenCode).
//
// Đọc payload JSON từ stdin và ủy thác devtools CLI chạy `lint --fix` (xem
// internal/lint) format + lint các file vừa sửa bằng cùng bộ định tuyến với
// hook pre-commit của devtools. Chỉ file trong workspace và không nằm trong
// vùng gitignore mới được xử lý. Exit code: 0 = ok hoặc lỗi tool/formatter (không
// chặn); 2 = còn lỗi lint không tự sửa được.
package main

import (
	"flag"
	"os"

	"ecoma.io/tools/agent-hooks/lint/internal/lint"
	"ecoma.io/tools/agent-hooks/lint/internal/payload"
	"ecoma.io/tools/agent-hooks/lint/internal/root"
)

func main() {
	rootFlag := flag.String("root", "", "Project root (default: workspace root walk-up from cwd)")
	flag.Parse()

	rootDir := *rootFlag
	if rootDir == "" {
		rootDir = root.Resolve(".")
	}

	payload := payload.ReadPayload(os.Stdin)
	os.Exit(lint.RunLint(payload, lint.Options{Root: rootDir}))
}
