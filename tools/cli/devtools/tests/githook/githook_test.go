package githook_test

import (
	"context"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/githook"
	"ecoma.io/tools/cli/devtools/internal/manifest"
)

func hookDef(jobs ...manifest.HookJob) manifest.GitHook {
	return manifest.GitHook{Jobs: jobs}
}

// setup dựng repo fixture; NewGitRepo tự scrub GIT_* (suite chạy dưới hook
// git của chính workspace, env stale sẽ trỏ git về repo thật).
func setup(t *testing.T) *testutils.GitRepo {
	t.Helper()
	return testutils.NewGitRepo(t)
}

func run(t *testing.T, def manifest.GitHook, root string, hookArgs ...string) int {
	t.Helper()
	return githook.Run(context.Background(), def, root, "pre-commit", hookArgs)
}

func mustNotExist(t *testing.T, path string) {
	t.Helper()
	if _, err := os.Stat(path); err == nil {
		t.Fatalf("%s exists but must not", path)
	}
}

// captureStderr hoán đổi os.Stderr trong test; trả hàm đọc toàn bộ output đã
// ghi và khôi phục stream gốc qua t.Cleanup.
func captureStderr(t *testing.T) func() string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	orig := os.Stderr
	os.Stderr = w
	t.Cleanup(func() {
		os.Stderr = orig
		_ = r.Close()
	})
	return func() string {
		_ = w.Close()
		out, _ := io.ReadAll(r)
		return string(out)
	}
}

func TestRunStopsAtFirstFailureSequentially(t *testing.T) {
	repo := setup(t)
	def := hookDef(
		manifest.HookJob{Name: "first", Run: "touch first.marker"},
		manifest.HookJob{Name: "failing", Run: "false"},
		manifest.HookJob{Name: "third", Run: "touch third.marker"},
	)
	if code := run(t, def, repo.Dir); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
	if _, err := os.Stat(filepath.Join(repo.Dir, "first.marker")); err != nil {
		t.Fatalf("job before the failure must have run: %v", err)
	}
	mustNotExist(t, filepath.Join(repo.Dir, "third.marker"))
}

func TestRunParallelExecutesEveryJobAndFails(t *testing.T) {
	repo := setup(t)
	def := manifest.GitHook{
		Parallel: true,
		Jobs: []manifest.HookJob{
			{Name: "failing", Run: "false"},
			{Name: "ok", Run: "touch ok.marker"},
		},
	}
	if code := run(t, def, repo.Dir); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
	if _, err := os.Stat(filepath.Join(repo.Dir, "ok.marker")); err != nil {
		t.Fatalf("a job after a failure must still run in parallel mode: %v", err)
	}
}

func TestRunSucceedsWithAllJobsPassing(t *testing.T) {
	repo := setup(t)
	def := hookDef(
		manifest.HookJob{Name: "one", Run: "true"},
		manifest.HookJob{Name: "two", Run: "true"},
	)
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
}

func TestRunFailsClosedOnUnknownPlaceholder(t *testing.T) {
	repo := setup(t)
	def := hookDef(manifest.HookJob{Name: "typo", Run: "true {staged}"})
	if code := run(t, def, repo.Dir); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
}

func TestRunPassesHookArguments(t *testing.T) {
	repo := setup(t)
	repo.Write("COMMIT_EDITMSG", "chore: subject\n")
	def := hookDef(manifest.HookJob{Name: "copy", Run: "cp {1} copy.txt"})
	if code := run(t, def, repo.Dir, "COMMIT_EDITMSG"); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	raw, err := os.ReadFile(filepath.Join(repo.Dir, "copy.txt")) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil || !strings.Contains(string(raw), "chore: subject") {
		t.Fatalf("copy.txt = %q, err = %v", raw, err)
	}
}

func TestRunStagesFixedFiles(t *testing.T) {
	repo := setup(t)
	repo.Write("f.txt", "new\n")
	repo.Git("add", "f.txt")
	repo.Git("commit", "-q", "--allow-empty", "-m", "chore: base")
	repo.Write("f.txt", "fixed\n")
	repo.Git("add", "f.txt")

	// Job sửa file tại chỗ rồi stage_fixed re-stage: thay đổi phải nằm trong
	// index, không còn diff worktree.
	def := hookDef(manifest.HookJob{Name: "fix", Run: "sed -i s/fixed/staged/ f.txt", StageFixed: true})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	cached := repo.Git("diff", "--cached")
	if !strings.Contains(cached, "+staged") || strings.Contains(cached, "+fixed") {
		t.Fatalf("staged diff must contain the fix, got:\n%s", cached)
	}
	if worktree := repo.Git("diff"); worktree != "" {
		t.Fatalf("stage_fixed must leave no unstaged change, got:\n%s", worktree)
	}
}

func TestRunStagesRestagedPathsLiterally(t *testing.T) {
	repo := setup(t)
	repo.Write("report[1].txt", "base\n")
	repo.Git("add", "report[1].txt")
	repo.Git("commit", "-q", "--allow-empty", "-m", "chore: base")
	repo.Write("report[1].txt", "fixed\n")
	repo.Git("add", "report[1].txt")
	// Tên chứa class ký tự glob: pathspec của `git add --` vẫn diễn giải
	// report[1].txt thành pattern và quét luôn report1.txt không liên quan.
	repo.Write("report1.txt", "untracked-sibling\n")

	def := hookDef(manifest.HookJob{Name: "fix", Run: "sed -i s/fixed/restaged/ report[1].txt", StageFixed: true})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	cached := repo.Git("diff", "--cached")
	if !strings.Contains(cached, "+restaged") {
		t.Fatalf("the bracketed file must be re-staged, got:\n%s", cached)
	}
	if strings.Contains(cached, "untracked-sibling") {
		t.Fatalf("a glob name must not sweep an unrelated sibling into the index, got:\n%s", cached)
	}
}

func TestRunRestagesIntoGitExportedIndex(t *testing.T) {
	repo := setup(t)
	repo.Write("f.txt", "base\n")
	repo.Git("add", "f.txt")
	repo.Git("commit", "-q", "--allow-empty", "-m", "chore: base")
	repo.Write("f.txt", "staged\n")
	repo.Git("add", "f.txt")

	// Git export GIT_INDEX_FILE sang next-index cho partial commit lẫn -a;
	// mô phỏng đúng trình tự git: next-index khởi tạo từ cây HEAD rồi git
	// stage path được commit vào đó trước khi hook chạy.
	next := filepath.Join(repo.Dir, ".git", "next-index")
	t.Setenv("GIT_INDEX_FILE", next)
	repo.Git("read-tree", "HEAD")
	repo.Git("add", "f.txt")

	def := hookDef(manifest.HookJob{Name: "fix", Run: "sed -i s/staged/fixed/ f.txt", StageFixed: true})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	cached := repo.Git("diff", "--cached")
	if !strings.Contains(cached, "+fixed") {
		t.Fatalf("the fix must land in the git-exported index the commit will read, got:\n%s", cached)
	}
}

func TestRunForwardsHookStdinToJobs(t *testing.T) {
	repo := setup(t)
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.WriteString("refs/heads/main old new\n"); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	orig := os.Stdin
	os.Stdin = r
	t.Cleanup(func() { os.Stdin = orig })

	def := hookDef(manifest.HookJob{Name: "capture", Run: "tee captured.txt"})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	raw, err := os.ReadFile(filepath.Join(repo.Dir, "captured.txt")) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil || string(raw) != "refs/heads/main old new\n" {
		t.Fatalf("captured.txt = %q, err = %v, want the hook stdin", raw, err)
	}
}

func TestRunExpandsStagedFilesIntoArguments(t *testing.T) {
	t.Run("passes every staged file as separate arguments", func(t *testing.T) {
		repo := setup(t)
		repo.Write("a.txt", "a\n")
		repo.Write("b.txt", "b\n")
		repo.Git("add", "a.txt", "b.txt")

		def := hookDef(manifest.HookJob{Name: "many", Run: "true {staged_files}"})
		if code := run(t, def, repo.Dir); code != 0 {
			t.Fatalf("exit = %d, want 0", code)
		}
	})

	t.Run("passes a single staged file", func(t *testing.T) {
		repo := setup(t)
		repo.Write("a.txt", "a\n")
		repo.Git("add", "a.txt")

		def := hookDef(manifest.HookJob{Name: "one", Run: "cp {staged_files} copied.txt"})
		if code := run(t, def, repo.Dir); code != 0 {
			t.Fatalf("exit = %d, want 0", code)
		}
		if _, err := os.Stat(filepath.Join(repo.Dir, "copied.txt")); err != nil {
			t.Fatalf("the staged file must reach the command: %v", err)
		}
	})
}

func TestRunExcludesDeletedFilesFromStagedList(t *testing.T) {
	repo := setup(t)
	repo.Write("kept.txt", "kept\n")
	repo.Git("add", "kept.txt")
	repo.Git("commit", "-q", "-m", "chore: base")
	repo.Write("gone.txt", "gone\n")
	repo.Git("add", "gone.txt")
	repo.Git("commit", "-q", "-m", "chore: two")
	repo.Git("rm", "-q", "gone.txt")
	repo.Write("new.txt", "new\n")
	repo.Git("add", "new.txt")

	// cp thay vì true: nếu file đã xoá rò vào argv, cp nhận 2 nguồn + 1 đích
	// và fail; exit 0 cùng nội dung copy chứng tỏ argv chỉ còn file tồn tại.
	def := hookDef(manifest.HookJob{Name: "copy", Run: "cp {staged_files} copied.txt"})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0 (a deleted file must not reach argv)", code)
	}
	raw, err := os.ReadFile(filepath.Join(repo.Dir, "copied.txt")) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil || string(raw) != "new\n" {
		t.Fatalf("copied.txt = %q, err = %v, want the kept staged file", raw, err)
	}
}

func TestRunReportsJobFailureToStderr(t *testing.T) {
	repo := setup(t)
	read := captureStderr(t)
	def := hookDef(manifest.HookJob{Name: "failing", Run: "false"})
	if code := run(t, def, repo.Dir); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
	stderr := read()
	want := "[devtools] githook pre-commit: job failing failed"
	if !strings.Contains(stderr, want) {
		t.Fatalf("stderr = %q, want a line containing %q", stderr, want)
	}
}

func TestRunJobsSpawnWithoutGitExportedEnv(t *testing.T) {
	repo := setup(t)
	script := filepath.Join(repo.Dir, "dump-env.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\nenv > env-dump.txt\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: ghi test data tự dựng. Scope: một dòng test.
		t.Fatal(err)
	}
	// Git export GIT_DIR/GIT_WORK_TREE cho hook; job không phải git không được
	// thấy chúng, nếu không lệnh git bên trong job đọc nhầm repo của commit.
	// Con trỏ config của developer phải được giữ lại.
	t.Setenv("GIT_DIR", filepath.Join(repo.Dir, ".git"))
	t.Setenv("GIT_WORK_TREE", repo.Dir)
	t.Setenv("GIT_CONFIG_GLOBAL", "/tmp/devtools-githook-test-gitconfig")

	def := hookDef(manifest.HookJob{Name: "dump", Run: "sh dump-env.sh"})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	raw, err := os.ReadFile(filepath.Join(repo.Dir, "env-dump.txt")) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("read env dump: %v", err)
	}
	for line := range strings.SplitSeq(string(raw), "\n") {
		if strings.HasPrefix(line, "GIT_DIR=") || strings.HasPrefix(line, "GIT_WORK_TREE=") {
			t.Fatalf("job env must not inherit git-exported repo state, got %q", line)
		}
	}
	if !strings.Contains(string(raw), "GIT_CONFIG_GLOBAL=/tmp/devtools-githook-test-gitconfig") {
		t.Fatalf("job env must keep the developer config pointer, got:\n%s", string(raw))
	}
}

func TestRunFailsFastOnCancelledContext(t *testing.T) {
	repo := setup(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	def := hookDef(manifest.HookJob{Name: "slow", Run: "sleep 5"})
	start := time.Now()
	if code := githook.Run(ctx, def, repo.Dir, "pre-commit", nil); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
	if elapsed := time.Since(start); elapsed > 3*time.Second {
		t.Fatalf("a cancelled context must fail before the job finishes, took %s", elapsed)
	}
}

func TestRunParallelRestagesAfterAllJobsFinish(t *testing.T) {
	repo := setup(t)
	repo.Write("f.txt", "fixed\n")
	repo.Git("add", "f.txt")
	repo.Git("commit", "-q", "--allow-empty", "-m", "chore: base")
	repo.Write("f.txt", "fixed2\n")
	repo.Git("add", "f.txt")

	def := manifest.GitHook{
		Parallel: true,
		Jobs: []manifest.HookJob{
			{Name: "failing-sibling", Run: "false"},
			{Name: "fix", Run: "sed -i s/fixed2/staged/ f.txt", StageFixed: true},
		},
	}
	if code := run(t, def, repo.Dir); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
	cached := repo.Git("diff", "--cached")
	if !strings.Contains(cached, "+staged") {
		t.Fatalf("a sibling failure must not skip the passed job's re-stage, got:\n%s", cached)
	}
}

func TestRunWarnsWhenStageFixedSweepsUnstagedChanges(t *testing.T) {
	repo := setup(t)
	repo.Write("f.txt", "line1\n")
	repo.Git("add", "f.txt")
	repo.Git("commit", "-q", "-m", "chore: base")
	repo.Write("f.txt", "line1\nline2\n")
	repo.Git("add", "f.txt")
	// line3 chỉ nằm ở worktree: mô phỏng git add -p với hunk chưa staged.
	repo.Write("f.txt", "line1\nline2\nline3\n")

	read := captureStderr(t)
	def := hookDef(manifest.HookJob{Name: "fix", Run: "sed -i s/line2/edited/ f.txt", StageFixed: true})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0", code)
	}
	if stderr := read(); !strings.Contains(stderr, `stage_fixed also staged unstaged changes for: "f.txt"`) {
		t.Fatalf("stderr = %q, want the swept-boundary warning", stderr)
	}
	cached := repo.Git("diff", "--cached")
	if !strings.Contains(cached, "+line3") {
		t.Fatalf("staged diff must document the sweep, got:\n%s", cached)
	}
}

func TestInstallWritesExecutableShims(t *testing.T) {
	repo := setup(t)
	m := &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit":  hookDef(manifest.HookJob{Name: "x", Run: "true"}),
		"commit-msg":  hookDef(manifest.HookJob{Name: "x", Run: "true"}),
		"post-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
		"pre-push":    hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}
	installed, err := githook.Install(context.Background(), m, repo.Dir)
	if err != nil {
		t.Fatalf("Install: %v", err)
	}
	if installed != 4 {
		t.Fatalf("installed = %d, want 4", installed)
	}
	hooksDir := filepath.Join(repo.Dir, ".git", "hooks")
	raw, err := os.ReadFile(filepath.Join(hooksDir, "pre-commit")) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("read shim: %v", err)
	}
	want := "#!/bin/sh\n" +
		"if [ ! -d tools/cli/devtools ]; then\n" +
		"\techo \"devtools: this worktree has no devtools source; run 'go run ./tools/cli/devtools install' at the root of the worktree that owns this hook\" >&2\n" +
		"\texit 1\n" +
		"fi\n" +
		"go run ./tools/cli/devtools githook pre-commit \"$@\"\n"
	if string(raw) != want {
		t.Fatalf("shim = %q, want %q", raw, want)
	}
	info, err := os.Stat(filepath.Join(hooksDir, "pre-push"))
	if err != nil || info.Mode()&0o100 == 0 {
		t.Fatalf("pre-push info = %v, err = %v, want owner-executable", info, err)
	}
}

func TestShimGuardOnlyFiresWithoutTheDevtoolsSourceDir(t *testing.T) {
	guard := "if [ ! -d tools/cli/devtools ]; then\n" +
		"\techo \"devtools: this worktree has no devtools source; run 'go run ./tools/cli/devtools install' at the root of the worktree that owns this hook\" >&2\n" +
		"\texit 1\n" +
		"fi\n"
	writeShim := func(t *testing.T, dir string) string {
		t.Helper()
		script := filepath.Join(dir, "shim")
		if err := os.WriteFile(script, []byte(guard+"echo delegated\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: ghi test data tự dựng. Scope: một dòng test.
			t.Fatal(err)
		}
		return script
	}

	t.Run("fails closed without the devtools source dir", func(t *testing.T) {
		dir := t.TempDir()
		cmd := exec.CommandContext(t.Context(), "sh", writeShim(t, dir)) // #nosec G204 -- Why: script do test tự dựng trong t.TempDir; sh mô phỏng đúng cách git thực thi shim. Safety: nội dung cố định, không dữ liệu ngoài. Scope: một lượt chạy shim per case.
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err == nil {
			t.Fatalf("the shim must fail outside a devtools worktree, output:\n%s", out)
		}
		if !strings.Contains(string(out), "no devtools source") {
			t.Fatalf("output = %q, want the install instruction", out)
		}
	})

	t.Run("delegates at the go.mod-less workspace root", func(t *testing.T) {
		dir := t.TempDir()
		if err := os.MkdirAll(filepath.Join(dir, "tools", "cli", "devtools"), 0o700); err != nil {
			t.Fatal(err)
		}
		cmd := exec.CommandContext(t.Context(), "sh", writeShim(t, dir)) // #nosec G204 -- Why: script do test tự dựng trong t.TempDir; sh mô phỏng đúng cách git thực thi shim. Safety: nội dung cố định, không dữ liệu ngoài. Scope: một lượt chạy shim per case.
		cmd.Dir = dir
		out, err := cmd.CombinedOutput()
		if err != nil || !strings.Contains(string(out), "delegated") {
			t.Fatalf("output = %q, err = %v, want delegation despite no root go.mod", out, err)
		}
	})
}

func TestInstallReExecutesAnExistingNonExecutableHook(t *testing.T) {
	repo := setup(t)
	hooksDir := filepath.Join(repo.Dir, ".git", "hooks")
	if err := os.MkdirAll(hooksDir, 0o700); err != nil {
		t.Fatal(err)
	}
	stale := filepath.Join(hooksDir, "pre-commit")
	if err := os.WriteFile(stale, []byte("old\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: ghi test data tự dựng. Scope: một dòng test.
		t.Fatal(err)
	}
	m := &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}
	if _, err := githook.Install(context.Background(), m, repo.Dir); err != nil {
		t.Fatalf("Install: %v", err)
	}
	info, err := os.Stat(stale)
	if err != nil || info.Mode()&0o100 == 0 {
		t.Fatalf("overwritten shim info = %v, err = %v, want owner-executable", info, err)
	}
}

func TestInstallFailsClosedOutsideGitRepository(t *testing.T) {
	testutils.ScrubGitEnv()
	_, err := githook.Install(context.Background(), &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}, t.TempDir())
	if err == nil {
		t.Fatal("Install must fail closed outside a repository")
	}
	if !strings.Contains(err.Error(), "hooks directory") {
		t.Fatalf("err = %v, want the hooks-directory locator failure", err)
	}
}

func TestInstallWithEmptyManifestCreatesNoShim(t *testing.T) {
	repo := setup(t)
	installed, err := githook.Install(context.Background(), &manifest.Manifest{}, repo.Dir)
	if err != nil {
		t.Fatalf("Install: %v", err)
	}
	if installed != 0 {
		t.Fatalf("installed = %d, want 0", installed)
	}
}

func TestInstallFailsWhenHooksDirIsBlocked(t *testing.T) {
	repo := setup(t)
	hooksDir := filepath.Join(repo.Dir, ".git", "hooks")
	if err := os.RemoveAll(hooksDir); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(hooksDir, []byte("not a dir\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: ghi test data tự dựng. Scope: một dòng test.
		t.Fatal(err)
	}
	_, err := githook.Install(context.Background(), &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}, repo.Dir)
	if err == nil || !strings.Contains(err.Error(), "create hooks dir") {
		t.Fatalf("err = %v, want the hooks-dir creation failure", err)
	}
}

func TestInstallReplacesSymlinkInsteadOfFollowingIt(t *testing.T) {
	repo := setup(t)
	hooksDir := filepath.Join(repo.Dir, ".git", "hooks")
	if err := os.MkdirAll(hooksDir, 0o700); err != nil {
		t.Fatal(err)
	}
	target := filepath.Join(repo.Dir, "dotfiles-hook")
	if err := os.WriteFile(target, []byte("#!/bin/sh\necho user hook\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: ghi test data tự dựng. Scope: một dòng test.
		t.Fatal(err)
	}
	if err := os.Symlink(target, filepath.Join(hooksDir, "pre-commit")); err != nil {
		t.Fatal(err)
	}
	m := &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}
	if _, err := githook.Install(context.Background(), m, repo.Dir); err != nil {
		t.Fatalf("Install: %v", err)
	}
	raw, err := os.ReadFile(target) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil || string(raw) != "#!/bin/sh\necho user hook\n" {
		t.Fatalf("target = %q, err = %v, want the user file untouched", raw, err)
	}
	info, err := os.Lstat(filepath.Join(hooksDir, "pre-commit"))
	if err != nil || info.Mode()&os.ModeSymlink != 0 {
		t.Fatalf("hook = %v, err = %v, want the symlink replaced by a regular shim", info, err)
	}
}

func TestInstallPrunesStaleDevtoolsShims(t *testing.T) {
	repo := setup(t)
	hooksDir := filepath.Join(repo.Dir, ".git", "hooks")
	m := &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
		"commit-msg": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}
	if _, err := githook.Install(context.Background(), m, repo.Dir); err != nil {
		t.Fatalf("Install: %v", err)
	}
	foreign := filepath.Join(hooksDir, "pre-push")
	if err := os.WriteFile(foreign, []byte("#!/bin/sh\necho mine\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: ghi test data tự dựng. Scope: một dòng test.
		t.Fatal(err)
	}
	m = &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}
	if _, err := githook.Install(context.Background(), m, repo.Dir); err != nil {
		t.Fatalf("reinstall: %v", err)
	}
	mustNotExist(t, filepath.Join(hooksDir, "commit-msg"))
	if _, err := os.Stat(foreign); err != nil {
		t.Fatalf("a foreign hook must survive pruning: %v", err)
	}
}

func TestInstallFollowsAnAbsoluteHooksPath(t *testing.T) {
	repo := setup(t)
	// core.hooksPath absolute khiến `git rev-parse --git-path hooks` trả về
	// đường dẫn tuyệt đối; ghép thêm root sẽ ghi shim vào thư mục rác.
	hooksDir := filepath.Join(repo.Dir, "real-hooks")
	if err := os.MkdirAll(hooksDir, 0o700); err != nil {
		t.Fatal(err)
	}
	repo.Git("config", "core.hooksPath", hooksDir)
	m := &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}
	if _, err := githook.Install(context.Background(), m, repo.Dir); err != nil {
		t.Fatalf("Install: %v", err)
	}
	if _, err := os.Stat(filepath.Join(hooksDir, "pre-commit")); err != nil {
		t.Fatalf("shim must land in the configured hooks dir: %v", err)
	}
	mustNotExist(t, filepath.Join(repo.Dir, ".git", "hooks", "pre-commit"))
}
