package testutils_test

import (
	"os"
	"path/filepath"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
)

func TestNewGitRepoCommitsAndWrites(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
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
