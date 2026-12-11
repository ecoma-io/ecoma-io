package prfindings_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/prfindings"
)

func hasFragment(lines []string, fragment string) bool {
	for _, line := range lines {
		if strings.Contains(line, fragment) {
			return true
		}
	}
	return false
}

func findingsVerdict() prfindings.FindingsVerdict {
	return prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Decision: "CHANGES_REQUESTED",
		Threads:  []prfindings.ReviewThread{openThread("o")},
		Reviews: []prfindings.ReviewSummary{
			{Author: "johnitvn", State: "CHANGES_REQUESTED", Body: "summary finding"},
			{Author: "github-advanced-security", State: "COMMENTED", Body: ""},
		},
	})
}

func TestRenderHeaderCarriesTargetRepoCountsAndDecision(t *testing.T) {
	lines := prfindings.RenderHeader(findingsVerdict(), 35, "ecoma-io/ecoma-io")
	if len(lines) != 1 || lines[0] != "PR-FINDINGS pr=35 repo=ecoma-io/ecoma-io threads=1 open=1 resolved=0 decision=CHANGES_REQUESTED" {
		t.Fatalf("unexpected header: %v", lines)
	}
	empty := prfindings.RenderHeader(prfindings.FindingsVerdict{Verdict: prfindings.VerdictNoReviews}, 1, "o/r")
	if !strings.Contains(empty[0], "decision=none") {
		t.Fatalf("expected decision=none for empty decision, got %v", empty)
	}
}

func TestRenderThreadsEmitsOneLinePerThreadWithOutdatedLines(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{
			resolvedThread(),
			openThread("o"),
		},
	})
	lines := prfindings.RenderThreads(verdict)
	if len(lines) != 2 {
		t.Fatalf("expected one line per thread, got %v", lines)
	}
	if !strings.HasPrefix(lines[0], "THREAD thread=r state=resolved outdated=false path=a.ts") || !hasFragment(lines, "author=github-advanced-security kind=bot") {
		t.Fatalf("unexpected resolved thread line: %v", lines)
	}
	if !strings.Contains(lines[1], "state=open") {
		t.Fatalf("unexpected open thread line: %v", lines)
	}
}

func TestRenderThreadsShowsOriginalLineWhenOutdated(t *testing.T) {
	thread := prfindings.ReviewThread{
		ID:       "old",
		Path:     "know/x.yaml",
		Outdated: true,
		Comments: []prfindings.ThreadComment{{ID: "old-c0", Author: "github-advanced-security", IsBot: true}},
	}
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{Threads: []prfindings.ReviewThread{thread}})
	lines := prfindings.RenderThreads(verdict)
	if !strings.Contains(lines[0], "line=null original_line=null") || !strings.Contains(lines[0], "outdated=true") {
		t.Fatalf("expected null line with outdated flag, got %v", lines)
	}
	thread.Comments[0].OriginalLine = new(12)
	verdict = prfindings.ClassifyFindings(prfindings.ReviewSnapshot{Threads: []prfindings.ReviewThread{thread}})
	lines = prfindings.RenderThreads(verdict)
	if !strings.Contains(lines[0], "line=null original_line=12") {
		t.Fatalf("expected original_line fallback, got %v", lines)
	}
}

func TestRenderConversationQuotesOnlyOpenThreads(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{resolvedThread(), openThread("o")},
	})
	lines := prfindings.RenderConversation(verdict)
	joined := strings.Join(lines, "\n")
	if !strings.Contains(joined, "COMMENT thread=o n=0 author=github-advanced-security kind=bot reply=root") {
		t.Fatalf("missing open-thread comment line: %v", lines)
	}
	if !strings.Contains(joined, "QUOTED thread=o n=0 finding") {
		t.Fatalf("missing quoted body lines: %v", lines)
	}
	if strings.Contains(joined, "thread=r") {
		t.Fatalf("resolved thread leaked into conversation: %v", lines)
	}
}

func TestRenderConversationMarksRepliesAndSkipsBlankBodyLines(t *testing.T) {
	thread := openThread("o")
	thread.Comments = append(thread.Comments, prfindings.ThreadComment{
		ID: "o-c1", Author: "johnitvn", Body: "top\n\nbottom\n", ReplyToID: "o-c0",
	})
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{Threads: []prfindings.ReviewThread{thread}})
	lines := prfindings.RenderConversation(verdict)
	if !hasFragment(lines, "COMMENT thread=o n=1 author=johnitvn kind=human reply=o-c0") {
		t.Fatalf("missing reply marker: %v", lines)
	}
	if hasFragment(lines, "QUOTED thread=o n=1 \n") || strings.Contains(strings.Join(lines, "\n"), "QUOTED thread=o n=1 \n") {
		t.Fatalf("blank body line leaked: %v", lines)
	}
	if !hasFragment(lines, "QUOTED thread=o n=1 top") || !hasFragment(lines, "QUOTED thread=o n=1 bottom") {
		t.Fatalf("missing reply body lines: %v", lines)
	}
}

func TestRenderReviewBodiesEmitsOnlyReviewsWithBody(t *testing.T) {
	lines := prfindings.RenderReviewBodies(findingsVerdict())
	if len(lines) != 2 {
		t.Fatalf("expected REVIEW + one QUOTED line, got %v", lines)
	}
	if lines[0] != "REVIEW author=johnitvn state=CHANGES_REQUESTED kind=human" || lines[1] != "QUOTED review=johnitvn summary finding" {
		t.Fatalf("unexpected review body lines: %v", lines)
	}
}

func TestRenderVerdictFindingsOpenCountsThreadsAndPointsAtRerun(t *testing.T) {
	lines := prfindings.RenderVerdictFindingsOpen(findingsVerdict())
	if lines[0] != "VERDICT FINDINGS_OPEN" {
		t.Fatalf("expected VERDICT FINDINGS_OPEN first, got %v", lines)
	}
	for _, fragment := range []string{
		"WHY 1 unresolved review thread(s)",
		"CHANGES_REQUESTED — a summary review can carry findings without a thread",
		"findings never fail CI",
		"authoritative-source=reviewThreads(GraphQL)",
		"NEXT fix or adjudicate every OPEN thread above",
	} {
		if !hasFragment(lines, fragment) {
			t.Fatalf("missing %q in %v", fragment, lines)
		}
	}
}

func TestRenderVerdictFindingsClearStatesConversationClean(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{resolvedThread()},
	})
	lines := prfindings.RenderVerdictFindingsClear(verdict)
	if lines[0] != "VERDICT FINDINGS_CLEAR" || !hasFragment(lines, "all 1 review thread(s) are resolved") {
		t.Fatalf("unexpected clear block: %v", lines)
	}
	if !hasFragment(lines, "NEXT safe to proceed") {
		t.Fatalf("missing proceed pointer: %v", lines)
	}
}

func TestRenderVerdictNoReviewsAbsenceIsNotClean(t *testing.T) {
	lines := prfindings.RenderVerdictNoReviews(prfindings.ClassifyFindings(prfindings.ReviewSnapshot{}))
	if lines[0] != "VERDICT NO_REVIEWS" || !hasFragment(lines, "absence of review is NOT a clean verdict") {
		t.Fatalf("unexpected no-reviews block: %v", lines)
	}
}

func TestRenderVerdictErrorPointsAtDeviceLoginWhenAuthFailure(t *testing.T) {
	lines := prfindings.RenderVerdictError("gh: authentication required", true)
	if lines[0] != "VERDICT ERROR" || !hasFragment(lines, "gh-auth-device-login") {
		t.Fatalf("unexpected auth error block: %v", lines)
	}
	lines = prfindings.RenderVerdictError("boom\nsecond line", false)
	if !hasFragment(lines, "gh API call failed: boom") || hasFragment(lines, "second line") {
		t.Fatalf("unexpected error block: %v", lines)
	}
}

func TestVerdictBlocksAnnounceCommentTruncation(t *testing.T) {
	thread := openThread("o")
	thread.Truncated = true
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{thread},
	})
	lines := prfindings.RenderVerdictFindingsOpen(verdict)
	if !hasFragment(lines, "comments-truncated") {
		t.Fatalf("missing comment truncation note: %v", lines)
	}
	clean := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{openThread("o")},
	})
	if hasFragment(prfindings.RenderVerdictFindingsOpen(clean), "comments-truncated") {
		t.Fatalf("unexpected comment truncation note: %v", clean)
	}
}
