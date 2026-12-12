package ir_test

import (
	"reflect"
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
)

func TestNormalizeArgv0ReturnsPlainBinaryName(t *testing.T) {
	if name, ok := ir.NormalizeArgv0([]string{"git", "commit"}); !ok || name != "git" {
		t.Fatalf("name = %q/%v, want git/true", name, ok)
	}
	if name, ok := ir.NormalizeArgv0([]string{"/usr/bin/git", "push"}); !ok || name != "git" {
		t.Fatalf("name = %q/%v, want git/true", name, ok)
	}
}

func TestTokenBasenameStripsExeSuffixCaseInsensitively(t *testing.T) {
	cases := map[string]string{
		"git":            "git",
		"git.exe":        "git",
		"GIT.EXE":        "GIT",
		"Git.Exe":        "Git",
		"/usr/bin/git":   "git",
		"/x/git.exe":     "git",
		"env.exe":        "env",
		"/usr/bin/env":   "env",
		"gite.exe":       "gite",
		"git.exe.bak":    "git.exe.bak",
		"git.sh":         "git.sh",
		".exe":           ".exe",
		"exe":            "exe",
		"C:/x/git.exe":   "git",
		"C:\\x\\git.exe": "C:\\x\\git",
	}
	for token, want := range cases {
		if got := ir.TokenBasename(token); got != want {
			t.Fatalf("TokenBasename(%q) = %q, want %q", token, got, want)
		}
	}
}

func TestIsGitBinaryAcceptsWindowsAndPathQualifiedForms(t *testing.T) {
	for _, token := range []string{"git", "git.exe", "GIT.EXE", "Git", "/usr/bin/git", "C:/Program Files/Git/bin/git.exe"} {
		if !ir.IsGitBinary(token) {
			t.Fatalf("token %q not reported as git binary", token)
		}
	}
	for _, token := range []string{"gitex", "gite.exe", "git.exe.bak", "git.sh", "gitbot", "mygit", "github-cli", "/usr/bin/gitt", "GITX.EXE"} {
		if ir.IsGitBinary(token) {
			t.Fatalf("token %q unexpectedly reported as git binary", token)
		}
	}
}

func TestNormalizeArgv0UnwrapsExeWrapperForms(t *testing.T) {
	for _, argv := range [][]string{
		{"env.exe", "git", "commit"},
		{"timeout.exe", "30", "git", "push"},
		{"C:/Program Files/Git/usr/bin/env.exe", "git", "commit"},
	} {
		if name, ok := ir.NormalizeArgv0(argv); !ok || !ir.IsGitBinary(name) {
			t.Fatalf("argv %q: name = %q/%v, want git binary", argv, name, ok)
		}
	}
}

func TestNormalizeArgv0StripsAllowedWrapperPrefixes(t *testing.T) {
	for _, argv := range [][]string{
		{"env", "git", "commit"},
		{"command", "git", "commit"},
		{"exec", "git", "commit"},
		{"nice", "git", "commit"},
		{"sudo", "git", "push"},
		{"timeout", "30", "git", "push"},
		{"/usr/bin/env", "git", "commit"},
		{"/usr/bin/timeout", "30", "git", "push"},
	} {
		if name, ok := ir.NormalizeArgv0(argv); !ok || name != "git" {
			t.Fatalf("argv %q: name = %q/%v, want git/true", argv, name, ok)
		}
	}
}

func TestNormalizeArgv0ReturnsFalseForEmptyArgv(t *testing.T) {
	if _, ok := ir.NormalizeArgv0([]string{}); ok {
		t.Fatal("ok = true, want false")
	}
}

func TestSplitEnvAssignmentsSplitsLeadingKeyValueTokens(t *testing.T) {
	assignments, rest := ir.SplitEnvAssignments([]string{"FOO=1", "BAR=x y", "git", "push"})
	want := []ir.EnvAssignment{{Name: "FOO", Value: "1"}, {Name: "BAR", Value: "x y"}}
	if !reflect.DeepEqual(assignments, want) {
		t.Fatalf("assignments = %v, want %v", assignments, want)
	}
	if !reflect.DeepEqual(rest, []string{"git", "push"}) {
		t.Fatalf("rest = %q, want [git push]", rest)
	}
}

func TestSplitEnvAssignmentsReturnsEmptyForArgvWithoutAssignments(t *testing.T) {
	assignments, rest := ir.SplitEnvAssignments([]string{"git", "commit"})
	if len(assignments) != 0 {
		t.Fatalf("assignments = %v, want empty", assignments)
	}
	if !reflect.DeepEqual(rest, []string{"git", "commit"}) {
		t.Fatalf("rest = %q, want [git commit]", rest)
	}
}

func TestFindGitSubcommandFindsSubcommandAfterGlobalOptions(t *testing.T) {
	cases := []struct {
		argv  []string
		index int
		name  string
	}{
		{[]string{"git", "commit"}, 1, "commit"},
		{[]string{"git", "-C", "sub", "commit"}, 3, "commit"},
		{[]string{"git", "--paginate", "log"}, 2, "log"},
		{[]string{"sudo", "git", "push"}, 2, "push"},
		{[]string{"/usr/bin/git", "commit"}, 1, "commit"},
		{[]string{"/usr/bin/git", "-C", "sub", "push"}, 3, "push"},
		{[]string{"git.exe", "commit"}, 1, "commit"},
		{[]string{"GIT.EXE", "push"}, 1, "push"},
		{[]string{"git.exe", "-C", "sub", "commit"}, 3, "commit"},
		{[]string{"git.exe", "COMMIT"}, 1, "COMMIT"},
	}
	for _, testCase := range cases {
		index, name, ok := ir.FindGitSubcommand(testCase.argv)
		if !ok || index != testCase.index || name != testCase.name {
			t.Fatalf("argv %q: got (%d,%q,%v), want (%d,%q,true)", testCase.argv, index, name, ok, testCase.index, testCase.name)
		}
	}
}

func TestFindGitSubcommandReturnsFalseForNonGitCommands(t *testing.T) {
	if _, _, ok := ir.FindGitSubcommand([]string{"ls", "-la"}); ok {
		t.Fatal("ok = true, want false")
	}
}

func TestFindGitSubcommandReturnsFalseAfterPathspecSeparator(t *testing.T) {
	if _, _, ok := ir.FindGitSubcommand([]string{"git", "--", "file"}); ok {
		t.Fatal("ok = true, want false")
	}
}

func TestFindGitSubcommandReturnsFalseWhenOnlyOptionsArePresent(t *testing.T) {
	if _, _, ok := ir.FindGitSubcommand([]string{"git", "-C", "sub"}); ok {
		t.Fatal("ok = true, want false")
	}
}

func TestContainsControlCharsIgnoresTabAndNewlineOnly(t *testing.T) {
	if ir.ContainsControlChars("git commit -m \"a\tb\nc\"") {
		t.Fatal("tab/newline reported as control chars")
	}
	for _, input := range []string{"git push\r", "git push\x00", "git push\x7f", "git push\x1b"} {
		if !ir.ContainsControlChars(input) {
			t.Fatalf("input %q not reported as control chars", input)
		}
	}
}

func TestIsProtectedConfigKeyAcceptsExactPrefixAndKeyValueForms(t *testing.T) {
	for _, key := range []string{"core.hooksPath", "commit.gpgsign", "alias.rt", "alias.rt=update-ref", "core.hooksPath=/tmp/h"} {
		if !ir.IsProtectedConfigKey(key) {
			t.Fatalf("key %q not protected", key)
		}
	}
	for _, key := range []string{"user.name", "commit.gpgsig", "aliasfoo.x", "remote.origin.url"} {
		if ir.IsProtectedConfigKey(key) {
			t.Fatalf("key %q unexpectedly protected", key)
		}
	}
}
