package ciwatch

import (
	"fmt"
	"strings"
)

// RenderHeader phát dòng CI-WATCH đầu phiên: mode, target, head rút gọn, repo và budget.
func RenderHeader(mode string, target int, runMode bool, head, repo string, intervalSeconds, timeoutSeconds int) []string {
	targetLabel := fmt.Sprintf("pr=%d", target)
	if runMode {
		targetLabel = fmt.Sprintf("run=%d", target)
	}
	return []string{
		fmt.Sprintf(
			"CI-WATCH mode=%s %s head=%s repo=%s interval=%ds timeout=%ds",
			mode, targetLabel, short(head), repo, intervalSeconds, timeoutSeconds,
		),
	}
}

func renderPreconditionPhase(head string) string {
	return fmt.Sprintf(
		"PHASE PRECONDITION head=%s why=%q",
		short(head),
		"0 check-runs registered yet — fresh heads can show 0 checks for a minute or more; an empty result is NOT 'all green'",
	)
}

func renderPollingPhase(verdict RollupVerdict, head string) string {
	return fmt.Sprintf(
		"PHASE POLLING head=%s total=%d why=%q",
		short(head), verdict.Total,
		"checks registered; waiting for every check to reach a final state",
	)
}

func renderHeadChanged(oldHead, newHead string) string {
	return fmt.Sprintf(
		"HEAD_CHANGED old=%s new=%s why=%q",
		short(oldHead), short(newHead),
		"a new push was detected — conclusions from the old head are discarded and the checks-registered precondition restarts",
	)
}

// RenderState phát dòng STATE đếm số check theo từng nhóm: active, failing,
// rerunning, ambiguous.
func RenderState(verdict RollupVerdict) string {
	return fmt.Sprintf(
		"STATE total=%d active=%d failing=%d rerunning=%d ambiguous=%d",
		verdict.Total, len(verdict.Active), len(verdict.Failing), len(verdict.Rerunning), len(verdict.Ambiguous),
	)
}

// RenderRerunningNote phát NOTE cảnh báo conclusion cũ còn gắn trên check
// đang chạy lại (stale) — đây là hình dạng của một rerun.
func RenderRerunningNote(names []string) string {
	return fmt.Sprintf(
		"NOTE rerun-in-progress checks=%s why=%q",
		strings.Join(names, ","),
		"these checks are RUNNING while still carrying an old conclusion — the old conclusion is STALE (this is what a rerun looks like); the gh pr checks table shows the same stale FAIL",
	)
}

func renderTruncatedNote() string {
	return `NOTE rollup-truncated why="statusCheckRollup reached the first:100 cap — the counts and verdicts here may be missing checks beyond the first page"`
}

// RenderEvidence phát evidence name|status|conclusion cho từng check, bảo toàn thứ tự input.
func RenderEvidence(checks []CheckNode) []string {
	lines := make([]string, 0, len(checks))
	for _, check := range checks {
		conclusion := "null"
		if check.Conclusion != nil {
			conclusion = *check.Conclusion
		}
		lines = append(lines, fmt.Sprintf("EVIDENCE %s|%s|%s", check.Name, check.Status, conclusion))
	}
	return lines
}

// RenderVerdictBlock ghép khối verdict: dòng VERDICT, evidence, WHY, notes rồi NEXT.
func RenderVerdictBlock(verdict, why string, evidence []CheckNode, notes []string, next string) []string {
	lines := []string{"VERDICT " + verdict}
	lines = append(lines, RenderEvidence(evidence)...)
	lines = append(lines, "WHY "+why)
	lines = append(lines, notes...)
	if next != "" {
		lines = append(lines, "NEXT "+next)
	}
	return lines
}

func authoritativeSourceNote() string {
	return `NOTE authoritative-source=statusCheckRollup(GraphQL) why="this verdict comes from per-check status+conclusion via GraphQL; the gh pr checks table can show a stale FAIL after gh run rerun --failed — do not re-derive the verdict from that table"`
}

func mergeQueueNote(state string) string {
	return fmt.Sprintf(
		"NOTE merge-queue state=%s why=%q",
		state,
		"the PR is in the merge queue — this rollup gates the PR head only; the queue builds a temporary commit and may still fail or evict the PR, so mergedAt remains the only terminal success signal",
	)
}

func advisoryChecksNote() string {
	return `NOTE advisory-checks-included why="counts include advisory (non-required) checks; branch mergeability is decided by required checks and branch protection, which are separate gates"`
}

// RenderVerdictCiSuccess phát khối CI_SUCCESS; passed == 0 thì cảnh báo "nothing was verified".
func RenderVerdictCiSuccess(verdict RollupVerdict, checks []CheckNode, mergeQueueState *string) []string {
	nothingVerified := verdict.Passed == 0
	why := fmt.Sprintf(
		"all %d checks reached a final state and none is queued/in_progress/pending; no failing conclusions — this is a terminal pass",
		verdict.Total,
	)
	next := "review findings never fail CI — fetch and adjudicate them via devtools pr-findings before merging (merge queue will still apply its own gate)"
	if nothingVerified {
		why = fmt.Sprintf(
			"all %d checks reached a final state with nothing failing — but 0 checks actually ran (SKIPPED/NEUTRAL, e.g. path-filtered CI): nothing was verified, so treat this as \"no signal\", not \"green\"",
			verdict.Total,
		)
		next = "do not claim the PR is verified; check which paths the workflows filter on before proceeding"
	}
	notes := []string{authoritativeSourceNote()}
	if nothingVerified {
		notes = append(notes, advisoryChecksNote())
	}
	if mergeQueueState != nil {
		notes = append(notes, mergeQueueNote(*mergeQueueState))
	}
	return RenderVerdictBlock("CI_SUCCESS", why, checks, notes, next)
}

// RenderVerdictCiFail phát khối CI_FAIL, tách CANCELLED khỏi thất bại thật và chỉ chỗ lấy runs.
func RenderVerdictCiFail(verdict RollupVerdict, checks []CheckNode, head string, mergeQueueState *string) []string {
	failureParts := []string{"failed checks: " + strings.Join(verdict.Failing, ", ")}
	if len(verdict.Cancelled) > 0 {
		failureParts = append(failureParts,
			"CANCELLED (usually a sibling's fail-fast, not its own bug): "+strings.Join(verdict.Cancelled, ", "))
	}
	notes := []string{authoritativeSourceNote(), advisoryChecksNote()}
	if mergeQueueState != nil {
		notes = append(notes, mergeQueueNote(*mergeQueueState))
	}
	next := "classify the failure by log signature BEFORE rerunning (read the cause chain, not the top-level assertion; one rerun is allowed per failure MODE, not per run) — locate runs with: gh run list --commit " + head
	return RenderVerdictBlock(
		"CI_FAIL",
		"terminal because every check has a final state and none is queued/in_progress/pending; "+strings.Join(failureParts, "; "),
		checks,
		notes,
		next,
	)
}

// RenderVerdictRunCompleted phát CI_SUCCESS cấp run (không ngụ ý merge gate).
func RenderVerdictRunCompleted(verdict RollupVerdict, checks []CheckNode, head string) []string {
	nothingVerified := verdict.Passed == 0
	why := fmt.Sprintf(
		"workflow run on %s finished: all %d jobs reached a final state, none failing — terminal pass at the run level (no merge gate is implied: push runs have no PR)",
		short(head), verdict.Total,
	)
	next := "safe to proceed; the run is tied to a head SHA, not a PR — force-push makes a newer run the one to watch"
	if nothingVerified {
		why = fmt.Sprintf(
			"run on %s finished with all %d jobs skipped/neutral (path-filtered): nothing was verified, so treat this as \"no signal\", not \"green\"",
			short(head), verdict.Total,
		)
		next = "do not claim the commit is verified; check which paths the workflows filter on"
	}
	return RenderVerdictBlock("CI_SUCCESS", why, checks, []string{authoritativeSourceNote()}, next)
}

// RenderVerdictRunFailed phát CI_FAIL cấp run kèm con trỏ gh run view --log-failed.
func RenderVerdictRunFailed(verdict RollupVerdict, checks []CheckNode, head string, runID int) []string {
	failureParts := []string{"failed jobs: " + strings.Join(verdict.Failing, ", ")}
	if len(verdict.Cancelled) > 0 {
		failureParts = append(failureParts,
			"CANCELLED (usually a sibling's fail-fast, not its own bug): "+strings.Join(verdict.Cancelled, ", "))
	}
	next := fmt.Sprintf(
		"classify the failure by log signature BEFORE rerunning (read the cause chain, not the top-level assertion; one rerun is allowed per failure MODE, not per run) — logs: gh run view %d --log-failed; runs for this commit: gh run list --commit %s",
		runID, head,
	)
	return RenderVerdictBlock(
		"CI_FAIL",
		"terminal because every job has a final state and none is queued/in_progress/pending; "+strings.Join(failureParts, "; "),
		checks,
		[]string{authoritativeSourceNote()},
		next,
	)
}

// RenderVerdictMerged phát khối MERGED với mergedAt là tín hiệu merge duy nhất.
func RenderVerdictMerged(mergedAt string) []string {
	return RenderVerdictBlock(
		"MERGED",
		fmt.Sprintf(
			"mergedAt=%s is non-null — the authoritative merge signal; a disappearing mergeQueueEntry is NOT one (it clears on both an in-flight merge and an eviction)",
			mergedAt,
		),
		nil,
		[]string{authoritativeSourceNote()},
		"the PR is merged; fetch and adjudicate any review findings left behind via devtools pr-findings (merge-queue follow-ups)",
	)
}

// RenderVerdictClosed phát khối CLOSED cho PR đóng chưa merge.
func RenderVerdictClosed() []string {
	return RenderVerdictBlock(
		"CLOSED",
		"the pull request state is CLOSED without a mergedAt timestamp — CI results no longer matter for this head",
		nil,
		nil,
		"no further watching makes sense; reopen or a new PR is required",
	)
}

// RenderVerdictNoChecks phát khối NO_CHECKS: thiếu check không phải xanh.
func RenderVerdictNoChecks(elapsedSeconds int, head string) []string {
	return RenderVerdictBlock(
		"NO_CHECKS",
		fmt.Sprintf(
			"0 check-runs registered on head %s after %ds — this branch may have no triggered workflows or no required checks; absence of checks is NOT success",
			short(head), elapsedSeconds,
		),
		nil,
		nil,
		fmt.Sprintf(
			"verify the head SHA actually pushed (git rev-parse HEAD vs %s) and that workflows are not path-filtered; do not treat this PR as green",
			short(head),
		),
	)
}

// RenderVerdictTimeout phát khối TIMEOUT, từ chối suy diễn từ dữ liệu dang dở.
func RenderVerdictTimeout(verdict RollupVerdict, timeoutSeconds int) []string {
	notes := []string(nil)
	if len(verdict.Rerunning) > 0 {
		notes = []string{RenderRerunningNote(verdict.Rerunning)}
	}
	return RenderVerdictBlock(
		"TIMEOUT",
		fmt.Sprintf(
			"not terminal after %ds — %d check(s) still active (%s), no verdict can be made",
			timeoutSeconds, len(verdict.Active), strings.Join(verdict.Active, ", "),
		),
		nil,
		notes,
		"rerun this command to resume watching — a CI_FAIL never has to be guessed from partial data",
	)
}

// RenderVerdictNotTerminal phát khối NOT_TERMINAL cho một snapshot giữa chừng.
func RenderVerdictNotTerminal(verdict RollupVerdict) []string {
	notes := []string(nil)
	if len(verdict.Rerunning) > 0 {
		notes = []string{RenderRerunningNote(verdict.Rerunning)}
	}
	return RenderVerdictBlock(
		"NOT_TERMINAL",
		fmt.Sprintf(
			"single snapshot: %d check(s) still active (%s) — a verdict requires every check to have a final state",
			len(verdict.Active), strings.Join(verdict.Active, ", "),
		),
		nil,
		notes,
		"poll again (run without --once) or come back later; do not read the old conclusions of active checks as verdicts",
	)
}

// RenderVerdictError phát khối ERROR; authFailure thì trỏ sang flow device-login.
func RenderVerdictError(stderr string, authFailure bool) []string {
	if authFailure {
		return RenderVerdictBlock(
			"ERROR",
			"gh CLI is not authenticated — GitHub API calls cannot be made",
			nil,
			nil,
			"run the gh-auth-device-login skill (device-flow login: it prints the code and URL to relay to the user); never read or echo the token",
		)
	}
	return RenderVerdictBlock(
		"ERROR",
		"gh API call failed: "+trimStderr(stderr),
		nil,
		nil,
		"inspect with: gh auth status; if the GraphQL query itself changed, test it inline once (gh api graphql -f query=...) before embedding — a malformed query returns null and fabricates verdicts",
	)
}

func short(sha string) string {
	if len(sha) > 8 {
		return sha[:8]
	}
	return sha
}

func trimStderr(stderr string) string {
	trimmed := strings.TrimSpace(stderr)
	firstLine := trimmed
	if before, _, ok := strings.Cut(trimmed, "\n"); ok {
		firstLine = before
	}
	runes := []rune(firstLine)
	if len(runes) > 300 {
		return string(runes[:300]) + "…"
	}
	return firstLine
}
