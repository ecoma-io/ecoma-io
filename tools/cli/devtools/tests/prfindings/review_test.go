package prfindings_test

import (
	"testing"

	"ecoma.io/tools/cli/devtools/internal/prfindings"
)

func openThread(id string) prfindings.ReviewThread {
	return prfindings.ReviewThread{
		ID:       id,
		Path:     "a.ts",
		Resolved: false,
		Comments: []prfindings.ThreadComment{{ID: id + "-c0", Author: "github-advanced-security", IsBot: true, Body: "finding"}},
	}
}

func resolvedThread() prfindings.ReviewThread {
	thread := openThread("r")
	thread.Resolved = true
	return thread
}

func TestClassifyFindingsNoThreadsAndNoReviewsIsNoReviews(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{})
	if verdict.Verdict != prfindings.VerdictNoReviews || verdict.ExitCode() != 3 {
		t.Fatalf("expected NO_REVIEWS exit 3, got %+v", verdict)
	}
}

func TestClassifyFindingsOpenThreadIsFindingsOpen(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{resolvedThread(), openThread("o")},
	})
	if verdict.Verdict != prfindings.VerdictFindingsOpen || verdict.ExitCode() != 1 {
		t.Fatalf("expected FINDINGS_OPEN exit 1, got %+v", verdict)
	}
	if verdict.TotalThreads != 2 || verdict.ResolvedCount != 1 || len(verdict.OpenThreads) != 1 || verdict.OpenThreads[0].ID != "o" {
		t.Fatalf("unexpected counts: %+v", verdict)
	}
}

func TestClassifyFindingsAllResolvedIsFindingsClear(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Threads: []prfindings.ReviewThread{resolvedThread()},
	})
	if verdict.Verdict != prfindings.VerdictFindingsClear || verdict.ExitCode() != 0 {
		t.Fatalf("expected FINDINGS_CLEAR exit 0, got %+v", verdict)
	}
}

func TestClassifyFindingsChangesRequestedDemandsOpenEvenWithoutThreads(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{Decision: "CHANGES_REQUESTED"})
	if verdict.Verdict != prfindings.VerdictFindingsOpen || verdict.ExitCode() != 1 {
		t.Fatalf("expected FINDINGS_OPEN exit 1, got %+v", verdict)
	}
	verdict = prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Decision: "CHANGES_REQUESTED",
		Threads:  []prfindings.ReviewThread{resolvedThread()},
	})
	if verdict.Verdict != prfindings.VerdictFindingsOpen {
		t.Fatalf("expected resolved threads not to override CHANGES_REQUESTED, got %+v", verdict)
	}
}

func TestClassifyFindingsNonBlockingDecisionsDoNotOpen(t *testing.T) {
	for _, decision := range []string{"", "APPROVED", "REVIEW_REQUIRED", "COMMENTED"} {
		verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
			Decision: decision,
			Threads:  []prfindings.ReviewThread{resolvedThread()},
		})
		if verdict.Verdict != prfindings.VerdictFindingsClear {
			t.Fatalf("decision %q: expected FINDINGS_CLEAR, got %+v", decision, verdict)
		}
	}
}

func TestClassifyFindingsCollectsOnlyReviewsWithBody(t *testing.T) {
	verdict := prfindings.ClassifyFindings(prfindings.ReviewSnapshot{
		Reviews: []prfindings.ReviewSummary{
			{Author: "johnitvn", State: "CHANGES_REQUESTED", Body: "summary finding"},
			{Author: "github-advanced-security", State: "COMMENTED", Body: ""},
		},
	})
	if verdict.Verdict != prfindings.VerdictFindingsClear {
		t.Fatalf("expected FINDINGS_CLEAR (no threads, no blocking decision), got %+v", verdict)
	}
	if len(verdict.ReviewsWithBody) != 1 || verdict.ReviewsWithBody[0].Author != "johnitvn" {
		t.Fatalf("expected only the review with a body, got %+v", verdict.ReviewsWithBody)
	}
}
