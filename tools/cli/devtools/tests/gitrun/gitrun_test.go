package gitrun_test

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/gitrun"

	"ecoma.io/libs/engineering/test-utils-go"
)

func TestRunReturnsStdoutOfGitInRepository(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	out, err := gitrun.Run(context.Background(), repo.Dir, "rev-parse", "--show-toplevel")
	if err != nil {
		t.Fatalf("Run: %v", err)
	}
	if got := strings.TrimSpace(out); got != filepath.Clean(repo.Dir) {
		t.Fatalf("root = %q, want %q", got, filepath.Clean(repo.Dir))
	}
}

func TestRunFailsWithStderrDetailOutsideRepository(t *testing.T) {
	testutils.ScrubGitEnv()
	dir := t.TempDir()
	_, err := gitrun.Run(context.Background(), dir, "rev-parse", "--show-toplevel")
	if err == nil {
		t.Fatal("Run expected error outside a repository")
	}
	if !strings.Contains(err.Error(), "not a git repository") {
		t.Fatalf("error %v does not carry the git stderr detail", err)
	}
}

func TestExecCarriesExitCodeForNonZeroExit(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	out, code, err := gitrun.Exec(context.Background(), repo.Dir, "", "config", "--get", "devtools.unset.key")
	if err == nil {
		t.Fatal("Exec expected error for a missing config key")
	}
	if code != 1 {
		t.Fatalf("exit code = %d, want 1", code)
	}
	if out != "" {
		t.Fatalf("stdout = %q, want empty", out)
	}
}

func TestExecForwardsStdin(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	blob, code, err := gitrun.Exec(context.Background(), repo.Dir, "  padded  \n\n", "stripspace")
	if err != nil || code != 0 {
		t.Fatalf("Exec stdin: err=%v code=%d", err, code)
	}
	if got := strings.TrimSpace(blob); got != "padded" {
		t.Fatalf("stripspace output = %q, want %q", got, "padded")
	}
}

func TestExecIgnoresHostGitDirEnvironment(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	t.Setenv("GIT_DIR", "/nonexistent/devtools-scrub-test")
	t.Setenv("GIT_WORK_TREE", "/nonexistent/devtools-scrub-worktree")
	t.Setenv("GIT_INDEX_FILE", "/nonexistent/devtools-scrub-index")
	out, err := gitrun.Run(context.Background(), repo.Dir, "rev-parse", "--show-toplevel")
	if err != nil {
		t.Fatalf("Run with hostile GIT_* env: %v", err)
	}
	if got, want := strings.TrimSpace(out), filepath.Clean(repo.Dir); got != want {
		t.Fatalf("root = %q, want %q (GIT_DIR won over the scrub)", got, want)
	}
	if _, err := gitrun.Run(context.Background(), repo.Dir, "diff", "--cached", "--name-only"); err != nil {
		t.Fatalf("scrubbed Run must ignore the exported GIT_INDEX_FILE: %v", err)
	}
}

func TestEnvScrubsGitStateButKeepsConfigPointers(t *testing.T) {
	testutils.ScrubGitEnv()
	t.Setenv("GIT_DIR", "/nonexistent/devtools-env-test")
	t.Setenv("GIT_WORK_TREE", "/nonexistent/devtools-env-worktree")
	t.Setenv("GIT_CONFIG_GLOBAL", "/tmp/devtools-env-test-gitconfig")
	var gitDir, gitWorkTree, global string
	for _, entry := range gitrun.Env() {
		switch {
		case strings.HasPrefix(entry, "GIT_DIR="):
			gitDir = entry
		case strings.HasPrefix(entry, "GIT_WORK_TREE="):
			gitWorkTree = entry
		case strings.HasPrefix(entry, "GIT_CONFIG_GLOBAL="):
			global = entry
		}
	}
	if gitDir != "" || gitWorkTree != "" {
		t.Fatalf("Env must drop git repo state, got %q and %q", gitDir, gitWorkTree)
	}
	if global != "GIT_CONFIG_GLOBAL=/tmp/devtools-env-test-gitconfig" {
		t.Fatalf("Env must keep the developer config pointer, got %q", global)
	}
}

func TestExecInheritedKeepsGitExportedIndex(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	repo.Write("f.txt", "content\n")
	alt := filepath.Join(repo.Dir, ".git", "alt-index")
	t.Setenv("GIT_INDEX_FILE", alt)
	if _, err := gitrun.RunInherited(context.Background(), repo.Dir, "update-index", "--add", "f.txt"); err != nil {
		t.Fatalf("RunInherited update-index: %v", err)
	}
	out, err := gitrun.RunInherited(context.Background(), repo.Dir, "ls-files")
	if err != nil {
		t.Fatalf("RunInherited ls-files: %v", err)
	}
	if got := strings.TrimSpace(out); got != "f.txt" {
		t.Fatalf("ls-files = %q, want the file registered in the git-exported index", got)
	}
}

func TestExecFailsOnCancelledContext(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, _, err := gitrun.Exec(ctx, repo.Dir, "", "rev-parse", "HEAD")
	if err == nil {
		t.Fatal("Exec expected error on a cancelled context")
	}
	if !errors.Is(err, context.Canceled) && !strings.Contains(err.Error(), "kill") {
		t.Fatalf("error %v is neither cancellation nor a killed process", err)
	}
}
