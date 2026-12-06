package testutils

import (
	"os"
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
