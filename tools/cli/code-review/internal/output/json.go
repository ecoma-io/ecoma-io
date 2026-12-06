package output

import (
	"encoding/json"
	"fmt"
	"io"

	"ecoma.io/tools/cli/code-review/internal/report"
)

// jsonRenderer xuất RunResult thành một object JSON duy nhất với tên field
// snake_case ổn định; mảng rỗng được in là [] thay vì null.
type jsonRenderer struct{}

// jsonReport là hình JSON của RunResult; thứ tự field cố định theo thứ tự
// khai báo để output ổn định byte-for-byte.
type jsonReport struct {
	Status    string        `json:"status"`
	Findings  []jsonFinding `json:"findings"`
	Warnings  []string      `json:"warnings"`
	Usage     jsonUsage     `json:"usage"`
	ToolCalls int           `json:"tool_calls"`
	Groups    []jsonGroup   `json:"groups"`
}

// jsonFinding là hình JSON của một finding.
type jsonFinding struct {
	Path         string `json:"path"`
	StartLine    int    `json:"start_line"`
	EndLine      int    `json:"end_line"`
	Severity     string `json:"severity"`
	Category     string `json:"category"`
	RuleID       string `json:"rule_id"`
	Title        string `json:"title"`
	Message      string `json:"message"`
	Suggestion   string `json:"suggestion"`
	ExistingCode string `json:"existing_code"`
}

// jsonUsage là hình JSON của usage token.
type jsonUsage struct {
	PromptTokens     int64 `json:"prompt_tokens"`
	CompletionTokens int64 `json:"completion_tokens"`
}

// jsonGroup là hình JSON của thống kê một nhóm file.
type jsonGroup struct {
	Files    []string `json:"files"`
	Rounds   int      `json:"rounds"`
	Findings int      `json:"findings"`
	Failed   bool     `json:"failed"`
}

// Render marshal report với indent 2 spaces cho diff dễ đọc; finding sắp
// xếp như mọi renderer khác.
func (jsonRenderer) Render(res report.RunResult, w io.Writer) error {
	doc := jsonReport{
		Status:    string(res.Status),
		Findings:  make([]jsonFinding, 0, len(res.Findings)),
		Warnings:  make([]string, 0, len(res.Warnings)),
		Usage:     jsonUsage{PromptTokens: res.Usage.PromptTokens, CompletionTokens: res.Usage.CompletionTokens},
		ToolCalls: res.ToolCalls,
		Groups:    make([]jsonGroup, 0, len(res.Groups)),
	}
	for _, f := range sortedFindings(res.Findings) {
		doc.Findings = append(doc.Findings, jsonFinding{
			Path:         f.Path,
			StartLine:    f.StartLine,
			EndLine:      f.EndLine,
			Severity:     string(f.Severity),
			Category:     string(f.Category),
			RuleID:       f.RuleID(),
			Title:        f.Title,
			Message:      f.Message,
			Suggestion:   f.Suggestion,
			ExistingCode: f.ExistingCode,
		})
	}
	doc.Warnings = append(doc.Warnings, res.Warnings...)
	for _, g := range res.Groups {
		files := make([]string, 0, len(g.Files))
		files = append(files, g.Files...)
		doc.Groups = append(doc.Groups, jsonGroup{
			Files:    files,
			Rounds:   g.Rounds,
			Findings: g.Findings,
			Failed:   g.Failed,
		})
	}
	b, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		// Struct thuần data không thể fail; wrap chỉ để error chain đầy đủ.
		return fmt.Errorf("marshal json report: %w", err)
	}
	b = append(b, '\n')
	if _, err := w.Write(b); err != nil {
		return fmt.Errorf("write json output: %w", err)
	}
	return nil
}
