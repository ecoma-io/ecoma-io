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
