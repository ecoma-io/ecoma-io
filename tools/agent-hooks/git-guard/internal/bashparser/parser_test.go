package bashparser_test

import (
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

func TestParseOpaqueForListsPipelinesSubshellsSubstitutions(t *testing.T) {
	cases := []struct {
		input  string
		reason string
	}{
		{"git add . && git commit -m x", "unsupported top-level construct: list"},
		{"git commit -m x || echo f", "unsupported top-level construct: list"},
		{"git log | wc -l", "unsupported top-level construct: pipeline"},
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

func TestParseOpaqueForBackgroundAndStatementSeparators(t *testing.T) {
	if outcome := bashparser.Parse("git commit -m x &"); outcome.Status != ir.OutcomeOpaque || outcome.Reason != "anonymous syntax node: &" {
		t.Fatalf("status/reason = %q/%q, want opaque/'anonymous syntax node: &'", outcome.Status, outcome.Reason)
	}
	if outcome := bashparser.Parse("git status; git push"); outcome.Status != ir.OutcomeOpaque || outcome.Reason != "anonymous syntax node: ;" {
		t.Fatalf("status/reason = %q/%q, want opaque/'anonymous syntax node: ;'", outcome.Status, outcome.Reason)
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
	if len(command.Argv) != len(want) {
		t.Fatalf("argv = %q, want %q", command.Argv, want)
	}
	for i, token := range command.Argv {
		if token != want[i] {
			t.Fatalf("argv = %q, want %q", command.Argv, want)
		}
	}
}
