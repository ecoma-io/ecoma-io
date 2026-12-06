// Suite đánh giá payload hook PreToolUse qua Evaluate.
package guard_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/guard"
)

func evaluate(t *testing.T, toolInput map[string]any) guard.Decision {
	t.Helper()
	return guard.Evaluate(guard.Payload{ToolInput: toolInput}, func(string) {})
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

func TestBlocksChainedGitPush(t *testing.T) {
	decision := evaluate(t, map[string]any{"command": "git add . && git push", "workdir": "."})
	if decision.Action != guard.Block {
		t.Fatalf("action = %q, want block", decision.Action)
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
		"env -i git update-ref refs/heads/main abc",
		"command -p git update-ref refs/heads/main abc",
	} {
		if decision := guard.FallbackVerdict(command, "simulated failure", func(string) {}); decision.Action != guard.Block {
			t.Fatalf("command %q: action = %q, want block", command, decision.Action)
		}
	}
	if decision := guard.FallbackVerdict("git status", "simulated failure", func(string) {}); decision.Action != guard.Allow {
		t.Fatalf("action = %q, want allow", decision.Action)
	}
}
