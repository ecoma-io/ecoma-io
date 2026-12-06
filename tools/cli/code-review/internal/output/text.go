package output

import (
	"fmt"
	"io"
	"strings"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// textRenderer là renderer văn bản đọc được cho con người.
type textRenderer struct{}

// Render in mỗi finding một khối, mỗi warning một dòng, và đóng bằng một
// dòng tổng kết trạng thái. Không tìm thấy finding nào thì in dòng
// "no findings".
func (textRenderer) Render(res report.RunResult, w io.Writer) error {
	var b strings.Builder
	fs := sortedFindings(res.Findings)
	if len(fs) == 0 {
		b.WriteString("no findings\n")
	}
	counts := severityCounts(fs)
	for _, f := range fs {
		writeTextFinding(&b, f)
	}
	for _, warning := range res.Warnings {
		b.WriteString("warning: " + warning + "\n")
	}
	fmt.Fprintf(&b, "status: %s; findings: %d (critical %d, high %d, medium %d, low %d); tokens: prompt=%d, completion=%d; warnings: %d\n",
		res.Status, len(fs), counts[0], counts[1], counts[2], counts[3],
		res.Usage.PromptTokens, res.Usage.CompletionTokens, len(res.Warnings))
	// Ghi một lần duy nhất để lỗi ghi đĩa chỉ có thể xảy ra ở một chỗ.
	if _, err := io.WriteString(w, b.String()); err != nil {
		return fmt.Errorf("write text output: %w", err)
	}
	return nil
}

// writeTextFinding in một finding dạng:
//
//	[SEVERITY] path:startLine-endLine Title
//	  dòng message (thụt 2 spaces)
//	  suggestion: ... (nếu có)
func writeTextFinding(b *strings.Builder, f finding.Finding) {
	fmt.Fprintf(b, "[%s] %s:%d-%d %s\n",
		strings.ToUpper(string(f.Severity)), f.Path, f.StartLine, f.EndLine, f.Title)
	if f.Message != "" {
		for line := range strings.SplitSeq(strings.TrimRight(f.Message, "\n"), "\n") {
			b.WriteString("  " + line + "\n")
		}
	}
	if f.Suggestion != "" {
		for i, line := range strings.Split(strings.TrimRight(f.Suggestion, "\n"), "\n") {
			if i == 0 {
				b.WriteString("  suggestion: " + line + "\n")
			} else {
				b.WriteString("  " + line + "\n")
			}
		}
	}
}

// severityCounts đếm finding theo bốn severity chuẩn, index theo
// severityRank (0 = critical … 3 = low). Severity lạ không được đếm vì
// validation upstream đảm bảo không xảy ra.
func severityCounts(fs []finding.Finding) (counts [4]int) {
	for _, f := range fs {
		if r := severityRank(f.Severity); r < len(counts) {
			counts[r]++
		}
	}
	return counts
}
