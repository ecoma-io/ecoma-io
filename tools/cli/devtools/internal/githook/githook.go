// Package githook chạy job của git hook khai báo trong toolchain.yaml và cài
// shim hook vào thư mục hooks mà git báo cáo. Shim chỉ là delegator
// `go run ./tools/cli/devtools githook <name> "$@"` — bảng hook → job là
// manifest, không nằm trong shim.
package githook

import (
	"bytes"
	"context"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// hookArgRe nhận tham số vị trí `{1}`..`{9}`; placeholderRe nhận mọi cú pháp
// `{...}` để từ chối placeholder lạ thay vì truyền nguyên văn vào argv.
var (
	hookArgRe      = regexp.MustCompile(`^\{([1-9])\}$`)
	placeholderRe  = regexp.MustCompile(`^\{.*\}$`)
	stagedFilesArg = "{staged_files}"
)

// ExpandRun biến một dòng `run` của manifest thành argv: tách theo khoảng
// trắng, `{staged_files}` nở thành một argv element mỗi file staged (rỗng thì
// biến mất), `{N}` lấy tham số vị trí của hook, placeholder lạ là lỗi cấu
// hình — fail closed thay vì truyền nguyên văn.
func ExpandRun(run string, staged, hookArgs []string) ([]string, error) {
	var argv []string
	for field := range strings.FieldsSeq(run) {
		switch {
		case field == stagedFilesArg:
			argv = append(argv, staged...)
		case hookArgRe.MatchString(field):
			n, _ := strconv.Atoi(hookArgRe.FindStringSubmatch(field)[1])
			if n > len(hookArgs) {
				return nil, fmt.Errorf("placeholder {%d} has no argument (the hook received %d)", n, len(hookArgs))
			}
			argv = append(argv, hookArgs[n-1])
		case placeholderRe.MatchString(field):
			return nil, fmt.Errorf("unknown placeholder %q (only {staged_files} and {1}..{9} are supported)", field)
		default:
			argv = append(argv, field)
		}
	}
	return argv, nil
}

// Run chạy mọi job của hook tên name trong root, trả exit code hook. Tuần tự
// dừng ở job fail đầu tiên; parallel chạy hết và gom mọi fail. Lỗi expansion
// hoặc git cũng là fail hook (exit 1).
func Run(ctx context.Context, def manifest.GitHook, root, name string, hookArgs []string) int {
	var (
		once       sync.Once
		staged     []string
		stagedErr  error
		stagedOnce = func() ([]string, error) {
			once.Do(func() { staged, stagedErr = listStagedFiles(ctx, root) })
			return staged, stagedErr
		}
	)
	runJob := func(job manifest.HookJob) error {
		var staged []string
		if strings.Contains(job.Run, stagedFilesArg) || job.StageFixed {
			loaded, err := stagedOnce()
			if err != nil {
				return err
			}
			staged = loaded
		}
		argv, err := ExpandRun(job.Run, staged, hookArgs)
		if err != nil {
			return err
		}
		if err := spawn(ctx, root, argv); err != nil {
			return err
		}
		if job.StageFixed && len(staged) > 0 {
			return stageFiles(ctx, root, staged)
		}
		return nil
	}
	if def.Parallel {
		errs := make([]error, len(def.Jobs))
		var wg sync.WaitGroup
		for i, job := range def.Jobs {
			wg.Add(1)
			go func(i int, job manifest.HookJob) {
				defer wg.Done()
				errs[i] = runJob(job)
			}(i, job)
		}
		wg.Wait()
		failed := false
		for i, err := range errs {
			failed = report(name, def.Jobs[i].Name, err) || failed
		}
		if failed {
			return 1
		}
		return 0
	}
	for _, job := range def.Jobs {
		if err := runJob(job); err != nil {
			report(name, job.Name, err)
			return 1
		}
	}
	return 0
}

// report in một job fail ra stderr; trả true khi err khác nil để caller gom
// trạng thái fail mà không nhánh logic.
func report(hook, job string, err error) bool {
	if err == nil {
		return false
	}
	_, _ = fmt.Fprintf(os.Stderr, "[devtools] githook %s: job %s failed: %v\n", hook, job, err)
	return true
}

// spawn chạy argv trong dir, stdout/stderr stream thẳng cho người dùng thấy
// output tool ngay cả khi job song song.
func spawn(ctx context.Context, dir string, argv []string) error {
	// #nosec G204 -- Why: argv đến từ toolchain.yaml sở hữu workspace, không
	// phải input người dùng. Safety: không shell, exec trực tiếp; placeholder
	// đã nở thành argv element nên tên file có khoảng trắng không vỡ.
	// Scope: một helper spawn duy nhất của package.
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Dir = dir
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	// Git truyền dữ liệu cho hook qua stdin (pre-push: dòng ref update);
	// job cần thì nhận đúng dữ liệu đó, không cần thì EOF là hành vi vô hại.
	cmd.Stdin = os.Stdin
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("%s: %w", strings.Join(argv, " "), err)
	}
	return nil
}

// listStagedFiles trả file staged theo đường dẫn tương đối root; filter
// ACMR loại file đã xoá vì formatter/linter không đọc được file không tồn tại.
func listStagedFiles(ctx context.Context, root string) ([]string, error) {
	out, err := gitCapture(ctx, root, "diff", "--cached", "--name-only", "-z", "--no-renames", "--diff-filter=ACMR")
	if err != nil {
		return nil, fmt.Errorf("git could not list the staged files: %w", err)
	}
	var files []string
	for f := range strings.SplitSeq(out, "\x00") {
		if f != "" {
			files = append(files, f)
		}
	}
	return files, nil
}

// stageFiles re-stage file sau khi formatter sửa tại chỗ; file không còn tồn
// tại bị bỏ qua.
func stageFiles(ctx context.Context, root string, files []string) error {
	var existing []string
	for _, f := range files {
		if info, err := os.Stat(filepath.Join(root, filepath.FromSlash(f))); err == nil && !info.IsDir() {
			existing = append(existing, f)
		}
	}
	if len(existing) == 0 {
		return nil
	}
	if _, err := gitCapture(ctx, root, append([]string{"add", "--"}, existing...)...); err != nil {
		return fmt.Errorf("git could not stage the fixed files: %w", err)
	}
	return nil
}

// gitCapture chạy git trong root trả stdout.
func gitCapture(ctx context.Context, root string, args ...string) (string, error) {
	// #nosec G204 -- Why: argv cố định tại call site (rev-parse, diff --cached,
	// add), root là workspace root hoặc fixture test. Safety: không shell.
	// Scope: helper spawn git duy nhất của package.
	cmd := exec.CommandContext(ctx, "git", args...)
	cmd.Dir = root
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("git %s: %s", strings.Join(args, " "), strings.TrimSpace(stderr.String()))
	}
	return stdout.String(), nil
}

// Install ghi shim cho từng hook trong manifest vào thư mục hooks git báo cáo
// (`git rev-parse --git-path hooks` — tôn trọng worktree và core.hooksPath).
// File sẵn có bị ghi đè: shim là chủ sở hữu duy nhất của hook mà manifest
// khai báo.
func Install(ctx context.Context, m *manifest.Manifest, root string) (int, error) {
	out, err := gitCapture(ctx, root, "rev-parse", "--git-path", "hooks")
	if err != nil {
		return 0, fmt.Errorf("git could not locate the hooks directory: %w", err)
	}
	// rev-parse trả relative hoặc absolute tuỳ cấu hình; Join không reset nên
	// absolute phải dùng nguyên, không được ghép vào root.
	rel := filepath.FromSlash(strings.TrimSpace(out))
	hooksDir := rel
	if !filepath.IsAbs(rel) {
		hooksDir = filepath.Join(root, rel)
	}
	if err := os.MkdirAll(hooksDir, 0o700); err != nil {
		return 0, fmt.Errorf("create hooks dir: %w", err)
	}
	names := slices.Sorted(maps.Keys(m.GitHooks))
	for _, name := range names {
		shim := fmt.Sprintf("#!/bin/sh\ngo run ./tools/cli/devtools githook %s \"$@\"\n", name)
		path := filepath.Join(hooksDir, name)
		if err := writeExecutable(path, []byte(shim), shimMode); err != nil {
			return 0, fmt.Errorf("write hook %s: %w", name, err)
		}
	}
	return len(names), nil
}

// shimMode là mode của shim hook: git chỉ thực thi hook có exec bit của
// owner; 0o700 là quyền hẹp nhất thỏa mãn (gosec chặn literal exec ở sink —
// cùng pattern writeFileExclusive của package toolchain).
const shimMode = os.FileMode(0o700)

// writeExecutable ghi file executable, chmod lại cả khi file sẵn có giữ mode
// cũ (O_TRUNC không đổi mode).
func writeExecutable(path string, contents []byte, mode os.FileMode) error {
	// #nosec G304 -- Why: path ghép từ thư mục hooks git báo cáo + tên hook
	// pin trong manifest, không phải input người dùng. Safety: nội dung shim
	// là literal duy nhất của package, mode hẹp nhất có exec bit. Scope:
	// helper ghi shim duy nhất của package.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
	if err != nil {
		return fmt.Errorf("open %s: %w", path, err)
	}
	_, werr := file.Write(contents)
	cerr := file.Close()
	if werr != nil {
		return fmt.Errorf("write %s: %w", path, werr)
	}
	if cerr != nil {
		return fmt.Errorf("close %s: %w", path, cerr)
	}
	if err := os.Chmod(path, mode); err != nil {
		return fmt.Errorf("chmod %s: %w", path, err)
	}
	return nil
}
