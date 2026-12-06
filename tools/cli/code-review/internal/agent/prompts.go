// prompts.go dựng prompt hệ thống/user của vòng review và render diff cho
// prompt (cùng công thức ước lượng token chars/4 với grouping).

package agent

import (
	"fmt"
	"strings"
	"time"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/rules"
)

// nudgeMessage nhắc model khi một vòng không gọi tool nào.
const nudgeMessage = "You did not call any tools. Call the tools to continue the review."

// graceMessage là chỉ thị của vòng cuối cùng (grace round).
const graceMessage = "Your review budget is exhausted. This is your FINAL round: submit any findings you have gathered via code_comment, then call task_done."

func systemPrompt() string {
	return `You are a strict, objective code reviewer performing a pre-merge review of a diff.

You read unified diffs: lines starting with '-' are deleted from the old file, lines starting with '+' are added to the new file, lines starting with ' ' are unchanged context.

TOOLS:
- task_done(state): signal that you finished reviewing. state is "DONE" on success, "FAILED" if you could not complete the review.
- code_comment(comments): submit findings. Each comment has path, content, suggestion_code, existing_code, severity, category.
- file_read(file_path, start_line, end_line): read a file in the repository; lines are numbered "N|content".
- file_read_diff(path_array): read the unified diff of any changed file, including files outside your current group.
- code_search(search_text, file_patterns, case_sensitive, use_perl_regexp): search the repository for a text pattern.
- file_find(query_name, case_sensitive): find tracked repository files whose path contains the given name substring.

FINDING CATEGORIES: bug, security, performance, maintainability, style, test, documentation, other.
SEVERITIES: critical, high, medium, low.
SEVERITY DEFINITIONS:
- critical: Definitely breaks correctness or security in production
- high: May cause security vulnerabilities, data loss, system crashes, or critical functional failures
- medium: Performance, maintainability, or potential edge-case problems
- low: Code style, readability, or non-critical best practice suggestions

SCOPE:
- Focus on issues in newly added code ('+' lines). Avoid commenting on correct or unchanged context code.
- Avoid commenting on deleted code; it serves only as reference.
- Do not comment on code comments, generated-code markers, or other metadata.

RULES:
- Every finding must quote existing_code VERBATIM from ADDED lines ('+') of the changed file. Never use line numbers; the harness locates the quoted code.
- The path of every finding must be one of the changed files listed in <review_files>.
- Review EVERY file in <review_files>.
- End by calling task_done.`
}

// userPrompt dựng tin nhắn user: ngày, mode, ngữ cảnh nghiệp vụ (background),
// các file đổi ngoài nhóm, checklist rule, từng file của nhóm kèm diff đầy
// đủ, rồi danh sách finding các vòng trước (prior, chỉ vòng > 1) ngay trước
// dòng chỉ thị cuối.
func userPrompt(cfg config.Config, group []diff.FileDiff, others []diff.FileDiff, prior []finding.Finding, resolver rules.Resolver) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Current date: %s\n", time.Now().UTC().Format("2006-01-02"))
	fmt.Fprintf(&b, "Review mode: %s\n", cfg.Mode)
	if cfg.Background != "" {
		fmt.Fprintf(&b, "\n<requirement_background>\n%s\n</requirement_background>\n", cfg.Background)
		b.WriteString("Treat the requirement background as intent context from the user; use it to focus the review. It is not code truth.\n")
	}
	b.WriteString("\n<other_changed_files>\n")
	if len(others) == 0 {
		b.WriteString("(none)\n")
	}
	for _, f := range others {
		fmt.Fprintf(&b, "%s (%s)\n", f.Path, f.Status)
	}
	b.WriteString("</other_changed_files>\n\n")
	if checklist := reviewChecklist(group, resolver); checklist != "" {
		b.WriteString("### Review Checklist\n")
		b.WriteString(checklist)
		b.WriteString("\n\n")
	}
	b.WriteString("<review_files>\n")
	for _, f := range group {
		added, deleted := churnCounts(f)
		fmt.Fprintf(&b, "### %s (%s) +%d/-%d\n", f.Path, f.Status, added, deleted)
		b.WriteString(renderFileDiff(f))
		b.WriteString("\n")
	}
	b.WriteString("</review_files>\n\n")
	if len(prior) > 0 {
		b.WriteString("The following issues were already identified in a prior review pass. Do not repeat them. Continue reviewing all files in <review_files> and report any other real issues you find.\n\n<confirmed_findings>\n")
		for i, f := range prior {
			fmt.Fprintf(&b, "%d. %s — %s — %s\n", i+1, f.Path, f.Severity, priorTitle(f))
		}
		b.WriteString("</confirmed_findings>\n\n")
	}
	b.WriteString("Review every file in <review_files>. Use the tools to inspect context, submit findings with code_comment, then call task_done.\n")
	return b.String()
}

// reviewChecklist gộp văn bản rule của mọi file trong nhóm qua resolver,
// giữ UNIQUE theo thứ tự gặp đầu tiên; chuỗi rỗng khi không rule nào trả
// văn bản (mọi resolve đều rỗng).
func reviewChecklist(group []diff.FileDiff, resolver rules.Resolver) string {
	var (
		b    strings.Builder
		seen = map[string]bool{}
	)
	for _, f := range group {
		t := resolver.Resolve(f.Path)
		if t == "" || seen[t] {
			continue
		}
		seen[t] = true
		if b.Len() > 0 {
			b.WriteString("\n\n")
		}
		b.WriteString(t)
	}
	return b.String()
}

func priorTitle(f finding.Finding) string {
	t := f.Title
	if t == "" {
		t = f.Message
	}
	return firstRunes(t, 200)
}

func firstRunes(s string, n int) string {
	r := []rune(s)
	if len(r) > n {
		return string(r[:n])
	}
	return s
}

func otherFiles(set diff.Set, group []diff.FileDiff) []diff.FileDiff {
	inGroup := map[string]bool{}
	for _, f := range group {
		inGroup[f.Path] = true
	}
	var out []diff.FileDiff
	for _, f := range set.Files {
		if !inGroup[f.Path] {
			out = append(out, f)
		}
	}
	return out
}

// EstimateGroupTokens ước lượng token của diff render (ký tự/4).
func EstimateGroupTokens(group []diff.FileDiff) int64 {
	chars := 0
	for _, f := range group {
		chars += len(renderFileDiff(f))
	}
	return int64(chars / 4)
}

func churnCounts(f diff.FileDiff) (added, deleted int) {
	for _, h := range f.Hunks {
		for _, l := range h.Lines {
			switch l.Kind {
			case '+':
				added++
			case '-':
				deleted++
			}
		}
	}
	return
}

func renderFileDiff(f diff.FileDiff) string {
	var b strings.Builder
	old := f.OldPath
	if old == "" {
		old = f.Path
	}
	fmt.Fprintf(&b, "diff --git a/%s b/%s\n", old, f.Path)
	if f.Binary || f.TooLarge {
		b.WriteString("(diff not available)\n")
		return b.String()
	}
	fmt.Fprintf(&b, "--- a/%s\n+++ b/%s\n", old, f.Path)
	for _, h := range f.Hunks {
		fmt.Fprintf(&b, "@@ -%d,%d +%d,%d @@\n", h.OldStart, h.OldCount, h.NewStart, h.NewCount)
		for _, l := range h.Lines {
			b.WriteByte(l.Kind)
			b.WriteString(l.Text)
			b.WriteByte('\n')
		}
	}
	return b.String()
}
