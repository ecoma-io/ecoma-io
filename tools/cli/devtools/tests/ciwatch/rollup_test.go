package ciwatch_test

import (
	"slices"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ciwatch"
)

func mustCheck(t *testing.T, node *ciwatch.CheckNode) ciwatch.CheckNode {
	t.Helper()
	if node == nil {
		t.Fatal("expected a check node")
	}
	return *node
}

func TestNormalizeRollupNodeCompletedCheckRun(t *testing.T) {
	node := ciwatch.NormalizeRollupNode(map[string]any{
		"__typename": "CheckRun",
		"name":       "ci/lint",
		"status":     "COMPLETED",
		"conclusion": "FAILURE",
	})
	if node == nil || node.Name != "ci/lint" || node.Status != "COMPLETED" || *node.Conclusion != "FAILURE" {
		t.Fatalf("got %+v", node)
	}
}

func TestNormalizeRollupNodeSuccessfulStatusContext(t *testing.T) {
	node := ciwatch.NormalizeRollupNode(map[string]any{
		"__typename": "StatusContext",
		"context":    "codecov",
		"state":      "SUCCESS",
	})
	if node == nil || node.Name != "codecov" || node.Status != "COMPLETED" || *node.Conclusion != "SUCCESS" {
		t.Fatalf("got %+v", node)
	}
}

func TestNormalizeRollupNodeExpectedStatusContextIsPending(t *testing.T) {
	node := ciwatch.NormalizeRollupNode(map[string]any{
		"__typename": "StatusContext",
		"context":    "codecov",
		"state":      "EXPECTED",
	})
	if node == nil || node.Name != "codecov" || node.Status != "PENDING" || node.Conclusion != nil {
		t.Fatalf("got %+v", node)
	}
}

func TestNormalizeRollupNodeMapsFailureAndErrorStatesIntoFailingChecks(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		mustCheck(t, ciwatch.NormalizeRollupNode(map[string]any{
			"__typename": "StatusContext", "context": "codecov", "state": "FAILURE",
		})),
		mustCheck(t, ciwatch.NormalizeRollupNode(map[string]any{
			"__typename": "StatusContext", "context": "coverage", "state": "ERROR",
		})),
	})
	if !verdict.Terminal || !verdict.Failed {
		t.Fatalf("expected terminal failure, got %+v", verdict)
	}
	if len(verdict.Failing) != 2 || verdict.Failing[0] != "codecov" || verdict.Failing[1] != "coverage" {
		t.Fatalf("expected failing [codecov coverage], got %v", verdict.Failing)
	}
}

func TestNormalizeRollupNodeRejectsNumericNameAndEmptyContext(t *testing.T) {
	if node := ciwatch.NormalizeRollupNode(map[string]any{"__typename": "CheckRun", "name": 42}); node != nil {
		t.Fatalf("expected nil for numeric name, got %+v", node)
	}
	if node := ciwatch.NormalizeRollupNode(map[string]any{"__typename": "StatusContext", "context": ""}); node != nil {
		t.Fatalf("expected nil for empty context, got %+v", node)
	}
}

func TestNormalizeRollupNodeRejectsNodesWithoutUsableName(t *testing.T) {
	if node := ciwatch.NormalizeRollupNode(map[string]any{"__typename": "CheckRun"}); node != nil {
		t.Fatalf("expected nil, got %+v", node)
	}
	if node := ciwatch.NormalizeRollupNode(map[string]any{"name": ""}); node != nil {
		t.Fatalf("expected nil, got %+v", node)
	}
}

func TestClassifyRollupEmptyRollupIsNotTerminal(t *testing.T) {
	verdict := ciwatch.ClassifyRollup(nil)
	if verdict.Terminal || verdict.Total != 0 {
		t.Fatalf("expected non-terminal empty verdict, got %+v", verdict)
	}
}

func TestClassifyRollupPassesOnSuccessNeutralSkipped(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		{Name: "b", Status: "COMPLETED", Conclusion: new("NEUTRAL")},
		{Name: "c", Status: "COMPLETED", Conclusion: new("SKIPPED")},
	})
	if !verdict.Terminal || verdict.Failed {
		t.Fatalf("expected terminal pass, got %+v", verdict)
	}
}

func TestClassifyRollupFailsOnFailureTimedOutAndCancelled(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		{Name: "b", Status: "COMPLETED", Conclusion: new("FAILURE")},
		{Name: "c", Status: "COMPLETED", Conclusion: new("TIMED_OUT")},
		{Name: "d", Status: "COMPLETED", Conclusion: new("CANCELLED")},
	})
	if !verdict.Terminal || !verdict.Failed {
		t.Fatalf("expected terminal failure, got %+v", verdict)
	}
	if want := []string{"b", "c"}; !equalStrings(verdict.Failing, want) {
		t.Fatalf("expected failing %v, got %v", want, verdict.Failing)
	}
	if want := []string{"d"}; !equalStrings(verdict.Cancelled, want) {
		t.Fatalf("expected cancelled %v, got %v", want, verdict.Cancelled)
	}
}

func TestClassifyRollupSeparatesCancelledOnlyFromRealFailures(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("CANCELLED")},
		{Name: "b", Status: "COMPLETED", Conclusion: new("SKIPPED")},
	})
	if !verdict.Terminal || !verdict.Failed {
		t.Fatalf("expected terminal failure, got %+v", verdict)
	}
	if len(verdict.Failing) != 0 {
		t.Fatalf("expected no failing checks, got %v", verdict.Failing)
	}
	if want := []string{"a"}; !equalStrings(verdict.Cancelled, want) {
		t.Fatalf("expected cancelled %v, got %v", want, verdict.Cancelled)
	}
	if verdict.Passed != 0 {
		t.Fatalf("expected 0 passed, got %d", verdict.Passed)
	}
}

func TestClassifyRollupCountsOnlySuccessAsPassed(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		{Name: "b", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		{Name: "c", Status: "COMPLETED", Conclusion: new("SKIPPED")},
	})
	if verdict.Passed != 2 {
		t.Fatalf("expected passed=2, got %d", verdict.Passed)
	}
}

func TestClassifyRollupRunningCheckWithOldFailureIsNotTerminal(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		{Name: "ci/test", Status: "IN_PROGRESS", Conclusion: new("FAILURE")},
	})
	if verdict.Terminal {
		t.Fatalf("expected non-terminal during rerun, got %+v", verdict)
	}
	if want := []string{"ci/test"}; !equalStrings(verdict.Active, want) || !equalStrings(verdict.Rerunning, want) {
		t.Fatalf("expected active/rerunning %v, got active=%v rerunning=%v", want, verdict.Active, verdict.Rerunning)
	}
	if len(verdict.Failing) != 0 {
		t.Fatalf("expected no failing checks, got %v", verdict.Failing)
	}
}

func TestClassifyRollupTreatsQueuedWaitingPendingAsActive(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "QUEUED"},
		{Name: "b", Status: "WAITING"},
		{Name: "c", Status: "PENDING"},
	})
	if verdict.Terminal {
		t.Fatalf("expected non-terminal, got %+v", verdict)
	}
	if want := []string{"a", "b", "c"}; !equalStrings(verdict.Active, want) {
		t.Fatalf("expected active %v, got %v", want, verdict.Active)
	}
	if len(verdict.Rerunning) != 0 {
		t.Fatalf("expected no rerunning checks, got %v", verdict.Rerunning)
	}
}

func TestClassifyRollupCompletedWithNullConclusionIsAmbiguous(t *testing.T) {
	verdict := ciwatch.ClassifyRollup([]ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED"},
	})
	if verdict.Terminal {
		t.Fatalf("expected non-terminal, got %+v", verdict)
	}
	if want := []string{"a"}; !equalStrings(verdict.Ambiguous, want) {
		t.Fatalf("expected ambiguous %v, got %v", want, verdict.Ambiguous)
	}
}

func equalStrings(got, want []string) bool {
	return slices.Equal(got, want)
}
