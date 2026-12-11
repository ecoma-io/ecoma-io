package ciwatch_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ciwatch"
)

func sampleVerdict(over ciwatch.RollupVerdict) ciwatch.RollupVerdict {
	verdict := ciwatch.RollupVerdict{
		Total: 2, Passed: 2, Terminal: true,
	}
	if over.Total != 0 {
		verdict.Total = over.Total
	}
	if over.Passed != 0 {
		verdict.Passed = over.Passed
	}
	verdict.Terminal = over.Terminal
	verdict.Failed = over.Failed
	verdict.Active = over.Active
	verdict.Failing = over.Failing
	verdict.Cancelled = over.Cancelled
	verdict.Rerunning = over.Rerunning
	verdict.Ambiguous = over.Ambiguous
	return verdict
}

func renderChecks() []ciwatch.CheckNode {
	return []ciwatch.CheckNode{
		{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("FAILURE")},
		{Name: "ci/test", Status: "IN_PROGRESS"},
	}
}

func TestRenderEvidenceEmitsOneStatusLinePerCheckWithLiteralNull(t *testing.T) {
	lines := ciwatch.RenderEvidence(renderChecks())
	want := []string{
		"EVIDENCE ci/lint|COMPLETED|FAILURE",
		"EVIDENCE ci/test|IN_PROGRESS|null",
	}
	if !equalStrings(lines, want) {
		t.Fatalf("expected %v, got %v", want, lines)
	}
}

func TestRenderHeaderCarriesModePrShortHeadRepoAndBudgets(t *testing.T) {
	lines := ciwatch.RenderHeader("watch", 518, false, "abcdefghijklmnop", "ecoma-io/ecoma", 20, 1800)
	want := "CI-WATCH mode=watch pr=518 head=abcdefgh repo=ecoma-io/ecoma interval=20s timeout=1800s"
	if len(lines) != 1 || lines[0] != want {
		t.Fatalf("expected %q, got %v", want, lines)
	}
}

func TestRenderStateReportsCountsPerCategory(t *testing.T) {
	line := ciwatch.RenderState(sampleVerdict(ciwatch.RollupVerdict{
		Total: 4, Active: []string{"a", "b"}, Rerunning: []string{"b"}, Terminal: false,
	}))
	want := "STATE total=4 active=2 failing=0 rerunning=1 ambiguous=0"
	if line != want {
		t.Fatalf("expected %q, got %q", want, line)
	}
}

func TestRenderRerunningNoteExplainsStaleConclusions(t *testing.T) {
	line := ciwatch.RenderRerunningNote([]string{"ci/test"})
	for _, fragment := range []string{"rerun-in-progress checks=ci/test", "STALE", "gh pr checks"} {
		if !strings.Contains(line, fragment) {
			t.Fatalf("expected %q in %q", fragment, line)
		}
	}
}

func TestRenderVerdictBlockOmitsEvidenceNotesAndNextWhenAbsent(t *testing.T) {
	lines := ciwatch.RenderVerdictBlock("NOT_TERMINAL", "some reason", nil, nil, "")
	want := []string{"VERDICT NOT_TERMINAL", "WHY some reason"}
	if !equalStrings(lines, want) {
		t.Fatalf("expected %v, got %v", want, lines)
	}
}

func TestRenderVerdictCiSuccessExplainsTerminalTestAndAuthoritativeSource(t *testing.T) {
	lines := ciwatch.RenderVerdictCiSuccess(sampleVerdict(ciwatch.RollupVerdict{Total: 3, Passed: 3}), []ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("SUCCESS")},
	}, nil)
	if lines[0] != "VERDICT CI_SUCCESS" {
		t.Fatalf("expected VERDICT CI_SUCCESS first, got %q", lines[0])
	}
	if !hasLine(lines, "WHY all 3 checks") || !hasFragment(lines, "authoritative-source=statusCheckRollup") || !strings.HasPrefix(lines[len(lines)-1], "NEXT ") {
		t.Fatalf("missing required lines: %v", lines)
	}
	if !hasFragment(lines, "fetch and adjudicate them via devtools pr-findings") {
		t.Fatalf("missing review-findings pointer in NEXT: %v", lines)
	}
}

func TestRenderVerdictCiSuccessZeroPassingWarnsNothingVerified(t *testing.T) {
	lines := ciwatch.RenderVerdictCiSuccess(ciwatch.RollupVerdict{Total: 2, Passed: 0, Terminal: true}, []ciwatch.CheckNode{
		{Name: "meta", Status: "COMPLETED", Conclusion: new("SKIPPED")},
		{Name: "docs", Status: "COMPLETED", Conclusion: new("NEUTRAL")},
	}, nil)
	if lines[0] != "VERDICT CI_SUCCESS" {
		t.Fatalf("expected VERDICT CI_SUCCESS, got %q", lines[0])
	}
	if !hasFragment(lines, "0 checks actually ran") || !hasFragment(lines, `not "green"`) {
		t.Fatalf("missing nothing-verified warning: %v", lines)
	}
}

func TestRenderVerdictCiSuccessNotesMergeQueueMembership(t *testing.T) {
	lines := ciwatch.RenderVerdictCiSuccess(sampleVerdict(ciwatch.RollupVerdict{Total: 1, Passed: 1}), []ciwatch.CheckNode{
		{Name: "a", Status: "COMPLETED", Conclusion: new("SUCCESS")},
	}, new("AWAITING_CHECKS"))
	if !hasFragment(lines, "merge-queue state=AWAITING_CHECKS") || !hasFragment(lines, "mergedAt remains the only") {
		t.Fatalf("missing merge-queue note: %v", lines)
	}
}

func TestRenderVerdictCiFailListsFailingChecksAndTeachesTriage(t *testing.T) {
	lines := ciwatch.RenderVerdictCiFail(
		sampleVerdict(ciwatch.RollupVerdict{Failing: []string{"ci/test"}}),
		[]ciwatch.CheckNode{
			{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("SUCCESS")},
			{Name: "ci/test", Status: "COMPLETED", Conclusion: new("FAILURE")},
		},
		"deadbeef01", nil,
	)
	if lines[0] != "VERDICT CI_FAIL" {
		t.Fatalf("expected VERDICT CI_FAIL, got %q", lines[0])
	}
	for _, fragment := range []string{
		"EVIDENCE ci/test|COMPLETED|FAILURE",
		"failed checks: ci/test",
		"gh run list --commit deadbeef01",
		"per failure MODE",
		"advisory-checks-included",
	} {
		if !hasFragment(lines, fragment) {
			t.Fatalf("missing %q in %v", fragment, lines)
		}
	}
}

func TestRenderVerdictCiFailSeparatesCancelledFromRealFailures(t *testing.T) {
	lines := ciwatch.RenderVerdictCiFail(
		sampleVerdict(ciwatch.RollupVerdict{Failing: []string{"ci-gate"}, Cancelled: []string{"integration-test"}}),
		[]ciwatch.CheckNode{
			{Name: "ci-gate", Status: "COMPLETED", Conclusion: new("FAILURE")},
			{Name: "integration-test", Status: "COMPLETED", Conclusion: new("CANCELLED")},
		},
		"deadbeef01", nil,
	)
	want := "CANCELLED (usually a sibling's fail-fast, not its own bug): integration-test"
	if !hasFragment(lines, want) || !hasFragment(lines, "failed checks: ci-gate") {
		t.Fatalf("missing cancelled separation in %v", lines)
	}
}

func TestRenderVerdictMergedKeysOnMergedAt(t *testing.T) {
	lines := ciwatch.RenderVerdictMerged("2026-12-02T00:00:00Z")
	if lines[0] != "VERDICT MERGED" {
		t.Fatalf("expected VERDICT MERGED, got %q", lines[0])
	}
	if !hasFragment(lines, "mergedAt=2026-12-02T00:00:00Z") || !hasFragment(lines, "mergeQueueEntry is NOT") {
		t.Fatalf("missing mergedAt teaching in %v", lines)
	}
	if !hasFragment(lines, "fetch and adjudicate any review findings left behind via devtools pr-findings") {
		t.Fatalf("missing review-findings pointer in NEXT: %v", lines)
	}
}

func TestRenderVerdictNoChecksAbsenceOfChecksIsNotSuccess(t *testing.T) {
	lines := ciwatch.RenderVerdictNoChecks(120, "abc1234567")
	if lines[0] != "VERDICT NO_CHECKS" {
		t.Fatalf("expected VERDICT NO_CHECKS, got %q", lines[0])
	}
	if !hasFragment(lines, "after 120s") || !hasFragment(lines, "NOT success") {
		t.Fatalf("missing no-checks teaching in %v", lines)
	}
}

func TestRenderVerdictTimeoutRefusesToGuess(t *testing.T) {
	lines := ciwatch.RenderVerdictTimeout(sampleVerdict(ciwatch.RollupVerdict{Active: []string{"ci/test"}, Terminal: false}), 1800)
	if lines[0] != "VERDICT TIMEOUT" {
		t.Fatalf("expected VERDICT TIMEOUT, got %q", lines[0])
	}
	if !hasFragment(lines, "still active (ci/test)") || !hasFragment(lines, "resume watching") {
		t.Fatalf("missing timeout teaching in %v", lines)
	}
}

func TestRenderVerdictNotTerminalWarnsAgainstOldConclusions(t *testing.T) {
	lines := ciwatch.RenderVerdictNotTerminal(sampleVerdict(ciwatch.RollupVerdict{
		Active: []string{"ci/test"}, Terminal: false, Rerunning: []string{"ci/test"},
	}))
	if lines[0] != "VERDICT NOT_TERMINAL" {
		t.Fatalf("expected VERDICT NOT_TERMINAL, got %q", lines[0])
	}
	if !hasFragment(lines, "rerun-in-progress") || !hasFragment(lines, "do not read the old conclusions") {
		t.Fatalf("missing not-terminal teaching in %v", lines)
	}
}

func TestRenderVerdictErrorAuthFailurePointsAtDeviceLogin(t *testing.T) {
	lines := ciwatch.RenderVerdictError("gh: To get started with GitHub CLI...", true)
	if lines[0] != "VERDICT ERROR" {
		t.Fatalf("expected VERDICT ERROR, got %q", lines[0])
	}
	if !hasFragment(lines, "gh-auth-device-login") || !hasFragment(lines, "never read or echo the token") {
		t.Fatalf("missing device-login pointer in %v", lines)
	}
}

func TestRenderVerdictErrorTeachesInlineQueryTest(t *testing.T) {
	lines := ciwatch.RenderVerdictError("GraphQL: Bad request", false)
	if !hasFragment(lines, "test it inline once") {
		t.Fatalf("missing inline-query teaching in %v", lines)
	}
}

func TestRenderVerdictErrorTrimsLongStderrToOneReadableLine(t *testing.T) {
	longStderr := "gh: " + strings.Repeat("x", 400)
	lines := ciwatch.RenderVerdictError(longStderr, false)
	why := ""
	for _, line := range lines {
		if strings.HasPrefix(line, "WHY ") {
			why = line
			break
		}
	}
	if why == "" || len(why) >= 350 {
		t.Fatalf("expected trimmed WHY line under 350 chars, got %q", why)
	}
	if !strings.Contains(why, "…") || strings.Contains(why, strings.Repeat("x", 301)) {
		t.Fatalf("expected ellipsis and no 301-char run in %q", why)
	}
}

func hasLine(lines []string, prefix string) bool {
	for _, line := range lines {
		if strings.HasPrefix(line, prefix) {
			return true
		}
	}
	return false
}

func hasFragment(lines []string, fragment string) bool {
	for _, line := range lines {
		if strings.Contains(line, fragment) {
			return true
		}
	}
	return false
}
