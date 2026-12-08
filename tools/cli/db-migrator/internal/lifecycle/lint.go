package lifecycle

import (
	"fmt"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// Severity phân loại finding: breaking là rủi ro mất dữ liệu/tương thích,
// violation là sai quy trình lifecycle và không bao giờ được phép override.
type Severity string

// Các mức severity của finding.
const (
	SeverityBreaking  Severity = "breaking"
	SeverityViolation Severity = "violation"
)

// Finding là một diagnostic của lint, luôn chỉ đích danh object vi phạm.
type Finding struct {
	Severity Severity `json:"severity"`
	Rule     string   `json:"rule"`
	Object   string   `json:"object"`
	Message  string   `json:"message"`
}

// Tên rule xuất hiện trong findings.
const (
	RuleDeleteWithoutShadow = "delete-without-shadow-delete"
	RuleUnknownShadow       = "unknown-shadow-original"
	RuleAttributeChange     = "attribute-change"
)

func objectName(table, column string) string {
	if column == "" {
		return "table " + table
	}
	return fmt.Sprintf("table %s column %s", table, column)
}

// Lint chuyển Diff thành findings; mọi finding đều fail lint, trong đó
// violation không thể được nới lỏng bởi --allow-breaking.
func Lint(base, cand schema.Schema) []Finding {
	var findings []Finding
	for _, c := range Diff(base, cand) {
		obj := objectName(c.Table, c.Column)
		if c.Kind == RawDeleted {
			findings = append(findings, Finding{
				Severity: SeverityBreaking,
				Rule:     RuleDeleteWithoutShadow,
				Object:   obj,
				Message:  fmt.Sprintf("%s is missing from the candidate schema; deletion must first pass through shadow deletion with prefix %q", obj, schema.ShadowPrefix),
			})
		}
		if c.Kind == UnknownShadow {
			findings = append(findings, Finding{
				Severity: SeverityViolation,
				Rule:     RuleUnknownShadow,
				Object:   obj,
				Message:  fmt.Sprintf("%s is marked for shadow deletion but original %q has no baseline counterpart", obj, schema.LogicalID(nameOf(cand, c))),
			})
		}
		if c.Kind == AttrChanged {
			findings = append(findings, Finding{
				Severity: SeverityBreaking,
				Rule:     RuleAttributeChange,
				Object:   obj,
				Message:  fmt.Sprintf("%s field %s changed from %q to %q; compatibility is unspecified and treated as breaking", obj, c.Field, c.From, c.To),
			})
		}
	}
	return findings
}

func nameOf(s schema.Schema, c Change) string {
	for _, t := range s.Tables {
		if schema.LogicalID(t.Name) != c.Table {
			continue
		}
		if c.Column == "" {
			return t.Name
		}
		for _, col := range t.Columns {
			if schema.LogicalID(col.Name) == c.Column {
				return col.Name
			}
		}
	}
	return c.Column
}

// AllowBreaking áp dụng chính sách --allow-breaking: breaking trở thành cảnh
// báo, violation vẫn chặn. Trả về danh sách còn lại phải fail.
func AllowBreaking(findings []Finding) (blocking []Finding, warnings []Finding) {
	for _, f := range findings {
		if f.Severity == SeverityBreaking {
			warnings = append(warnings, f)
			continue
		}
		blocking = append(blocking, f)
	}
	return blocking, warnings
}
