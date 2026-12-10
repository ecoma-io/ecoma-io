// Package lint ủy thác toàn bộ định tuyến + thực thi cho devtools CLI
// (`go run ./tools/cli/devtools lint --fix`), nguồn sự thật duy nhất về ranh
// giới format/lint nằm trong toolchain.yaml ở workspace root — hook này
// không giữ bảng glob riêng.
//
// Nguyên tắc xử lý lỗi (chính sách của hook):
//   - Run `files-failed` (còn lỗi lint/tool không tự sửa được, gồm cả SQL
//     thiếu dialect suffix): chặn agent với exit 2.
//   - Run `tool-error` / `formatter-failed` (binary thiếu, tool crash,
//     formatter parse-fail): chỉ report, không chặn — file parse-fail đã bị
//     linter cùng pipeline chặn ở dạng files-failed.
//   - Bản thân devtools hỏng (không spawn được, thoát non-zero không có
//     JSON): report và không chặn, cùng chính sách fail-open khi tool lỗi.
//   - Bộ lọc gitignore hỏng (repo hỏng, git thiếu): report và chạy trên
//     danh sách gốc — chỉ file ngoài vùng gitignore mới được lint khi filter
//     khỏe.
package lint

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"

	"ecoma.io/tools/agent-hooks/lint/internal/payload"
)

// RunToolFn là runner có thể inject để test; runner thật spawn process con.
// stdin truyền nguyên vào process (chuỗi rỗng = không ghi stdin).
type RunToolFn func(argv []string, cwd string, env []string, stdin string) RunResult

// RunResult là kết quả một lần spawn tool.
type RunResult struct {
	// Exit là exit code; âm khi process bị signal hoặc không spawn được.
	Exit    int
	Stdout  string
	Stderr  string
	Spawned bool
}

// Options cấu hình một lần chạy RunLint.
type Options struct {
	// Root là thư mục gốc project; paths ngoài thư mục này bị bỏ qua.
	Root string
	// Env truyền thẳng cho process devtools; nil nghĩa là kế thừa process hiện tại.
	Env []string
	// RunTool thay runner thật (test); nil dùng spawn thật.
	RunTool RunToolFn
	// Report thay kênh report (test); nil in stderr.
	Report func(message string)
}

// ExitOK và ExitBlock là exit code cho hook.
const (
	ExitOK    = 0
	ExitBlock = 2
)

type devtoolsRunJSON struct {
	Class  string `json:"class"`
	Tool   string `json:"tool"`
	Status string `json:"status"`
	Exit   int    `json:"exit"`
	Output string `json:"output"`
}

type devtoolsResultJSON struct {
	Runs []devtoolsRunJSON `json:"runs"`
}

// RunLint đọc payload, trích file và chạy devtools lint --fix một lần duy
// nhất; trả về exit code cho hook.
func RunLint(payload payload.Payload, options Options) int {
	report := options.Report
	if report == nil {
		report = func(message string) { fmt.Fprintln(os.Stderr, message) }
	}
	runTool := options.RunTool
	if runTool == nil {
		runTool = SpawnTool
	}

	files := payload.ExtractHookFiles(options.Root)
	kept, err := FilterIgnored(runTool, options.Root, options.Env, files)
	if err != nil {
		report(fmt.Sprintf("[git] ignored-file filter failed (fail-open): %v", err))
	} else {
		files = kept
	}
	if len(files) == 0 {
		return ExitOK
	}

	argv := append([]string{
		"go", "run", "./tools/cli/devtools", "lint", "--fix",
		"--root", options.Root, "--result", "json",
	}, files...)
	result := runTool(argv, options.Root, options.Env, "")

	var parsed devtoolsResultJSON
	if err := json.Unmarshal([]byte(result.Stdout), &parsed); err != nil {
		// devtools không chạy tới nổi (manifest lỗi, go thiếu, crash): cùng
		// chính sách fail-open của tool-error.
		status := "signal"
		if result.Spawned && result.Exit >= 0 {
			status = strconv.Itoa(result.Exit)
		}
		detail := result.Stderr
		if detail == "" {
			detail = result.Stdout
		}
		report(fmt.Sprintf("[devtools] lint pipeline failed (exit %s):\n%s", status, detail))
		return ExitOK
	}

	exitCode := ExitOK
	for _, run := range parsed.Runs {
		if run.Status == "" || run.Status == "ok" {
			continue
		}
		report(fmt.Sprintf("[devtools] %s (%s) %s exit=%d:\n%s", run.Tool, run.Class, run.Status, run.Exit, run.Output))
		if run.Status == "files-failed" {
			exitCode = ExitBlock
		}
	}
	return exitCode
}

// SpawnTool chạy process con với stdout/stderr bắt riêng: stdout mang JSON kết
// quả, stderr mang log của tool; gộp một buffer thì JSON parse luôn fail.
func SpawnTool(argv []string, cwd string, env []string, stdin string) RunResult {
	if len(argv) == 0 {
		return RunResult{Exit: -1, Spawned: false}
	}
	// #nosec G204 -- argv[0] là "go" hoặc "git" cố định và các tham số do hook
	// tự cấu hình (root, danh sách file từ payload), không phải input người
	// dùng thực thi trực tiếp.
	command := exec.CommandContext(context.Background(), argv[0], argv[1:]...)
	command.Dir = cwd
	if env != nil {
		command.Env = env
	}
	if stdin != "" {
		command.Stdin = strings.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	command.Stdout = &stdout
	command.Stderr = &stderr

	err := command.Run()
	result := RunResult{Stdout: stdout.String(), Stderr: stderr.String(), Spawned: true, Exit: 0}
	if err != nil {
		if exitErr, ok := errors.AsType[*exec.ExitError](err); ok {
			result.Exit = exitErr.ExitCode()
		} else {
			result.Spawned = false
			result.Exit = -1
			result.Stderr = strings.TrimSpace(err.Error())
		}
	}
	return result
}
