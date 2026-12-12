package bashparser_test

import (
	"slices"
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/bashparser"
	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
)

func TestParseExtractsArgvAndEnvAssignments(t *testing.T) {
	outcome := bashparser.Parse("GIT_DIR=/tmp/.git git push")
	if outcome.Status != ir.OutcomeOK {
		t.Fatalf("status = %q, want ok (reason %q)", outcome.Status, outcome.Reason)
	}
	if len(outcome.Commands) != 1 {
		t.Fatalf("commands = %d, want 1", len(outcome.Commands))
	}
	command := outcome.Commands[0]
	assertArgv(t, command, "git", "push")
	if len(command.EnvAssignments) != 1 {
		t.Fatalf("envAssignments = %d, want 1", len(command.EnvAssignments))
	}
	if command.EnvAssignments[0].Name != "GIT_DIR" || command.EnvAssignments[0].Value != "/tmp/.git" {
		t.Fatalf("envAssignment = %v=%v, want GIT_DIR=/tmp/.git", command.EnvAssignments[0].Name, command.EnvAssignments[0].Value)
	}
}

func TestParseStripsQuotesButKeepsMessageTextIntact(t *testing.T) {
	outcome := bashparser.Parse(`git commit -m "a && b; c | d"`)
	assertOKCommand(t, outcome, "git", "commit", "-m", "a && b; c | d")
}

func TestParseStripsSingleQuotedStrings(t *testing.T) {
	outcome := bashparser.Parse("git commit -m 'plain message'")
	assertOKCommand(t, outcome, "git", "commit", "-m", "plain message")
}

func TestParseExtractsConcatenatedOptionValueForms(t *testing.T) {
	outcome := bashparser.Parse(`git commit --message="x; y" -q`)
	assertOKCommand(t, outcome, "git", "commit", "--message=x; y", "-q")
}

func TestParseJoinsPartialQuotingIntoOneWordLikeBash(t *testing.T) {
	outcome := bashparser.Parse(`git commit -"n" -m ma"in" x`)
	assertOKCommand(t, outcome, "git", "commit", "-n", "-m", "main", "x")
}

func TestParseFoldsLineContinuationsIntoOneWordLikeBash(t *testing.T) {
	outcome := bashparser.Parse("git co\\\nmm\\\nit -m x")
	assertOKCommand(t, outcome, "git", "commit", "-m", "x")
}

func TestParseFoldsWrappedBackslashNewlineAroundGit(t *testing.T) {
	outcome := bashparser.Parse("git \\\n push origin")
	assertOKCommand(t, outcome, "git", "push", "origin")
}

func TestParseOpaqueForDoubleQuotedStringContainingExpansion(t *testing.T) {
	outcome := bashparser.Parse(`git commit -m "$(date)"`)
	if outcome.Status != ir.OutcomeOpaque {
		t.Fatalf("status = %q, want opaque", outcome.Status)
	}
}

func TestParseOpaqueForVariableAssignmentWithEmptyValue(t *testing.T) {
	outcome := bashparser.Parse("FOO= git push")
	if outcome.Status != ir.OutcomeOpaque || outcome.Reason != "variable assignment with complex value" {
		t.Fatalf("status/reason = %q/%q, want opaque/variable assignment with complex value", outcome.Status, outcome.Reason)
	}
}

func TestParseOpaqueForStandaloneVariableAssignment(t *testing.T) {
	outcome := bashparser.Parse("FOO=bar")
	if outcome.Status != ir.OutcomeOpaque || outcome.Reason != "standalone variable assignment (indirection risk)" {
		t.Fatalf("status/reason = %q/%q, want opaque/standalone variable assignment (indirection risk)", outcome.Status, outcome.Reason)
	}
}

func TestParseOpaqueForSubshellsAndSubstitutions(t *testing.T) {
	cases := []struct {
		input  string
		reason string
	}{
		{"(git commit -m x)", "unsupported top-level construct: subshell"},
		{"echo $(git commit -m x)", "unsupported construct in command: command_substitution"},
		{"echo ${HOME}", "unsupported construct in command: parameter_expansion"},
	}
	for _, testCase := range cases {
		t.Run(testCase.input, func(t *testing.T) {
			outcome := bashparser.Parse(testCase.input)
			if outcome.Status != ir.OutcomeOpaque || outcome.Reason != testCase.reason {
				t.Fatalf("status/reason = %q/%q, want opaque/%q", outcome.Status, outcome.Reason, testCase.reason)
			}
		})
	}
}

func TestParseOpaqueForBackgroundExecution(t *testing.T) {
	if outcome := bashparser.Parse("git commit -m x &"); outcome.Status != ir.OutcomeOpaque || outcome.Reason != "anonymous syntax node: &" {
		t.Fatalf("status/reason = %q/%q, want opaque/'anonymous syntax node: &'", outcome.Status, outcome.Reason)
	}
}

func TestParseFlattensListsIntoSeparateCommands(t *testing.T) {
	flatten := func(input string, want ...[]string) {
		t.Helper()
		outcome := bashparser.Parse(input)
		if outcome.Status != ir.OutcomeOK {
			t.Fatalf("%q: status = %q, want ok (reason %q)", input, outcome.Status, outcome.Reason)
		}
		if len(outcome.Commands) != len(want) {
			t.Fatalf("%q: commands = %d, want %d", input, len(outcome.Commands), len(want))
		}
		for i, argv := range want {
			assertArgv(t, outcome.Commands[i], argv...)
		}
	}
	flatten("cd /tmp && go build .", []string{"cd", "/tmp"}, []string{"go", "build", "."})
	flatten("echo a; echo b", []string{"echo", "a"}, []string{"echo", "b"})
	flatten("echo a; echo b; echo c", []string{"echo", "a"}, []string{"echo", "b"}, []string{"echo", "c"})
	flatten("true || echo fallback", []string{"true"}, []string{"echo", "fallback"})
	flatten("a && b && c", []string{"a"}, []string{"b"}, []string{"c"})
	flatten("a && b; c || d", []string{"a"}, []string{"b"}, []string{"c"}, []string{"d"})
	flatten("git log | head -1 && echo done", []string{"git", "log"}, []string{"head", "-1"}, []string{"echo", "done"})
	flatten("git status 2>&1 && echo done", []string{"git", "status"}, []string{"echo", "done"})
	flatten("time git push && echo done", []string{"time", "git", "push"}, []string{"echo", "done"})
	flatten("VAR=x git push && echo done", []string{"git", "push"}, []string{"echo", "done"})
	flatten(`git commit -m "a && b" && echo c`, []string{"git", "commit", "-m", "a && b"}, []string{"echo", "c"})

	outcome := bashparser.Parse("VAR=x git push && echo done")
	if len(outcome.Commands[0].EnvAssignments) != 1 || outcome.Commands[0].EnvAssignments[0].Name != "VAR" {
		t.Fatalf("envAssignments = %v, want VAR", outcome.Commands[0].EnvAssignments)
	}
}

func TestParseOpaqueForUnverifiableListElements(t *testing.T) {
	cases := []struct {
		input  string
		reason string
	}{
		{"! git push && echo done", "unsupported top-level construct: negation"},
		{"git add . && ! git commit -m x", "unsupported top-level construct: negation"},
		{"git add . && git commit -m x &", "anonymous syntax node: &"},
		{"git add . && (git commit -m x)", "unsupported top-level construct: subshell"},
		{"git add . && git commit -m $(date)", "unsupported construct in command: command_substitution"},
		{"git add . && git commit -m x > /tmp/f", "unsupported top-level construct: redirected_statement"},
		{"git add . && export X=1", "unsupported top-level construct: declaration"},
	}
	for _, testCase := range cases {
		t.Run(testCase.input, func(t *testing.T) {
			outcome := bashparser.Parse(testCase.input)
			if outcome.Status != ir.OutcomeOpaque || outcome.Reason != testCase.reason {
				t.Fatalf("status/reason = %q/%q, want opaque/%q", outcome.Status, outcome.Reason, testCase.reason)
			}
		})
	}
}

func TestParseWindowsShapedInputs(t *testing.T) {
	flatten := func(input string, want ...[]string) {
		t.Helper()
		outcome := bashparser.Parse(input)
		if outcome.Status != ir.OutcomeOK {
			t.Fatalf("%q: status = %q, want ok (reason %q)", input, outcome.Status, outcome.Reason)
		}
		for i, argv := range want {
			assertArgv(t, outcome.Commands[i], argv...)
		}
	}
	flatten("git.exe push", []string{"git.exe", "push"})
	flatten("git -C C:/repo status", []string{"git", "-C", "C:/repo", "status"})
	flatten("echo %PATH%", []string{"echo", "%PATH%"})
	flatten(`cmd /c "git push"`, []string{"cmd", "/c", "git push"})

	for _, input := range []string{
		`git -C C:\repo status`,
		`git -C "C:\repo" status`,
		`C:\tools\tool.exe --flag`,
	} {
		outcome := bashparser.Parse(input)
		if outcome.Status != ir.OutcomeOpaque || outcome.Reason != "argument is not a plain word" {
			t.Fatalf("%q: status/reason = %q/%q, want opaque/'argument is not a plain word'", input, outcome.Status, outcome.Reason)
		}
	}
}

func TestParseFlattensPipelinesIntoSeparateCommands(t *testing.T) {
	outcome := bashparser.Parse("git log | wc -l")
	if outcome.Status != ir.OutcomeOK {
		t.Fatalf("status = %q, want ok (reason %q)", outcome.Status, outcome.Reason)
	}
	if len(outcome.Commands) != 2 {
		t.Fatalf("commands = %d, want 2", len(outcome.Commands))
	}
	assertArgv(t, outcome.Commands[0], "git", "log")
	assertArgv(t, outcome.Commands[1], "wc", "-l")

	outcome = bashparser.Parse("git log | grep main | tail -1")
	if outcome.Status != ir.OutcomeOK || len(outcome.Commands) != 3 {
		t.Fatalf("status/commands = %q/%d, want ok/3 (reason %q)", outcome.Status, len(outcome.Commands), outcome.Reason)
	}
	assertArgv(t, outcome.Commands[0], "git", "log")
	assertArgv(t, outcome.Commands[1], "grep", "main")
	assertArgv(t, outcome.Commands[2], "tail", "-1")

	outcome = bashparser.Parse("git push --quiet |& cat")
	if outcome.Status != ir.OutcomeOK || len(outcome.Commands) != 2 {
		t.Fatalf("status/commands = %q/%d, want ok/2 (reason %q)", outcome.Status, len(outcome.Commands), outcome.Reason)
	}
	assertArgv(t, outcome.Commands[1], "cat")
}

func TestParseAllowsPureDupRedirects(t *testing.T) {
	for _, input := range []string{
		"git status 2>&1",
		"git status >&1",
		"git status 1>&2",
		"git status 2>&-",
		"git status 2<&1",
		"git status 2>&1 | head -60",
	} {
		outcome := bashparser.Parse(input)
		if outcome.Status != ir.OutcomeOK {
			t.Fatalf("%q: status = %q, want ok (reason %q)", input, outcome.Status, outcome.Reason)
		}
	}
}

func TestParseOpaqueForNonDupRedirects(t *testing.T) {
	cases := []struct {
		input  string
		reason string
	}{
		{"git status 2>&$x", "unsupported top-level construct: redirected_statement"},
		{"git status 2>{fd}", "unsupported top-level construct: redirected_statement"},
		{"git status &> /tmp/f", "unsupported top-level construct: redirected_statement"},
		{"git log > /tmp/f | head -5", "unsupported top-level construct: redirected_statement"},
	}
	for _, testCase := range cases {
		t.Run(testCase.input, func(t *testing.T) {
			outcome := bashparser.Parse(testCase.input)
			if outcome.Status != ir.OutcomeOpaque || outcome.Reason != testCase.reason {
				t.Fatalf("status/reason = %q/%q, want opaque/%q", outcome.Status, outcome.Reason, testCase.reason)
			}
		})
	}
}

func TestParseOpaqueForUnverifiablePipelineElements(t *testing.T) {
	cases := []struct {
		input  string
		reason string
	}{
		{"$(date) | head -1", "unsupported construct in command: command_substitution"},
		{"(git status) | head -1", "unsupported top-level construct: subshell"},
		{"time git log | head -1", "unsupported top-level construct: time around a non-plain command"},
		{"! git log | head -1", "unsupported top-level construct: negation"},
		{"git log | head -1 &", "anonymous syntax node: &"},
		{"git log | export X=1", "unsupported top-level construct: declaration"},
	}
	for _, testCase := range cases {
		t.Run(testCase.input, func(t *testing.T) {
			outcome := bashparser.Parse(testCase.input)
			if outcome.Status != ir.OutcomeOpaque || outcome.Reason != testCase.reason {
				t.Fatalf("status/reason = %q/%q, want opaque/%q", outcome.Status, outcome.Reason, testCase.reason)
			}
		})
	}
}

func TestParseOpaqueForRedirectionsAndHeredocs(t *testing.T) {
	for _, input := range []string{"git commit -m x > /tmp/f", "> foo", "git commit -m x << EOF"} {
		outcome := bashparser.Parse(input)
		if outcome.Status != ir.OutcomeOpaque || outcome.Reason != "unsupported top-level construct: redirected_statement" {
			t.Fatalf("%q: status/reason = %q/%q, want opaque/redirected_statement", input, outcome.Status, outcome.Reason)
		}
	}
}

func TestParseOpaqueForNegationAndExportDeclaration(t *testing.T) {
	if outcome := bashparser.Parse("! git push"); outcome.Status != ir.OutcomeOpaque {
		t.Fatalf("status = %q, want opaque", outcome.Status)
	}
	outcome := bashparser.Parse("export GIT_DIR=/tmp git push")
	if outcome.Status != ir.OutcomeOpaque || outcome.Reason != "unsupported top-level construct: declaration" {
		t.Fatalf("status/reason = %q/%q, want opaque/declaration", outcome.Status, outcome.Reason)
	}
}

func TestParseOpaqueForAnsiCAndLocaleQuotedStrings(t *testing.T) {
	// bash decode ANSI-C escape nên text thô lệch argv thật: chấp nhận raw là
	// false-allow cho `$'--no\x2dverify'`.
	if outcome := bashparser.Parse(`git commit -m $'--no\x2dverify'`); outcome.Status != ir.OutcomeOpaque {
		t.Fatalf("ANSI-C: status = %q, want opaque", outcome.Status)
	}
	if outcome := bashparser.Parse(`git commit -m $"--no-verify"`); outcome.Status != ir.OutcomeOpaque {
		t.Fatalf("locale string: status = %q, want opaque", outcome.Status)
	}
}

func TestParseOpaqueForUnquotedWordsContainingBackslash(t *testing.T) {
	for _, input := range []string{`git co\mm\it -m x`, `\git commit -m x`} {
		outcome := bashparser.Parse(input)
		if outcome.Status != ir.OutcomeOpaque {
			t.Fatalf("%q: status = %q, want opaque (raw backslash diverges from bash)", input, outcome.Status)
		}
	}
}

func TestParseOpaqueForControlCharacters(t *testing.T) {
	// \r dính token mà AST không thấy, NUL bị mvdan nuốt: fail-closed trước
	// khi parser nhìn thấy.
	if outcome := bashparser.Parse("git push\r"); outcome.Status != ir.OutcomeOpaque {
		t.Fatalf("status = %q, want opaque", outcome.Status)
	}
	if outcome := bashparser.Parse("git push\x00"); outcome.Status != ir.OutcomeOpaque {
		t.Fatalf("NUL: status = %q, want opaque", outcome.Status)
	}
}

func TestParseErrorForMalformedSyntax(t *testing.T) {
	outcome := bashparser.Parse("this is ( not bash")
	if outcome.Status != ir.OutcomeError || outcome.Reason != "bash syntax error" {
		t.Fatalf("status/reason = %q/%q, want error/'bash syntax error'", outcome.Status, outcome.Reason)
	}
}

func TestParseErrorForUnclosedQuote(t *testing.T) {
	outcome := bashparser.Parse("git commit -m 'unterminated")
	if outcome.Status != ir.OutcomeError {
		t.Fatalf("status = %q, want error", outcome.Status)
	}
}

func TestParseIgnoresComments(t *testing.T) {
	outcome := bashparser.Parse("# just a note\ngit status")
	if outcome.Status != ir.OutcomeOK {
		t.Fatalf("status = %q, want ok", outcome.Status)
	}
}

func TestParseOpaqueForEmptyInput(t *testing.T) {
	outcome := bashparser.Parse("")
	if outcome.Status != ir.OutcomeOpaque || outcome.Reason != "no commands parsed" {
		t.Fatalf("status/reason = %q/%q, want opaque/'no commands parsed'", outcome.Status, outcome.Reason)
	}
}

func assertOKCommand(t *testing.T, outcome ir.ParseOutcome, want ...string) {
	t.Helper()
	if outcome.Status != ir.OutcomeOK {
		t.Fatalf("status = %q, want ok (reason %q)", outcome.Status, outcome.Reason)
	}
	if len(outcome.Commands) != 1 {
		t.Fatalf("commands = %d, want 1", len(outcome.Commands))
	}
	assertArgv(t, outcome.Commands[0], want...)
}

func assertArgv(t *testing.T, command ir.SimpleCommand, want ...string) {
	t.Helper()
	if !slices.Equal(command.Argv, want) {
		t.Fatalf("argv = %q, want %q", command.Argv, want)
	}
}
