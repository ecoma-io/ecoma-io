// Suite đánh giá payload hook PreToolUse qua Evaluate.
package guard_test

import (
	"errors"
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/guard"
	"ecoma.io/tools/agent-hooks/git-guard/internal/prgate"
)

func evaluate(t *testing.T, toolInput map[string]any) guard.Decision {
	t.Helper()
	return guard.Evaluate(guard.Payload{ToolInput: toolInput}, func(string) {}, guard.Options{})
}

func TestBlocksWhenPayloadHasNoCommandField(t *testing.T) {
	for _, toolInput := range []map[string]any{nil, {}, {"command": "   "}} {
		decision := evaluate(t, toolInput)
		if decision.Action != guard.Block {
			t.Fatalf("toolInput %v: action = %q, want block", toolInput, decision.Action)
		}
	}
}

func TestAllowsCleanCommitCommand(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "git commit -m \"fix: parser\"", "description": "commit"})
	if decision.Action != guard.Allow {
		t.Fatalf("action = %q (reason %q), want allow", decision.Action, decision.Reason)
	}
}

func TestAllowsNonGitPipelineWithDupStreamRedirect(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "pnpm exec tsx tools/cli/knowledge/index.ts graph 2>&1 | head -60"})
	if decision.Action != guard.Allow {
		t.Fatalf("action = %q (reason %q), want allow", decision.Action, decision.Reason)
	}
}

func TestBlocksChainedGitPush(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "git add . && git push", "workdir": "."})
	if decision.Action != guard.Block {
		t.Fatalf("action = %q, want block", decision.Action)
	}
}

func TestAllowsChainedNonGitCommands(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "cd /tmp && go build ."})
	if decision.Action != guard.Allow {
		t.Fatalf("action = %q (reason %q), want allow", decision.Action, decision.Reason)
	}
}

func TestAllowsWindowsGitExeStandalone(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "git.exe push origin main"})
	if decision.Action != guard.Allow {
		t.Fatalf("action = %q (reason %q), want allow", decision.Action, decision.Reason)
	}
}

func TestBlocksWindowsGitExeBypassForms(t *testing.T) {
	for _, command := range []string{
		"git.exe commit --no-verify -m x",
		"GIT.EXE update-ref refs/heads/main abc",
		`cmd /c "git push"`,
		`bash.exe -c "git push"`,
		"git add . && git.exe push",
	} {
		decision := evaluate(t, map[string]any{"command": command})
		if decision.Action != guard.Block {
			t.Fatalf("command %q: action = %q (reason %q), want block", command, decision.Action, decision.Reason)
		}
	}
}

func TestBlocksFlatCommitTreePayloads(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "git commit-tree HEAD^{tree} -m x"})
	if decision.Action != guard.Block || !strings.Contains(decision.Reason, "commit-tree") {
		t.Fatalf("action/reason = %q/%q, want block containing commit-tree", decision.Action, decision.Reason)
	}
}

func TestBlocksFlatUpdateRefPayloads(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "git update-ref refs/heads/main abc"})
	if decision.Action != guard.Block {
		t.Fatalf("action = %q, want block", decision.Action)
	}
}

func TestBlocksUnparseableCommands(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "this is ( not bash"})
	if decision.Action != guard.Block {
		t.Fatalf("action = %q, want block", decision.Action)
	}
}

func TestFallbackPreFilterBlocksGitMutationsAfterInfrastructureFailure(t *testing.T) {
	var warnings []string
	report := func(message string) { warnings = append(warnings, message) }

	if decision := guard.FallbackVerdict("git commit -m x", "simulated failure", report); decision.Action != guard.Block {
		t.Fatalf("action = %q, want block", decision.Action)
	}
	if decision := guard.FallbackVerdict("ls -la", "simulated failure", report); decision.Action != guard.Allow {
		t.Fatalf("action = %q, want allow", decision.Action)
	}
	if len(warnings) != 2 {
		t.Fatalf("warnings = %d, want 2", len(warnings))
	}
}

func TestFallbackPreFilterBlocksHookBypassingSubcommandsAndEnvWrappedForms(t *testing.T) {
	for _, command := range []string{
		"git commit-tree HEAD^{tree} -m x",
		"git update-ref refs/heads/main abc",
		"git replace HEAD HEAD~1",
		"git filter-branch --tree-filter 'rm -f x' HEAD",
		"git am 0001.patch",
		"git reset --hard HEAD~1",
		"git apply 0001.patch",
		"git symbolic-ref HEAD refs/heads/main",
		"git symbolic-ref --short HEAD",
		"git branch -f main abc123",
		"git tag -f v1 abc123",
		"env -i git update-ref refs/heads/main abc",
		"command -p git update-ref refs/heads/main abc",
		"gh pr create --body-file x.md",
		"gh pr edit 5 --body description",
	} {
		if decision := guard.FallbackVerdict(command, "simulated failure", func(string) {}); decision.Action != guard.Block {
			t.Fatalf("command %q: action = %q, want block", command, decision.Action)
		}
	}
	if decision := guard.FallbackVerdict("git status", "simulated failure", func(string) {}); decision.Action != guard.Allow {
		t.Fatalf("action = %q, want allow", decision.Action)
	}
	if decision := guard.FallbackVerdict("gh pr view 5", "simulated failure", func(string) {}); decision.Action != guard.Allow {
		t.Fatalf("gh pr view: action = %q, want allow", decision.Action)
	}
}

// Fake validator ghi nhận Request và trả về lỗi cấu hình sẵn.
func fakeValidator(fail error, recorded *[]prgate.Request) func(prgate.Request) error {
	return func(request prgate.Request) error {
		*recorded = append(*recorded, request)
		return fail
	}
}

const testThisRepo = "ecoma-io/ecoma-io"

func evaluateWithValidator(t *testing.T, command string, validator func(prgate.Request) error) guard.Decision {
	t.Helper()
	toolInput := map[string]any{"command": command}
	return guard.Evaluate(
		guard.Payload{ToolInput: toolInput}, func(string) {},
		guard.Options{ThisRepo: testThisRepo, ValidateBody: validator},
	)
}

func TestPullRequestGateValidatesBodyThroughInjectedValidator(t *testing.T) {
	var recorded []prgate.Request
	decision := evaluateWithValidator(t,
		"gh pr create --title \"feat: gate\" --body-file /tmp/pr-body.md",
		fakeValidator(nil, &recorded))
	if decision.Action != guard.Allow {
		t.Fatalf("action = %q (reason %q), want allow", decision.Action, decision.Reason)
	}
	if len(recorded) != 1 || recorded[0].File != "/tmp/pr-body.md" || recorded[0].Stdin != "" {
		t.Fatalf("recorded = %+v, want one file request", recorded)
	}
}

func TestPullRequestGateBlocksWhenValidatorRejectsTheBody(t *testing.T) {
	var recorded []prgate.Request
	decision := evaluateWithValidator(t,
		"gh pr create --body \"Après le rapport de suppression du café\"",
		fakeValidator(errors.New("verdict REVIEW"), &recorded))
	if decision.Action != guard.Block || !strings.Contains(decision.Reason, "verdict REVIEW") {
		t.Fatalf("action/reason = %q/%q, want block carrying validator error", decision.Action, decision.Reason)
	}
	if len(recorded) != 1 || recorded[0].Stdin != "Après le rapport de suppression du café" {
		t.Fatalf("recorded = %+v, want one stdin request", recorded)
	}
}

func TestPullRequestGateWithoutValidatorFailsClosed(t *testing.T) {
	decision := evaluateWithValidator(t,
		"gh pr create --body-file /tmp/pr-body.md", nil)
	if decision.Action != guard.Block || !strings.Contains(decision.Reason, "no validator wired") {
		t.Fatalf("action/reason = %q/%q, want fail-closed block", decision.Action, decision.Reason)
	}
}

func TestPullRequestGatePolicyBlocksWinBeforeValidation(t *testing.T) {
	var recorded []prgate.Request
	decision := evaluateWithValidator(t,
		"gh pr create --fill", fakeValidator(nil, &recorded))
	if decision.Action != guard.Block || !strings.Contains(decision.Reason, "--fill") {
		t.Fatalf("action/reason = %q/%q, want --fill block", decision.Action, decision.Reason)
	}
	if len(recorded) != 0 {
		t.Fatalf("validator must not run for outright blocks: %+v", recorded)
	}
}

func TestPullRequestGateLetsOtherRepoTargetsThrough(t *testing.T) {
	var recorded []prgate.Request
	for _, command := range []string{
		"gh pr create -R owner/other --body-file /tmp/x.md",
		"GH_REPO=owner/other gh pr create --body-file /tmp/x.md",
	} {
		decision := evaluateWithValidator(t, command, fakeValidator(nil, &recorded))
		if decision.Action != guard.Allow {
			t.Fatalf("command %q: action = %q, want allow", command, decision.Action)
		}
	}
	if len(recorded) != 0 {
		t.Fatalf("validator must not run for other-repo shapes: %+v", recorded)
	}
}
