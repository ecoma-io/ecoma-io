package output_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/output"
	"ecoma.io/tools/cli/code-review/internal/report"
)

func TestNew(t *testing.T) {
	tests := []struct {
		name    string
		format  string
		wantErr string
	}{
		{name: "text returns a renderer", format: "text"},
		{name: "json returns a renderer", format: "json"},
		{name: "sarif returns a renderer", format: "sarif"},
		{name: "unknown format is rejected", format: "xml", wantErr: `unknown format "xml" (want text, json, or sarif)`},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			renderer, err := output.New(tt.format)
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("New(%q) error = %v, want nil", tt.format, err)
				}
				if renderer == nil {
					t.Fatalf("New(%q) = nil renderer, want a renderer", tt.format)
				}
				return
			}
			if err == nil {
				t.Fatalf("New(%q) error = nil, want %q", tt.format, tt.wantErr)
			}
			if err.Error() != tt.wantErr {
				t.Errorf("New(%q) error = %q, want %q", tt.format, err.Error(), tt.wantErr)
			}
		})
	}
}

// fullResult dựng RunResult đại diện cho snapshot: đủ bốn severity và đủ năm
// category, path có dấu tiếng Việt và khoảng trắng, range nhiều dòng,
// suggestion nhiều dòng, hai finding trùng path+rule+quote, hai warning,
// hai group (một group failed) và status partial-failed. Thứ tự khai báo
// cố ý chưa sắp xếp để snapshot chứng minh việc sắp xếp.
func fullResult() report.RunResult {
	return report.RunResult{
		Status: report.StatusPartialFailed,
		Findings: []finding.Finding{
			{
				Path:      "docs/release notes.md",
				StartLine: 2, EndLine: 2,
				Severity: finding.SeverityLow, Category: finding.CategoryStyle,
				Title:        "Trailing whitespace",
				Message:      "Line ends with two trailing spaces.",
				ExistingCode: "See the release process.  ",
			},
			{
				Path:      "src/app/query.go",
				StartLine: 60, EndLine: 62,
				Severity: finding.SeverityHigh, Category: finding.CategoryBug,
				Title:        "Unchecked error from db.Query",
				Message:      "The error from db.Query is discarded before rows is used.\nCallers cannot distinguish an empty result from a failed query.",
				ExistingCode: "rows, err := db.Query(stmt)\nif err == nil {\n\tdefer rows.Close()\n}",
			},
			{
				Path:      "src/app/query.go",
				StartLine: 60, EndLine: 62,
				Severity: finding.SeverityHigh, Category: finding.CategoryBug,
				Title:        "Rows not closed on error path",
				Message:      "rows.Close is only deferred on the success path.",
				ExistingCode: "rows, err := db.Query(stmt)\nif err == nil {\n\tdefer rows.Close()\n}",
			},
			{
				Path:      "src/app/query.go",
				StartLine: 40, EndLine: 48,
				Severity: finding.SeverityCritical, Category: finding.CategorySecurity,
				Title:        "SQL injection in user filter",
				Message:      "The name filter is concatenated into the SQL statement, so a quote in user input breaks the query and opens SQL injection.",
				Suggestion:   "Use parameterized queries:\ndb.Query(\"SELECT * FROM users WHERE name = $1\", name)",
				ExistingCode: "func filterUsers(name string) ([]User, error) {\n\tstmt := \"SELECT * FROM users WHERE name = '\" + name + \"'\"\n\treturn db.Query(stmt)",
			},
			{
				Path:      "src/app/server.go",
				StartLine: 100, EndLine: 100,
				Severity: finding.SeverityLow, Category: finding.CategoryMaintainability,
				Title:        "Handler has too many responsibilities",
				ExistingCode: "func (s *Server) handleImport(w http.ResponseWriter, r *http.Request) {",
			},
			{
				Path:      "src/họ tên/quantre.js",
				StartLine: 12, EndLine: 14,
				Severity: finding.SeverityMedium, Category: finding.CategoryPerformance,
				Title:        "Quadratic lookup inside render loop",
				Message:      "The render loop calls indexOf for every item.",
				Suggestion:   "Build a Set once before the loop.",
				ExistingCode: "const items = list.filter(isActive);\nconst seen = new Set();\nconst total = items.length; // đếm các mục 😊",
			},
		},
		Warnings: []string{
			"group 2 exceeded max rounds, stopping early",
			"finding dropped: quote not found in src/legacy/format.go",
		},
		Usage:     report.Usage{PromptTokens: 10240, CompletionTokens: 512},
		ToolCalls: 18,
		Groups: []report.GroupStat{
			{Files: []string{"src/app/query.go", "src/app/server.go"}, Rounds: 8, Findings: 5},
			{Files: []string{"docs/release notes.md", "src/họ tên/quantre.js"}, Rounds: 20, Findings: 1, Failed: true},
		},
	}
}

// emptyResult là RunResult rỗng ở trạng thái no-files.
func emptyResult() report.RunResult {
	return report.RunResult{Status: report.StatusNoFiles}
}

// renderToString chạy renderer của format và trả về output chuỗi.
func renderToString(t *testing.T, format string, res report.RunResult) string {
	t.Helper()
	renderer, err := output.New(format)
	if err != nil {
		t.Fatalf("New(%q) error = %v, want nil", format, err)
	}
	var b strings.Builder
	if err := renderer.Render(res, &b); err != nil {
		t.Fatalf("Render(%q) error = %v, want nil", format, err)
	}
	return b.String()
}
