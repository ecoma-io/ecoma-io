package output_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// TestTextRenderDeterministicUnderInputOrder bảo đảm output text không phụ
// vào thứ tự finding đầu vào — thứ tự đã sắp xếp lại.
func TestTextRenderDeterministicUnderInputOrder(t *testing.T) {
	// Không dùng fullResult vì hai finding duplicate trong đó (cùng path,
	// startLine, severity, category) hợp lý giữ thứ tự đầu vào theo sort
	// ổn định. Dùng tìm khác mọi khoá sắp xếp để đảo thứ tự đầu vào không
	// đổi output.
	res := report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{
			{Path: "b.go", StartLine: 2, EndLine: 2, Severity: finding.SeverityLow, Category: finding.CategoryStyle, Title: "low"},
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityCritical, Category: finding.CategoryStyle, Title: "critical style"},
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityCritical, Category: finding.CategoryBug, Title: "critical bug"},
			{Path: "a.go", StartLine: 3, EndLine: 3, Severity: finding.SeverityHigh, Category: finding.CategoryBug, Title: "high line 3"},
		},
	}
	first := renderToString(t, "text", res)
	for i, j := 0, len(res.Findings)-1; i < j; i, j = i+1, j-1 {
		res.Findings[i], res.Findings[j] = res.Findings[j], res.Findings[i]
	}
	if got, want := renderToString(t, "text", res), first; got != want {
		t.Errorf("text output differs when input order reversed:\n--- original ---\n%s\n--- reversed ---\n%s", first, got)
	}
}

// TestTextRenderSortOrder kiểm tra thứ tự kết quả: path, startLine,
// severity (critical trước low sau), category.
func TestTextRenderSortOrder(t *testing.T) {
	res := report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{
			{Path: "b.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityLow, Category: finding.CategoryStyle, Title: "low b.go"},
			{Path: "a.go", StartLine: 2, EndLine: 2, Severity: finding.SeverityMedium, Category: finding.CategoryBug, Title: "medium a.go line 2"},
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityCritical, Category: finding.CategoryBug, Title: "critical a.go line 1"},
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityCritical, Category: finding.CategoryStyle, Title: "critical a.go line 1 style"},
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityHigh, Category: finding.CategoryBug, Title: "high a.go line 1"},
		},
	}
	got := renderToString(t, "text", res)
	wantOrder := []string{
		"[CRITICAL] a.go:1-1 critical a.go line 1\n",
		"[CRITICAL] a.go:1-1 critical a.go line 1 style\n",
		"[HIGH] a.go:1-1 high a.go line 1\n",
		"[MEDIUM] a.go:2-2 medium a.go line 2\n",
		"[LOW] b.go:1-1 low b.go\n",
	}
	// dòng phải xuất hiện đúng và theo đúng thứ tự tăng dần vị trí
	last := -1
	for _, line := range wantOrder {
		i := strings.Index(got, line)
		if i < 0 {
			t.Fatalf("text output missing line %q:\n%s", line, got)
		}
		if i <= last {
			t.Errorf("line %q out of order in output:\n%s", line, got)
		}
		last = i
	}
}

// TestTextRenderNoFindings in dòng "no findings" và tổng kết rỗng.
func TestTextRenderNoFindings(t *testing.T) {
	got := renderToString(t, "text", emptyResult())
	want := "no findings\n" +
		"status: no-files; findings: 0 (critical 0, high 0, medium 0, low 0); tokens: prompt=0, completion=0; warnings: 0\n"
	if got != want {
		t.Errorf("text empty = %q, want %q", got, want)
	}
}

// TestTextRenderDefensiveSeverity bảo đảm severity không chuẩn không gây
// panic và không làm lệch tổng số finding trong footer.
func TestTextRenderDefensiveSeverity(t *testing.T) {
	res := report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.Severity("blocker"), Category: finding.CategoryBug, Title: "weird"},
		},
		Warnings: []string{"ok"},
	}
	got := renderToString(t, "text", res)
	if !strings.Contains(got, "[BLOCKER] a.go:1-1 weird\n") {
		t.Errorf("text output missing unknown severity finding:\n%s", got)
	}
	if !strings.Contains(got, "findings: 1 (critical 0, high 0, medium 0, low 0)") {
		t.Errorf("severity counts off for unknown severity:\n%s", got)
	}
}

// TestTextRenderSuggestionOnlyFirstLinePrefixed kiểm tra block "suggestion:"
// chỉ ở dòng đầu tiên, dòng kế tiếp chỉ thụt lề.
func TestTextRenderSuggestionOnlyFirstLinePrefixed(t *testing.T) {
	res := report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityLow, Category: finding.CategoryStyle, Title: "x", Suggestion: "change it:\n  to this"},
		},
	}
	got := renderToString(t, "text", res)
	wantBlock := "[LOW] a.go:1-1 x\n  suggestion: change it:\n    to this\n"
	if !strings.Contains(got, wantBlock) {
		t.Errorf("suggestion block wrong:\n%s", got)
	}
}
