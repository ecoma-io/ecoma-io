// Suite lọc file theo vùng gitignore của PostToolUse hook.
package lint_test

import (
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/agent-hooks/lint/internal/lint"
)

func TestFilterIgnoredKeepsFreshFilesAndDropsGitignoredOnesInInputOrder(t *testing.T) {
	repo := testutils.NewGitRepo(t)
	repo.Write("committed.ts", "x")
	repo.Write(".gitignore", "ignored/\n")
	repo.Commit("initial")
	repo.Write("fresh.ts", "x")
	repo.Write("ignored/generated.ts", "x")
	repo.Write("staged.md", "x")
	repo.Git("add", "staged.md")

	files := []string{
		filepath.Join(repo.Dir, "ignored", "generated.ts"),
		filepath.Join(repo.Dir, "committed.ts"),
		filepath.Join(repo.Dir, "fresh.ts"),
		filepath.Join(repo.Dir, "staged.md"),
	}

	kept, err := lint.FilterIgnored(lint.SpawnTool, repo.Dir, nil, files)

	if err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
	want := []string{
		filepath.Join(repo.Dir, "committed.ts"),
		filepath.Join(repo.Dir, "fresh.ts"),
		filepath.Join(repo.Dir, "staged.md"),
	}
	if strings.Join(kept, "\n") != strings.Join(want, "\n") {
		t.Fatalf("kept = %q, want %q", kept, want)
	}
}

func TestFilterIgnoredFeedsPathsThroughStdinAndParsesReportedOnes(t *testing.T) {
	root := t.TempDir()
	files := []string{filepath.Join(root, "a b.ts"), filepath.Join(root, "sub", "c.ts")}
	var gotArgv, gotStdin []string
	run := func(argv []string, cwd string, _ []string, stdin string) lint.RunResult {
		gotArgv = argv
		gotStdin = []string{stdin}
		if cwd != root {
			t.Fatalf("cwd = %q, want %q", cwd, root)
		}
		return lint.RunResult{Exit: 0, Spawned: true, Stdout: "a b.ts\x00"}
	}

	kept, err := lint.FilterIgnored(run, root, nil, files)

	if err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
	wantArgv := []string{"git", "check-ignore", "-z", "--stdin"}
	if strings.Join(gotArgv, "\n") != strings.Join(wantArgv, "\n") {
		t.Fatalf("argv = %q, want %q", gotArgv, wantArgv)
	}
	if gotStdin[0] != "a b.ts\x00sub/c.ts\x00" {
		t.Fatalf("stdin = %q, want NUL-joined rel paths", gotStdin[0])
	}
	if len(kept) != 1 || kept[0] != files[1] {
		t.Fatalf("kept = %q, want only %q", kept, files[1])
	}
}

func TestFilterIgnoredKeepsEveryFileWhenCheckIgnoreExitsOne(t *testing.T) {
	root := t.TempDir()
	files := []string{filepath.Join(root, "a.ts"), filepath.Join(root, "b.ts")}
	run := func([]string, string, []string, string) lint.RunResult {
		return lint.RunResult{Exit: 1, Spawned: true}
	}

	kept, err := lint.FilterIgnored(run, root, nil, files)

	if err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
	if len(kept) != 2 {
		t.Fatalf("kept = %q, want both files", kept)
	}
}

func TestFilterIgnoredReturnsErrorWhenGitCannotSpawn(t *testing.T) {
	root := t.TempDir()
	run := func([]string, string, []string, string) lint.RunResult {
		return lint.RunResult{Exit: -1, Spawned: false}
	}

	if _, err := lint.FilterIgnored(run, root, nil, []string{filepath.Join(root, "a.ts")}); err == nil || !strings.Contains(err.Error(), "signal") {
		t.Fatalf("err = %v, want spawn failure", err)
	}
}

func TestFilterIgnoredReturnsErrorWhenGitExitsNonZero(t *testing.T) {
	notARepo := t.TempDir()
	run := func([]string, string, []string, string) lint.RunResult {
		return lint.RunResult{Exit: 128, Spawned: true, Stderr: "fatal: not a git repository\n"}
	}

	if _, err := lint.FilterIgnored(run, notARepo, nil, []string{filepath.Join(notARepo, "a.ts")}); err == nil || !containsAll([]string{err.Error()}, "exit 128", "not a git repository") {
		t.Fatalf("err = %v, want git failure detail", err)
	}
}

func TestFilterIgnoredSkipsGitWhenNoFilesRemain(t *testing.T) {
	calls := 0
	run := func([]string, string, []string, string) lint.RunResult {
		calls++
		return lint.RunResult{Exit: 0, Spawned: true}
	}

	kept, err := lint.FilterIgnored(run, t.TempDir(), nil, nil)

	if err != nil {
		t.Fatalf("err = %v, want nil", err)
	}
	if len(kept) != 0 {
		t.Fatalf("kept = %q, want empty", kept)
	}
	if calls != 0 {
		t.Fatalf("calls = %d, want 0", calls)
	}
}
