package ciwatch_test

import (
	"errors"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ciwatch"
)

type fakeWatch struct {
	deps    ciwatch.WatchDeps
	lines   []string
	fetches int
}

func newFakeWatch(snapshots []ciwatch.PrSnapshot) *fakeWatch {
	fake := &fakeWatch{}
	index := 0
	clock := int64(0)
	fake.deps = ciwatch.WatchDeps{
		FetchSnapshot: func(int, string) (ciwatch.PrSnapshot, error) {
			if len(snapshots) == 0 {
				return ciwatch.PrSnapshot{}, errors.New("fakeWatch needs at least one snapshot")
			}
			current := min(index, len(snapshots)-1)
			index++
			fake.fetches++
			return snapshots[current], nil
		},
		Sleep: func(ms int64) {
			clock += ms
		},
		Now: func() int64 {
			return clock
		},
		Print: func(lines ...string) {
			fake.lines = append(fake.lines, lines...)
		},
		RepoSlug: func() (string, error) {
			return "ecoma-io/ecoma", nil
		},
	}
	return fake
}

func (fake *fakeWatch) text() string {
	return strings.Join(fake.lines, "\n")
}

func watchSnap(headSha string, checks []ciwatch.CheckNode, over ciwatch.PrSnapshot) ciwatch.PrSnapshot {
	snapshot := ciwatch.PrSnapshot{
		HeadSha:   headSha,
		State:     "OPEN",
		Checks:    checks,
		Truncated: false,
	}
	if over.State != "" {
		snapshot.State = over.State
	}
	snapshot.MergedAt = over.MergedAt
	snapshot.MergeQueueState = over.MergeQueueState
	snapshot.Truncated = over.Truncated
	return snapshot
}

func watchArgs(over ciwatch.WatchArgs) ciwatch.WatchArgs {
	watch := ciwatch.WatchArgs{
		PR:                   42,
		IntervalSeconds:      20,
		TimeoutSeconds:       1800,
		NoChecksGraceSeconds: 120,
	}
	watch.RunMode = over.RunMode
	if over.PR != 0 {
		watch.PR = over.PR
	}
	watch.Repo = over.Repo
	if over.IntervalSeconds != 0 {
		watch.IntervalSeconds = over.IntervalSeconds
	}
	if over.TimeoutSeconds != 0 {
		watch.TimeoutSeconds = over.TimeoutSeconds
	}
	if over.NoChecksGraceSeconds != 0 {
		watch.NoChecksGraceSeconds = over.NoChecksGraceSeconds
	}
	watch.Once = over.Once
	return watch
}

func TestRunWatchWaitsForRegistrationThenPollsToCiSuccess(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{}),
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("SUCCESS")},
			{Name: "ci/test", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("SUCCESS")},
			{Name: "ci/test", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	for _, fragment := range []string{
		"PHASE PRECONDITION", "PHASE POLLING", "VERDICT CI_SUCCESS",
		"EVIDENCE ci/lint|COMPLETED|SUCCESS", "authoritative-source=statusCheckRollup",
	} {
		if !strings.Contains(fake.text(), fragment) {
			t.Fatalf("missing %q in %s", fragment, fake.text())
		}
	}
}

func TestRunWatchReportsCiFailOnlyAfterEverythingIsTerminal(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("bbbbbbbb3", []ciwatch.CheckNode{
			{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("FAILURE")},
			{Name: "ci/test", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 1 || result.Verdict != "CI_FAIL" {
		t.Fatalf("expected CI_FAIL exit 1, got %+v", result)
	}
	for _, fragment := range []string{"VERDICT CI_FAIL", "failed checks: ci/lint", "per failure MODE"} {
		if !strings.Contains(fake.text(), fragment) {
			t.Fatalf("missing %q", fragment)
		}
	}
}

func TestRunWatchNeverReportsCiFailWhileRerunKeepsOldConclusion(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("cccccccc4", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "IN_PROGRESS", Conclusion: new("FAILURE")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{TimeoutSeconds: 60}), fake.deps)
	if result.ExitCode != 2 || result.Verdict != "TIMEOUT" {
		t.Fatalf("expected TIMEOUT exit 2, got %+v", result)
	}
	text := fake.text()
	if strings.Contains(text, "VERDICT CI_FAIL") {
		t.Fatalf("stale conclusion must not produce CI_FAIL: %s", text)
	}
	if !strings.Contains(text, "rerun-in-progress checks=ci/test") || !strings.Contains(text, "VERDICT TIMEOUT") {
		t.Fatalf("missing rerun note or timeout verdict: %s", text)
	}
}

func TestRunWatchReportsMergedImmediatelyEvenWhenChecksStillRunning(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("dddddddd5", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{MergedAt: new("2026-12-02T10:00:00Z")}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "MERGED" {
		t.Fatalf("expected MERGED exit 0, got %+v", result)
	}
	if !strings.Contains(fake.text(), "mergedAt=2026-12-02T10:00:00Z") {
		t.Fatalf("missing mergedAt line: %s", fake.text())
	}
}

func TestRunWatchCarriesMergeQueueNoteThroughTerminalVerdict(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("dddddddd5", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{MergeQueueState: new("QUEUED")}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	for _, fragment := range []string{"merge-queue state=QUEUED", "mergedAt remains the only"} {
		if !strings.Contains(fake.text(), fragment) {
			t.Fatalf("missing %q", fragment)
		}
	}
}

func TestRunWatchDiscardsOldHeadConclusionsAndRestartsPrecondition(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("eeeeeeee6", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
		watchSnap("ffffffff7", nil, ciwatch.PrSnapshot{}),
		watchSnap("ffffffff7", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	for _, fragment := range []string{"HEAD_CHANGED old=eeeeeeee new=ffffffff", "PHASE PRECONDITION", "VERDICT CI_SUCCESS"} {
		if !strings.Contains(fake.text(), fragment) {
			t.Fatalf("missing %q", fragment)
		}
	}
}

func TestRunWatchRestartsGraceClockFromNewPushNotSessionStart(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("eeeeeeee6", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
		watchSnap("ffffffff7", nil, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{IntervalSeconds: 20, NoChecksGraceSeconds: 120}), fake.deps)
	if result.ExitCode != 3 || result.Verdict != "NO_CHECKS" {
		t.Fatalf("expected NO_CHECKS exit 3, got %+v", result)
	}
	if !strings.Contains(fake.text(), "HEAD_CHANGED old=eeeeeeee new=ffffffff") || !strings.Contains(fake.text(), "after 120s") {
		t.Fatalf("missing head-change or grace line: %s", fake.text())
	}
	if fake.fetches != 8 {
		t.Fatalf("grace clock must restart at the new head: expected 8 fetches, got %d", fake.fetches)
	}
}

func TestRunWatchDeclaresNoChecksAfterGraceWindow(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{})})
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{IntervalSeconds: 20, NoChecksGraceSeconds: 120}), fake.deps)
	if result.ExitCode != 3 || result.Verdict != "NO_CHECKS" {
		t.Fatalf("expected NO_CHECKS exit 3, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT NO_CHECKS") || !strings.Contains(fake.text(), "NOT success") {
		t.Fatalf("missing no-checks teaching: %s", fake.text())
	}
}

func TestRunWatchTurnsUnauthenticatedGhIntoErrorWithDeviceLoginPointer(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{})})
	fake.deps.FetchSnapshot = func(int, string) (ciwatch.PrSnapshot, error) {
		return ciwatch.PrSnapshot{}, &ciwatch.SnapshotError{
			Message:     "gh: To get started with GitHub CLI, please run: gh auth login",
			AuthFailure: true,
		}
	}
	result := ciwatch.RunWatch(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 4 || result.Verdict != "ERROR" {
		t.Fatalf("expected ERROR exit 4, got %+v", result)
	}
	if !strings.Contains(fake.text(), "gh-auth-device-login") {
		t.Fatalf("missing device-login pointer: %s", fake.text())
	}
}

func TestRunOnceReturnsNotTerminalForMidFlightSnapshot(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunOnce(watchArgs(ciwatch.WatchArgs{Once: true}), fake.deps)
	if result.ExitCode != 2 || result.Verdict != "NOT_TERMINAL" {
		t.Fatalf("expected NOT_TERMINAL exit 2, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT NOT_TERMINAL") {
		t.Fatalf("missing NOT_TERMINAL verdict: %s", fake.text())
	}
}

func TestRunOnceReturnsCiSuccessForTerminalSnapshot(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunOnce(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT CI_SUCCESS") {
		t.Fatalf("missing CI_SUCCESS verdict: %s", fake.text())
	}
}

func TestRunOnceReturnsNoChecksForEmptySnapshot(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{})})
	result := ciwatch.RunOnce(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 3 || result.Verdict != "NO_CHECKS" {
		t.Fatalf("expected NO_CHECKS exit 3, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT NO_CHECKS") {
		t.Fatalf("missing NO_CHECKS verdict: %s", fake.text())
	}
}

func TestRunOncePutsClosedInNotApplicableExitGroup(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "ci/test", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{State: "CLOSED"}),
	})
	result := ciwatch.RunOnce(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 3 || result.Verdict != "CLOSED" {
		t.Fatalf("expected CLOSED exit 3, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT CLOSED") {
		t.Fatalf("missing CLOSED verdict: %s", fake.text())
	}
}

func TestRunOnceReportsAuthFailureAsErrorExit4(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{})})
	fake.deps.FetchSnapshot = func(int, string) (ciwatch.PrSnapshot, error) {
		return ciwatch.PrSnapshot{}, &ciwatch.SnapshotError{
			Message:     "gh: To get started with GitHub CLI, please run: gh auth login",
			AuthFailure: true,
		}
	}
	result := ciwatch.RunOnce(watchArgs(ciwatch.WatchArgs{Once: true}), fake.deps)
	if result.ExitCode != 4 || result.Verdict != "ERROR" {
		t.Fatalf("expected ERROR exit 4, got %+v", result)
	}
	if !strings.Contains(fake.text(), "gh-auth-device-login") {
		t.Fatalf("missing device-login pointer: %s", fake.text())
	}
}

func TestRunOnceFallsBackToRepoUnknownWhenRepoSlugFails(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	fake.deps.RepoSlug = func() (string, error) {
		return "", errors.New("gh repo view failed")
	}
	result := ciwatch.RunOnce(watchArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	if !strings.Contains(fake.text(), "repo=unknown") {
		t.Fatalf("missing repo=unknown fallback: %s", fake.text())
	}
}

func runArgs(over ciwatch.WatchArgs) ciwatch.WatchArgs {
	over.RunMode = true
	over.PR = 46988766675
	return watchArgs(over)
}

func TestRunModeWaitsForJobsThenPollsToRunLevelCiSuccess(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{}),
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "analysis", Status: "COMPLETED", Conclusion: new("SUCCESS")},
			{Name: "conformance", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "analysis", Status: "COMPLETED", Conclusion: new("SUCCESS")},
			{Name: "conformance", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(runArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	text := fake.text()
	if !strings.Contains(text, "run=46988766675") || strings.Contains(text, "pr=") {
		t.Fatalf("header must key on run= in run-mode: %s", text)
	}
	for _, fragment := range []string{
		"PHASE PRECONDITION", "VERDICT CI_SUCCESS", "run on aaaaaaaa",
		"not a PR — force-push makes a newer run",
	} {
		if !strings.Contains(text, fragment) {
			t.Fatalf("missing %q", fragment)
		}
	}
}

func TestRunModeReportsCiFailWithFailingJobsAndRunLogPointer(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("bbbbbbbb3", []ciwatch.CheckNode{
			{Name: "analysis", Status: "COMPLETED", Conclusion: new("SUCCESS")},
			{Name: "conformance", Status: "COMPLETED", Conclusion: new("FAILURE")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(runArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 1 || result.Verdict != "CI_FAIL" {
		t.Fatalf("expected CI_FAIL exit 1, got %+v", result)
	}
	for _, fragment := range []string{"VERDICT CI_FAIL", "failed jobs: conformance", "gh run view 46988766675 --log-failed"} {
		if !strings.Contains(fake.text(), fragment) {
			t.Fatalf("missing %q", fragment)
		}
	}
}

func TestRunModeNeverConsultsMergedAtOrClosed(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "conformance", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{MergedAt: new("2026-12-02T10:00:00Z"), State: "CLOSED"}),
	})
	result := ciwatch.RunWatch(runArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected run-level CI_SUCCESS exit 0, got %+v", result)
	}
	if strings.Contains(fake.text(), "VERDICT MERGED") {
		t.Fatalf("run-mode must ignore mergedAt: %s", fake.text())
	}
}

func TestRunModeStaysNoChecksAfterGraceWindow(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{watchSnap("aaaaaaaa2", nil, ciwatch.PrSnapshot{})})
	result := ciwatch.RunWatch(runArgs(ciwatch.WatchArgs{IntervalSeconds: 20, NoChecksGraceSeconds: 120}), fake.deps)
	if result.ExitCode != 3 || result.Verdict != "NO_CHECKS" {
		t.Fatalf("expected NO_CHECKS exit 3, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT NO_CHECKS") {
		t.Fatalf("missing NO_CHECKS verdict: %s", fake.text())
	}
}

func TestRunModeRestartsPreconditionWhenRunIsSupersededOnNewHead(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("eeeeeeee6", []ciwatch.CheckNode{
			{Name: "conformance", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
		watchSnap("ffffffff7", nil, ciwatch.PrSnapshot{}),
		watchSnap("ffffffff7", []ciwatch.CheckNode{
			{Name: "conformance", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunWatch(runArgs(ciwatch.WatchArgs{}), fake.deps)
	if result.ExitCode != 0 || result.Verdict != "CI_SUCCESS" {
		t.Fatalf("expected CI_SUCCESS exit 0, got %+v", result)
	}
	if !strings.Contains(fake.text(), "HEAD_CHANGED old=eeeeeeee new=ffffffff") {
		t.Fatalf("missing HEAD_CHANGED: %s", fake.text())
	}
}

func TestRunModeOnceReturnsNotTerminal(t *testing.T) {
	fake := newFakeWatch([]ciwatch.PrSnapshot{
		watchSnap("aaaaaaaa2", []ciwatch.CheckNode{
			{Name: "conformance", Status: "IN_PROGRESS"},
		}, ciwatch.PrSnapshot{}),
	})
	result := ciwatch.RunOnce(runArgs(ciwatch.WatchArgs{Once: true}), fake.deps)
	if result.ExitCode != 2 || result.Verdict != "NOT_TERMINAL" {
		t.Fatalf("expected NOT_TERMINAL exit 2, got %+v", result)
	}
	if !strings.Contains(fake.text(), "VERDICT NOT_TERMINAL") {
		t.Fatalf("missing NOT_TERMINAL verdict: %s", fake.text())
	}
}
