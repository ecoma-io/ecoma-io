// Package githook chạy job của git hook khai báo trong toolchain.yaml và cài
// shim hook vào thư mục hooks mà git báo cáo. Shim chỉ là delegator
// `go run ./tools/cli/devtools githook <name> "$@"` — bảng hook → job là
// manifest, không nằm trong shim.
package githook

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// ExpandRun biến một dòng `run` của manifest thành argv: tách theo khoảng
// trắng, `{staged_files}` nở thành một argv element mỗi file staged (rỗng thì
// biến mất), `{N}` lấy tham số vị trí của hook; mọi field khác chứa dấu
// ngoặc là lỗi cấu hình — fail closed thay vì truyền nguyên văn. Luật grammar
// do manifest.ValidateRunGrammar sở hữu, hàm này chỉ áp dụng.
func ExpandRun(run string, staged, hookArgs []string) ([]string, error) {
	var argv []string
	for field := range strings.FieldsSeq(run) {
		if field == manifest.StagedFilesArg {
			argv = append(argv, staged...)
			continue
		}
		if n, ok := manifest.HookArgIndex(field); ok {
			if n > len(hookArgs) {
				return nil, fmt.Errorf("placeholder {%d} has no argument (the hook received %d)", n, len(hookArgs))
			}
			argv = append(argv, hookArgs[n-1])
			continue
		}
		if strings.ContainsAny(field, "{}") {
			return nil, fmt.Errorf("unknown placeholder %q (only %s and {1}..{9} are supported)", field, manifest.StagedFilesArg)
		}
		argv = append(argv, field)
	}
	return argv, nil
}

// listOnce cache một listing git trong vòng đời một hook run để mọi job chia
// sẻ đúng một lần gọi git.
type listOnce struct {
	once  sync.Once
	files []string
	err   error
}

func (l *listOnce) get(ctx context.Context, root string, args ...string) ([]string, error) {
	l.once.Do(func() { l.files, l.err = listGitFiles(ctx, root, args...) })
	return l.files, l.err
}

// jobResult là kết cục một job: restage là danh sách stage_fixed phải
// re-stage, swept là file staged một phần bị quét cả phần unstaged vào index.
type jobResult struct {
	restage []string
	swept   []string
	err     error
}

// hookRunner giữ ngữ cảnh chung của một lượt chạy hook: listing staged và
// unstaged được cache dùng chung cho mọi job.
type hookRunner struct {
	ctx      context.Context
	root     string
	name     string
	staged   listOnce
	unstaged listOnce
}

// Run chạy mọi job của hook tên name trong root, trả exit code hook. Tuần tự
// dừng ở job fail đầu tiên; parallel chạy hết và gom mọi fail, re-stage của
// stage_fixed được gom lại chạy sau khi mọi job xong. Lỗi expansion hoặc git
// cũng là fail hook (exit 1). Stdin của hook đi thẳng vào process con với
// contract single-consumer: trong hook parallel chỉ đúng một job được đọc
// stdin, reader đầu tiên ăn payload.
func Run(ctx context.Context, def manifest.GitHook, root, name string, hookArgs []string) int {
	r := &hookRunner{ctx: ctx, root: root, name: name}
	if def.Parallel {
		return r.runParallel(def, hookArgs)
	}
	return r.runSequential(def, hookArgs)
}

// runSequential chạy job lần lượt, dừng ở job fail đầu tiên; stage_fixed
// re-stage ngay sau job pass để job sau thấy index mới nhất.
func (r *hookRunner) runSequential(def manifest.GitHook, hookArgs []string) int {
	for _, job := range def.Jobs {
		res := r.runJob(job, hookArgs)
		if res.err != nil {
			report(r.name, job.Name, res.err)
			return 1
		}
		r.restage(&res)
	}
	return 0
}

// runParallel chạy mọi job bất chấp job fail; re-stage chỉ chạy sau khi mọi
// job xong để `git add` không đua index.lock với git của job anh em.
func (r *hookRunner) runParallel(def manifest.GitHook, hookArgs []string) int {
	results := make([]jobResult, len(def.Jobs))
	var wg sync.WaitGroup
	for i, job := range def.Jobs {
		wg.Add(1)
		go func(i int, job manifest.HookJob) {
			defer wg.Done()
			results[i] = r.runJob(job, hookArgs)
		}(i, job)
	}
	wg.Wait()
	for i := range results {
		r.restage(&results[i])
	}
	failed := false
	for i := range results {
		failed = report(r.name, def.Jobs[i].Name, results[i].err) || failed
	}
	if failed {
		return 1
	}
	return 0
}

// restage chạy nốt re-stage của một job stage_fixed pass; lỗi re-stage thay
// thế err của job để đi qua report chung.
func (r *hookRunner) restage(res *jobResult) {
	if res.err != nil || res.restage == nil {
		return
	}
	if err := stageFiles(r.ctx, r.root, res.restage); err != nil {
		res.err = err
		return
	}
	warnSwept(r.name, res.swept)
}

// runJob chạy một job: nạp listing khi run tham chiếu staged files hoặc job
// có stage_fixed, nở argv, spawn; trả danh sách cần re-stage thay vì tự re-
// stage để caller kiểm soát thứ tự.
func (r *hookRunner) runJob(job manifest.HookJob, hookArgs []string) jobResult {
	var staged, swept []string
	if strings.Contains(job.Run, manifest.StagedFilesArg) || job.StageFixed {
		loaded, err := r.staged.get(r.ctx, r.root, "diff", "--cached", "--name-only", "-z", "--no-renames", "--diff-filter=ACMR")
		if err != nil {
			return jobResult{err: err}
		}
		staged = loaded
		if job.StageFixed {
			unstaged, err := r.unstaged.get(r.ctx, r.root, "diff", "--name-only", "-z")
			if err != nil {
				return jobResult{err: err}
			}
			swept = intersect(staged, unstaged)
		}
	}
	argv, err := ExpandRun(job.Run, staged, hookArgs)
	if err != nil {
		return jobResult{err: err}
	}
	if len(argv) == 0 {
		return jobResult{err: errors.New("run expands to no command")}
	}
	if err := spawn(r.ctx, r.root, argv); err != nil {
		return jobResult{err: err}
	}
	if job.StageFixed && len(staged) > 0 {
		return jobResult{restage: staged, swept: swept}
	}
	return jobResult{}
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

// warnSwept cảnh báo khi stage_fixed quét cả thay đổi unstaged của file vào
// index: người dùng staged một phần (git add -p) phải biết ranh giới đã mất.
func warnSwept(hook string, swept []string) {
	if len(swept) == 0 {
		return
	}
	_, _ = fmt.Fprintf(os.Stderr, "[devtools] githook %s: stage_fixed also staged unstaged changes for: %s\n", hook, strings.Join(swept, ", "))
}

// intersect trả file của a cũng có trong b, giữ thứ tự của a.
func intersect(a, b []string) []string {
	set := make(map[string]bool, len(b))
	for _, f := range b {
		set[f] = true
	}
	var out []string
	for _, f := range a {
		if set[f] {
			out = append(out, f)
		}
	}
	return out
}

// spawn chạy argv trong dir, stdout/stderr stream thẳng cho người dùng thấy
// output tool ngay cả khi job song song.
func spawn(ctx context.Context, dir string, argv []string) error {
	// #nosec G204 -- Why: argv[0] đến từ toolchain.yaml sở hữu workspace;
	// argv[1:] có thể chứa tên file staged và tham số git — dữ liệu người
	// dùng nhưng chỉ bao giờ là data element. Safety: không shell, exec trực
	// tiếp nên tên file có khoảng trắng, newline, kể cả dạng `--flag`, không
	// bao giờ bị diễn giải lại. Scope: một helper spawn duy nhất của package.
	cmd := exec.CommandContext(ctx, argv[0], argv[1:]...)
	cmd.Dir = dir
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	// Git truyền dữ liệu cho hook qua stdin (pre-push: dòng ref update); job
	// cần thì nhận đúng dữ liệu đó, không cần thì EOF là hành vi vô hại.
	cmd.Stdin = os.Stdin
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("%s: %w", strings.Join(argv, " "), err)
	}
	return nil
}

// listGitFiles chia stdout của một lệnh git diff -z --name-only thành danh
// sách file; filter ACMR do caller truyền để loại file đã xoá.
func listGitFiles(ctx context.Context, root string, args ...string) ([]string, error) {
	out, err := gitCapture(ctx, root, args...)
	if err != nil {
		return nil, fmt.Errorf("git could not list the files: %w", err)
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
	// #nosec G204 -- Why: argv là lệnh git cố định tại call site (rev-parse,
	// diff --cached, diff, add) với dir là workspace root hoặc fixture test;
	// duy nhất `add --` nối thêm danh sách file staged đã được bảo vệ bởi
	// terminator `--`. Safety: không shell, stderr chỉ dùng cho message lỗi.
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
// (`git rev-parse --git-path hooks` — tôn trọng worktree và core.hooksPath),
// rồi xoá shim devtools còn sót của hook đã bị bỏ khỏi manifest. File sẵn có
// bị ghi đè: shim là chủ sở hữu duy nhất của hook mà manifest khai báo.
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
		if err := writeExecutable(hooksDir, name, []byte(shim(name)), shimMode); err != nil {
			return 0, fmt.Errorf("write hook %s: %w", name, err)
		}
	}
	if err := pruneStaleShims(hooksDir, names); err != nil {
		return 0, err
	}
	return len(names), nil
}

// shimShebang là tiền tố nhận dạng shim do devtools ghi; prune chỉ xoá file
// khớp tiền tố này nên hook tự viết của developer không bao giờ bị xoá.
const shimShebang = "#!/bin/sh\ngo run ./tools/cli/devtools githook "

func shim(name string) string {
	return shimShebang + name + " \"$@\"\n"
}

// pruneStaleShims xoá file regular trong hooksDir có nội dung shim devtools
// nhưng tên không còn trong manifest; symlink và file lạ được bỏ qua.
func pruneStaleShims(hooksDir string, declared []string) error {
	entries, err := os.ReadDir(hooksDir)
	if err != nil {
		return fmt.Errorf("list hooks dir: %w", err)
	}
	for _, entry := range entries {
		if slices.Contains(declared, entry.Name()) {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		path := filepath.Join(hooksDir, entry.Name())
		// #nosec G304 -- Why: path ghép từ thư mục hooks git báo cáo và tên
		// entry thực tế trên disk, cần đọc để nhận dạng shim devtools. Safety:
		// đọc-only; xoá chỉ xảy ra khi nội dung khớp shimShebang của package,
		// hook lạ và symlink được bỏ qua. Scope: một lượt quét prune duy nhất
		// sau khi install ghi shim hiện tại.
		raw, err := os.ReadFile(path)
		if err != nil || !strings.HasPrefix(string(raw), shimShebang) {
			continue
		}
		if err := os.Remove(path); err != nil {
			return fmt.Errorf("remove stale hook %s: %w", entry.Name(), err)
		}
	}
	return nil
}

// shimMode là mode của shim hook: git chỉ thực thi hook có exec bit của
// owner; 0o700 là quyền hẹp nhất thỏa mãn.
const shimMode = os.FileMode(0o700)

// writeExecutable ghi file executable trong dir bằng temp + rename: hook đang
// chạy giữa lúc ghi không bao giờ thấy file rỗng (fail-open), và rename thay
// thế symlink tại chỗ thay vì ghi xuyên vào target của nó.
func writeExecutable(dir, name string, contents []byte, mode os.FileMode) error {
	tmp, err := os.CreateTemp(dir, name+".*")
	if err != nil {
		return fmt.Errorf("create temp in %s: %w", dir, err)
	}
	path := tmp.Name()
	defer func() {
		if err != nil {
			_ = os.Remove(path)
		}
	}()
	if _, err = tmp.Write(contents); err != nil {
		_ = tmp.Close()
		return fmt.Errorf("write %s: %w", path, err)
	}
	if err = tmp.Close(); err != nil {
		return fmt.Errorf("close %s: %w", path, err)
	}
	if err = os.Chmod(path, mode); err != nil {
		return fmt.Errorf("chmod %s: %w", path, err)
	}
	if err = os.Rename(path, filepath.Join(dir, name)); err != nil {
		return fmt.Errorf("rename %s: %w", filepath.Join(dir, name), err)
	}
	return nil
}
