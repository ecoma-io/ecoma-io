// Package gitrun là điểm spawn git duy nhất của devtools. Mặc định env bị
// scrub GIT_*: tiến trình chính có thể kế thừa GIT_DIR/GIT_WORK_TREE stale từ
// hook cha và giá trị đó thắng -C, khiến lệnh chạy nhầm repo. Consumer vốn là
// process con trực tiếp của git (hook) dùng biến thể Inherited: env GIT_* do
// git export là ngữ cảnh chính thức của lệnh commit đang chạy.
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

// configEnvKeep là biến GIT_* được giữ lại qua scrub: con trỏ file config của
// developer, không phải trạng thái repo — scrub phải chống GIT_DIR thắng -C,
// còn cấm GIT_CONFIG_GLOBAL thì gate config đọc cấu hình ký sai người.
var configEnvKeep = map[string]bool{
	"GIT_CONFIG_GLOBAL":   true,
	"GIT_CONFIG_SYSTEM":   true,
	"GIT_CONFIG_NOSYSTEM": true,
}

// Env trả environ đã scrub GIT_* trừ các con trỏ config (configEnvKeep).
// Dùng cho consumer spawn tiến trình KHÔNG phải git từ trong hook — ví dụ job
// `pnpm exec nx affected`: GIT_DIR/GIT_WORK_TREE do git export cho hook là
// ngữ cảnh của devtools, rò vào process con sẽ khiến mọi lệnh git của test
// runner đọc nhầm repo của commit đang chạy thay vì repo fixture của nó.
func Env() []string {
	environ := os.Environ()
	kept := environ[:0]
	for _, entry := range environ {
		name, _, _ := strings.Cut(entry, "=")
		if !strings.HasPrefix(entry, "GIT_") || configEnvKeep[name] {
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
	return spawn(ctx, dir, stdin, Env(), args...)
}

// ExecInherited là biến thể của Exec cho consumer chạy như process con trực
// tiếp của git (hook): giữ nguyên env kế thừa vì GIT_INDEX_FILE của partial
// commit (`git commit` lẫn `-a` đều export sang next-index) và GIT_DIR do git
// export là ngữ cảnh chính thức — scrub ở đây khiến `git add` ghi vào index
// thật đang bị git khoá (fatal index.lock) và `git diff --cached` đọc nhầm
// nội dung commit.
func ExecInherited(ctx context.Context, dir, stdin string, args ...string) (string, int, error) {
	return spawn(ctx, dir, stdin, os.Environ(), args...)
}

func spawn(ctx context.Context, dir, stdin string, environ []string, args ...string) (string, int, error) {
	gctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	// #nosec G204 -- Why: argv là git plumbing cố định tại call site (config,
	// rev-parse, rev-list, cat-file, diff, ls-files, check-ignore) và duy nhất
	// `add` nối thêm danh sách file, mỗi path được bọc tiền tố `:(literal)`
	// để pathspec magic không diễn giải lại tên file; dir là workspace root
	// hoặc repo root resolve từ git. Safety: không shell, exec trực tiếp
	// binary git. Scope: điểm spawn git duy nhất của project devtools, thay
	// bốn helper copy rải rác.
	cmd := exec.CommandContext(gctx, "git", args...)
	cmd.Dir = dir
	cmd.Env = environ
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

// RunInherited là biến thể nghiêm ngặt của ExecInherited: exit khác 0 hay
// spawn hỏng đều là lỗi, chỉ stdout được trả về.
func RunInherited(ctx context.Context, dir string, args ...string) (string, error) {
	out, _, err := ExecInherited(ctx, dir, "", args...)
	return out, err
}
