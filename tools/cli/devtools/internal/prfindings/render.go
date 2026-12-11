package prfindings

import (
	"fmt"
	"strconv"
	"strings"
)

// RenderHeader phát dòng PR-FINDINGS đầu phiên: target, repo, đếm thread theo
// nhóm và reviewDecision hiện tại.
func RenderHeader(verdict FindingsVerdict, pr int, repo string) []string {
	decision := verdict.Decision
	if decision == "" {
		decision = "none"
	}
	return []string{
		fmt.Sprintf(
			"PR-FINDINGS pr=%d repo=%s threads=%d open=%d resolved=%d decision=%s",
			pr, repo, verdict.TotalThreads, len(verdict.OpenThreads), verdict.ResolvedCount, decision,
		),
	}
}

// RenderThreads phát evidence một dòng THREAD per thread (kể cả resolved),
// bảo toàn thứ tự input; line/original_line lấy từ comment gốc.
func RenderThreads(verdict FindingsVerdict) []string {
	lines := make([]string, 0, verdict.TotalThreads)
	for _, thread := range verdict.Threads {
		state := "open"
		if thread.Resolved {
			state = "resolved"
		}
		line, originalLine := "null", "null"
		author, kind := "unknown", "human"
		comments := len(thread.Comments)
		if comments > 0 {
			root := thread.Comments[0]
			if root.Line != nil {
				line = strconv.Itoa(*root.Line)
			}
			if root.OriginalLine != nil {
				originalLine = strconv.Itoa(*root.OriginalLine)
			}
			if root.Author != "" {
				author = root.Author
			}
			kind = authorKind(root.IsBot)
		}
		lines = append(lines, fmt.Sprintf(
			"THREAD thread=%s state=%s outdated=%t path=%s line=%s original_line=%s comments=%d author=%s kind=%s",
			thread.ID, state, thread.Outdated, thread.Path, line, originalLine, comments, author, kind,
		))
	}
	return lines
}

// RenderConversation phát hội thoại đầy đủ (comment + body từng dòng) của
// các thread còn mở — đây là phần agent phải đọc để sửa.
func RenderConversation(verdict FindingsVerdict) []string {
	lines := make([]string, 0, 64)
	for _, thread := range verdict.OpenThreads {
		for i, comment := range thread.Comments {
			author := comment.Author
			if author == "" {
				author = "unknown"
			}
			reply := "root"
			if comment.ReplyToID != "" {
				reply = comment.ReplyToID
			}
			lines = append(lines, fmt.Sprintf(
				"COMMENT thread=%s n=%d author=%s kind=%s reply=%s",
				thread.ID, i, author, authorKind(comment.IsBot), reply,
			))
			for _, bodyLine := range bodyLines(comment.Body) {
				lines = append(lines, fmt.Sprintf("QUOTED thread=%s n=%d %s", thread.ID, i, bodyLine))
			}
		}
	}
	return lines
}

// RenderReviewBodies phát các review có body (summary findings) — review
// COMMENTED body rỗng bị bỏ vì nội dung đã nằm trong threads.
func RenderReviewBodies(verdict FindingsVerdict) []string {
	lines := make([]string, 0, 16)
	for _, review := range verdict.ReviewsWithBody {
		author := review.Author
		if author == "" {
			author = "unknown"
		}
		lines = append(lines, fmt.Sprintf(
			"REVIEW author=%s state=%s kind=%s", author, review.State, authorKind(review.IsBot),
		))
		for _, bodyLine := range bodyLines(review.Body) {
			lines = append(lines, fmt.Sprintf("QUOTED review=%s %s", author, bodyLine))
		}
	}
	return lines
}

func authorKind(isBot bool) string {
	if isBot {
		return "bot"
	}
	return "human"
}

func bodyLines(body string) []string {
	raw := strings.Split(body, "\n")
	lines := make([]string, 0, len(raw))
	for _, line := range raw {
		trimmed := strings.TrimRight(line, " \t\r")
		if trimmed == "" {
			continue
		}
		lines = append(lines, trimmed)
	}
	return lines
}

func findingsNeverFailCiNote() string {
	return `NOTE findings-never-fail-ci why="the ecoma-code-review pipeline uploads SARIF to code scanning and never fails CI; a green ci-watch verdict does not mean review findings were read"`
}

func authoritativeSourceNote() string {
	return `NOTE authoritative-source=reviewThreads(GraphQL) why="thread resolution exists only here; REST /pulls/N/comments has no resolution field and gh pr view --json reviews shows empty COMMENTED bodies with the real content living in inline comments"`
}

func threadsTruncatedNote() string {
	return `NOTE threads-truncated why="reviewThreads reached the first:100 page cap — threads beyond the first page are missing from this verdict"`
}

func reviewsTruncatedNote() string {
	return `NOTE reviews-truncated why="latestReviews reached the first:10 page cap — reviews beyond the first page are missing from this verdict"`
}

// RenderVerdictFindingsOpen phát khối FINDINGS_OPEN: còn việc phải làm.
func RenderVerdictFindingsOpen(verdict FindingsVerdict) []string {
	why := fmt.Sprintf(
		"%d unresolved review thread(s) demand changes or adjudication — findings never fail CI, so ci-watch stays green while these are open",
		len(verdict.OpenThreads),
	)
	if verdict.Decision == "CHANGES_REQUESTED" {
		why += "; reviewDecision is CHANGES_REQUESTED — a summary review can carry findings without a thread"
	}
	next := "fix or adjudicate every OPEN thread above (reply to adjudicate, push to fix), then rerun: go run ./tools/cli/devtools pr-findings <pr>"
	return renderVerdictBlock(verdict, why, next)
}

// RenderVerdictFindingsClear phát khối FINDINGS_CLEAR: mọi thread đã resolve.
func RenderVerdictFindingsClear(verdict FindingsVerdict) []string {
	why := fmt.Sprintf(
		"all %d review thread(s) are resolved and no review requests further changes — the conversation state is clean",
		verdict.TotalThreads,
	)
	next := "safe to proceed; the THREAD lines above record the adjudication state of every finding"
	return renderVerdictBlock(verdict, why, next)
}

// RenderVerdictNoReviews phát khối NO_REVIEWS: thiếu review KHÔNG phải sạch.
func RenderVerdictNoReviews(verdict FindingsVerdict) []string {
	return renderVerdictBlock(
		verdict,
		"no reviews and no inline threads exist on this PR yet — absence of review is NOT a clean verdict",
		"request a review or proceed knowingly; bot findings (github-advanced-security relaying ecoma-code-review) may still arrive — rerun devtools pr-findings after the scan workflow completes",
	)
}

// RenderVerdictError phát khối ERROR; authFailure thì trỏ sang flow device-login.
func RenderVerdictError(stderr string, authFailure bool) []string {
	if authFailure {
		return renderVerdictBlock(
			FindingsVerdict{Verdict: VerdictError},
			"gh CLI is not authenticated — GitHub API calls cannot be made",
			"run the gh-auth-device-login skill (device-flow login: it prints the code and URL to relay to the user); never read or echo the token",
		)
	}
	return renderVerdictBlock(
		FindingsVerdict{Verdict: VerdictError},
		"gh API call failed: "+trimStderr(stderr),
		"inspect with: gh auth status; if the GraphQL query itself changed, test it inline once (gh api graphql -f query=...) before embedding — a malformed query returns null and fabricates verdicts",
	)
}

// renderVerdictBlock ghép khối verdict: dòng VERDICT, evidence, WHY, notes
// rồi NEXT.
func renderVerdictBlock(verdict FindingsVerdict, why, next string) []string {
	lines := []string{"VERDICT " + verdict.Verdict}
	lines = append(lines, RenderThreads(verdict)...)
	lines = append(lines, RenderConversation(verdict)...)
	lines = append(lines, RenderReviewBodies(verdict)...)
	lines = append(lines, "WHY "+why)
	lines = append(lines, authoritativeSourceNote(), findingsNeverFailCiNote())
	if verdict.ThreadsTruncated {
		lines = append(lines, threadsTruncatedNote())
	}
	if verdict.ReviewsTruncated {
		lines = append(lines, reviewsTruncatedNote())
	}
	lines = append(lines, "NEXT "+next)
	return lines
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
