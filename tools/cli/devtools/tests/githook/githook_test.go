package githook_test

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/githook"
	"ecoma.io/tools/cli/devtools/internal/manifest"
)

func hookDef(jobs ...manifest.HookJob) manifest.GitHook {
	return manifest.GitHook{Jobs: jobs}
}

// setup scrub GIT_* (suite chạy dưới hook git của chính workspace) rồi dựng
// repo fixture; không scrub thì lệnh git trong fixture ghim vào repo thật.
func setup(t *testing.T) *testutils.GitRepo {
	t.Helper()
	testutils.ScrubGitEnv()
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
			{Name: "ok", Run: "touch ok.marker"},
			{Name: "failing-one", Run: "false"},
			{Name: "failing-two", Run: "false"},
		},
	}
	if code := run(t, def, repo.Dir); code != 1 {
		t.Fatalf("exit = %d, want 1", code)
	}
	if _, err := os.Stat(filepath.Join(repo.Dir, "ok.marker")); err != nil {
		t.Fatalf("a sibling failure must not cancel a running job: %v", err)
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
	repo.Write("gone.txt", "gone\n")
	repo.Git("add", "gone.txt")
	repo.Git("commit", "-q", "-m", "chore: base")
	repo.Git("rm", "-q", "gone.txt")

	def := hookDef(manifest.HookJob{Name: "many", Run: "true {staged_files}"})
	if code := run(t, def, repo.Dir); code != 0 {
		t.Fatalf("exit = %d, want 0 (deleted file must not reach argv)", code)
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
	want := "#!/bin/sh\ngo run ./tools/cli/devtools githook pre-commit \"$@\"\n"
	if string(raw) != want {
		t.Fatalf("shim = %q, want %q", raw, want)
	}
	info, err := os.Stat(filepath.Join(hooksDir, "pre-push"))
	if err != nil || info.Mode()&0o100 == 0 {
		t.Fatalf("pre-push info = %v, err = %v, want owner-executable", info, err)
	}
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
	if _, err := githook.Install(context.Background(), &manifest.Manifest{GitHooks: map[string]manifest.GitHook{
		"pre-commit": hookDef(manifest.HookJob{Name: "x", Run: "true"}),
	}}, t.TempDir()); err == nil {
		t.Fatal("Install must fail closed outside a repository")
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
