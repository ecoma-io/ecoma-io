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
	out, err := gitrun.Run(context.Background(), repo.Dir, "rev-parse", "--show-toplevel")
	if err != nil {
		t.Fatalf("Run with hostile GIT_* env: %v", err)
	}
	if got, want := strings.TrimSpace(out), filepath.Clean(repo.Dir); got != want {
		t.Fatalf("root = %q, want %q (GIT_DIR won over the scrub)", got, want)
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
