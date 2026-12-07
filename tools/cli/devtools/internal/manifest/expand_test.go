package manifest

import (
	"strings"
	"testing"
)

func TestExpandRunPassesLiteralArgvThrough(t *testing.T) {
	argv, err := ExpandRun("./.toolchains/gitleaks dir --exit-code 1", nil, nil)
	if err != nil {
		t.Fatalf("ExpandRun: %v", err)
	}
	want := []string{"./.toolchains/gitleaks", "dir", "--exit-code", "1"}
	if len(argv) != len(want) || strings.Join(argv, "\x00") != strings.Join(want, "\x00") {
		t.Fatalf("argv = %v, want %v", argv, want)
	}
}

func TestExpandRunExpandsStagedFiles(t *testing.T) {
	argv, err := ExpandRun("go run ./tools/cli/devtools format --write {staged_files}", []string{"a.ts", "b dir/c.ts"}, nil)
	if err != nil {
		t.Fatalf("ExpandRun: %v", err)
	}
	want := []string{"go", "run", "./tools/cli/devtools", "format", "--write", "a.ts", "b dir/c.ts"}
	if strings.Join(argv, "\x00") != strings.Join(want, "\x00") {
		t.Fatalf("argv = %v, want %v", argv, want)
	}
}

func TestExpandRunDropsEmptyStagedFiles(t *testing.T) {
	argv, err := ExpandRun("format --write {staged_files}", nil, nil)
	if err != nil {
		t.Fatalf("ExpandRun: %v", err)
	}
	if len(argv) != 2 {
		t.Fatalf("argv = %v, want the two literal words only", argv)
	}
}

func TestExpandRunPicksHookArguments(t *testing.T) {
	argv, err := ExpandRun("pnpm exec commitlint --edit {1}", nil, []string{".git/COMMIT_EDITMSG"})
	if err != nil {
		t.Fatalf("ExpandRun: %v", err)
	}
	if argv[len(argv)-1] != ".git/COMMIT_EDITMSG" {
		t.Fatalf("argv = %v, want the first hook argument last", argv)
	}
}

func TestExpandRunFailsClosedOnMissingArgument(t *testing.T) {
	if _, err := ExpandRun("commitlint --edit {2}", nil, []string{"only-one"}); err == nil {
		t.Fatal("placeholder {2} without a second argument must fail")
	}
	if _, err := ExpandRun("commitlint --edit {1}", nil, nil); err == nil {
		t.Fatal("placeholder {1} without arguments must fail")
	}
}

func TestExpandRunRejectsUnknownPlaceholder(t *testing.T) {
	if _, err := ExpandRun("run {remote_name}", nil, nil); err == nil {
		t.Fatal("unknown placeholder must fail instead of reaching argv")
	}
}

func TestExpandRunRejectsPlaceholderBoundaries(t *testing.T) {
	for _, run := range []string{"x {0}", "x {10}", "x {}", "x {1}{2}", "--out={staged_files}", "--rev={1}", "sed s/a{1}/b/"} {
		if _, err := ExpandRun(run, []string{"f.txt"}, nil); err == nil {
			t.Fatalf("run %q must fail closed, got argv", run)
		}
	}
}

func TestExpandRunKeepsBraceFreeLiterals(t *testing.T) {
	argv, err := ExpandRun("git diff --cached --name-only", nil, nil)
	if err != nil {
		t.Fatalf("ExpandRun: %v", err)
	}
	if len(argv) != 4 {
		t.Fatalf("argv = %v, want the four literal words", argv)
	}
}
