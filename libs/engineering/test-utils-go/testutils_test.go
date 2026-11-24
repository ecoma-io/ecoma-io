package testutils

import (
	"os"
	"path/filepath"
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

func TestNewGitRepoCommitsAndWrites(t *testing.T) {
	ScrubGitEnv()
	repo := NewGitRepo(t)
	repo.Write("nested/dir/file.txt", "hello\n")
	head := repo.Commit("init")
	if len(head) != 40 {
		t.Fatalf("HEAD sha = %q, want a full sha", head)
	}
	data, err := os.ReadFile(filepath.Join(repo.Dir, "nested", "dir", "file.txt"))
	if err != nil || string(data) != "hello\n" {
		t.Fatalf("written file = %q, err = %v", data, err)
	}
	out := repo.Git("status", "--porcelain")
	if out != "" {
		t.Fatalf("repo not clean after commit: %q", out)
	}
}
