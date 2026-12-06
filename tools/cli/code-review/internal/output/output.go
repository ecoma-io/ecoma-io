// Package output xuất RunResult của một lần review theo định dạng người
// dùng chọn: text, JSON hay SARIF 2.1.0. Cả ba renderer dùng chung một thứ
// tự sắp xếp finding để cùng RunResult luôn cho output deterministic.
package output

import (
	"cmp"
	"fmt"
	"io"
	"slices"
	"strings"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// Renderer xuất một RunResult ra writer.
type Renderer interface {
	Render(res report.RunResult, w io.Writer) error
}

// New dựng Renderer theo tên định dạng: "text", "json" hay "sarif".
func New(format string) (Renderer, error) {
	switch format {
	case "text":
		return textRenderer{}, nil
	case "json":
		return jsonRenderer{}, nil
	case "sarif":
		return sarifRenderer{}, nil
	default:
		return nil, fmt.Errorf("unknown format %q (want text, json, or sarif)", format)
	}
}

// sortedFindings trả về bản sao của findings đã sắp xếp deterministic theo
// path, startLine, severity (critical > high > medium > low), category.
// Sort stable để các finding bằng mọi khoá giữ thứ tự đầu vào — nhờ đó
// occurrence của partialFingerprints không đổi theo thứ tự gốc.
func sortedFindings(fs []finding.Finding) []finding.Finding {
	out := slices.Clone(fs)
	slices.SortStableFunc(out, func(a, b finding.Finding) int {
		if c := strings.Compare(a.Path, b.Path); c != 0 {
			return c
		}
		if c := cmp.Compare(a.StartLine, b.StartLine); c != 0 {
			return c
		}
		if c := cmp.Compare(severityRank(a.Severity), severityRank(b.Severity)); c != 0 {
			return c
		}
		return strings.Compare(string(a.Category), string(b.Category))
	})
	return out
}

// severityRank xếp hạng severity khi sắp xếp: critical = 0 … low = 3;
// severity lạ xếp cuối vì validation upstream đảm bảo không xảy ra, đây
// chỉ là đường render phòng thủ.
func severityRank(s finding.Severity) int {
	switch s {
	case finding.SeverityCritical:
		return 0
	case finding.SeverityHigh:
		return 1
	case finding.SeverityMedium:
		return 2
	case finding.SeverityLow:
		return 3
	default:
		return 4
	}
}
