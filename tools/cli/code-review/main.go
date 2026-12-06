// Command ecoma-code-review chạy một lần code review bằng LLM trên diff
// hiện tại của repository và xuất kết quả ra stdout hoặc file.
package main

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/signal"
	"strings"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/output"
	"ecoma.io/tools/cli/code-review/internal/report"
)

func main() {
	os.Exit(run(os.Args[1:]))
}

// run là luồng chính, tách ra để trả exit code thay vì gọi os.Exit trực
// tiếp. Pre-scan --help trước khi config.Parse kịp đòi --model.
func run(args []string) int {
	for _, arg := range args {
		if arg == "--help" || arg == "-h" {
			writeUsage(os.Stdout)
			return 0
		}
	}

	cfg, err := config.Parse(args, os.Getenv)
	if err != nil {
		return usageError(err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()

	res, err := report.Run(ctx, cfg, os.Stdout, os.Stderr)
	if err != nil {
		if strings.HasPrefix(err.Error(), "usage:") {
			return usageError(err)
		}
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		return 1
	}

	renderer, err := output.New(cfg.Format)
	if err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		return 2
	}

	var out io.Writer = os.Stdout
	var file *os.File
	if cfg.Output != "-" {
		// #nosec G304 -- ghi ra file do người dùng chỉ định qua --output
		// là mục đích của cờ; lỗi mở file được báo làm exit 1.
		file, err = os.Create(cfg.Output)
		if err != nil {
			fmt.Fprintf(os.Stderr, "error: %v\n", err)
			return 1
		}
		out = file
	}
	if err := renderer.Render(res, out); err != nil {
		fmt.Fprintf(os.Stderr, "error: %v\n", err)
		return 1
	}
	// Đóng tường minh (không defer) để lỗi ghi đĩa cuối cùng vẫn đổi exit
	// code thay vì bị nuốt.
	if file != nil {
		if err := file.Close(); err != nil {
			fmt.Fprintf(os.Stderr, "error: %v\n", err)
			return 1
		}
	}
	return report.ExitCode(res)
}

// usageError in lỗi và usage text ra stderr rồi trả exit code 2.
func usageError(err error) int {
	fmt.Fprintln(os.Stderr, err)
	writeUsage(os.Stderr)
	return 2
}

// writeUsage in usage text do FlagSet của config.Parse sinh ra. Parse với
// "-h" trả error chứa nguyên văn usage, tận dụng lại để không copy danh
// sách cờ.
func writeUsage(w io.Writer) {
	if _, err := config.Parse([]string{"-h"}, func(string) string { return "" }); err != nil {
		// Viết usage không kiểm lỗi: writer là stdout/stderr, hỏng thì không
		// còn kênh nào để báo.
		_, _ = fmt.Fprint(w, err)
	}
}
