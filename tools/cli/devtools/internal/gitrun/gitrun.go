// Package gitrun là điểm spawn git duy nhất của devtools: env đã scrub GIT_*
// (git export GIT_DIR/GIT_WORK_TREE... cho hooks và giá trị đó thắng -C, khiến
// lệnh chạy nhầm repo) kèm ngân sách thời gian cho một spawn.
package gitrun

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"
)

// budget là ngân sách một spawn git; gate và hook chạy git nên phải có giới hạn.
const budget = 30 * time.Second

func env() []string {
	env := os.Environ()
	kept := env[:0]
	for _, entry := range env {
		if !strings.HasPrefix(entry, "GIT_") {
			kept = append(kept, entry)
		}
	}
	return kept
}

// Exec chạy git trong dir với stdin tuỳ chọn, trả (stdout, exitCode, err).
// exitCode có nghĩa khi err là *exec.ExitError; err khác nil khi git exit khác
// 0 hoặc spawn hỏng — consumer phân loại theo exitCode (vd exit 1 của
// check-ignore là kết quả hợp lệ chứ không phải lỗi).
func Exec(ctx context.Context, dir, stdin string, args ...string) (string, int, error) {
	gctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	// #nosec G204 -- Why: argv là git plumbing cố định tại call site (config,
	// rev-parse, rev-list, cat-file, diff, ls-files, check-ignore) và duy nhất
	// `add --` nối thêm danh sách file được bảo vệ bởi terminator `--`; dir là
	// workspace root hoặc repo root resolve từ git. Safety: không shell, exec
	// trực tiếp binary git với env đã scrub GIT_*. Scope: điểm spawn git duy
	// nhất của project devtools, thay bốn helper copy rải rác.
	cmd := exec.CommandContext(gctx, "git", args...)
	cmd.Dir = dir
	cmd.Env = env()
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		if exitErr, ok := errors.AsType[*exec.ExitError](err); ok {
			detail := strings.TrimSpace(stderr.String())
			if detail == "" {
				detail = err.Error()
			}
			return stdout.String(), exitErr.ExitCode(), fmt.Errorf("git %s: %s", strings.Join(args, " "), detail)
		}
		return "", 0, fmt.Errorf("git %s: %w", strings.Join(args, " "), err)
	}
	return stdout.String(), 0, nil
}

// Run là biến thể nghiêm ngặt của Exec: exit khác 0 hay spawn hỏng đều là lỗi,
// chỉ stdout được trả về.
func Run(ctx context.Context, dir string, args ...string) (string, error) {
	out, _, err := Exec(ctx, dir, "", args...)
	return out, err
}
