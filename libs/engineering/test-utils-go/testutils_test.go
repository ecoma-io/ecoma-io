package testutils

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestScrubGitEnvRemovesGitVariables(t *testing.T) {
	t.Setenv("GIT_DIR", "/elsewhere")
	t.Setenv("GIT_AUTHOR_NAME", "hook")
	ScrubGitEnv()
	if _, ok := os.LookupEnv("GIT_DIR"); ok {
		t.Fatal("GIT_DIR survived the scrub")
	}
	if _, ok := os.LookupEnv("GIT_AUTHOR_NAME"); ok {
		t.Fatal("GIT_AUTHOR_NAME survived the scrub")
	}
	if _, ok := os.LookupEnv("PATH"); !ok {
		t.Fatal("PATH must survive the scrub")
	}
}

func TestNewGitRepoIgnoresHostGitEnvironment(t *testing.T) {
	t.Setenv("GIT_DIR", "/nonexistent/testutils-hostile-dir")
	t.Setenv("GIT_WORK_TREE", "/nonexistent/testutils-hostile-worktree")
	g := NewGitRepo(t)
	if root := strings.TrimSpace(g.Git("rev-parse", "--show-toplevel")); root != filepath.Clean(g.Dir) {
		t.Fatalf("root = %q, want %q (hostile GIT_* must not reach the fixture)", root, filepath.Clean(g.Dir))
	}
}
