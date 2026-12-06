// Package finding định nghĩa model phát hiện lỗi của một lần review và
// validation của phát hiện trước khi xuất report.
package finding

import (
	"errors"
	"fmt"
	"path"
	"strings"
)

// Severity là mức nghiêm trọng của một phát hiện.
type Severity string

// Các severity hợp lệ; Validate chối giá trị ngoài bộ này.
const (
	SeverityCritical Severity = "critical"
	SeverityHigh     Severity = "high"
	SeverityMedium   Severity = "medium"
	SeverityLow      Severity = "low"
)

// Category là nhóm quy tắc mà phát hiện thuộc về.
type Category string

// Các category hợp lệ; Validate chối giá trị ngoài bộ này.
const (
	CategoryBug             Category = "bug"
	CategorySecurity        Category = "security"
	CategoryPerformance     Category = "performance"
	CategoryMaintainability Category = "maintainability"
	CategoryStyle           Category = "style"
	CategoryTest            Category = "test"
	CategoryDocumentation   Category = "documentation"
	CategoryOther           Category = "other"
)

// LineSet là tập số dòng 1-based thực sự tồn tại trên file mới.
type LineSet map[int]bool

// Finding là một vấn đề phát hiện được trên diff.
type Finding struct {
	Path                                     string // repo-relative, forward slashes
	StartLine, EndLine                       int    // 1-based inclusive, new-file side
	Severity                                 Severity
	Category                                 Category
	Title, Message, Suggestion, ExistingCode string
}

// RuleID trả về định danh quy tắc suy ra từ category.
func (f Finding) RuleID() string {
	return "ecoma-cr/" + string(f.Category)
}

// Validate kiểm tra Finding khớp với file đích: severity và category hợp lệ,
// path tương đối sạch, khoảng dòng nằm trong file và có ít nhất một dòng
// xuất hiện trong anchorLines, Title không rỗng.
func Validate(f Finding, lineCount int, anchorLines LineSet) error {
	switch f.Severity {
	case SeverityCritical, SeverityHigh, SeverityMedium, SeverityLow:
	default:
		return fmt.Errorf("invalid severity %q", f.Severity)
	}
	switch f.Category {
	case CategoryBug, CategorySecurity, CategoryPerformance, CategoryMaintainability,
		CategoryStyle, CategoryTest, CategoryDocumentation, CategoryOther:
	default:
		return fmt.Errorf("invalid category %q", f.Category)
	}
	if !validPath(f.Path) {
		return fmt.Errorf("invalid path %q (want a non-empty clean repo-relative path)", f.Path)
	}
	if f.StartLine < 1 {
		return fmt.Errorf("start line %d must be >= 1", f.StartLine)
	}
	if f.StartLine > f.EndLine {
		return fmt.Errorf("start line %d is after end line %d", f.StartLine, f.EndLine)
	}
	if f.EndLine > lineCount {
		return fmt.Errorf("end line %d exceeds file line count %d", f.EndLine, lineCount)
	}
	anchored := false
	for line := f.StartLine; line <= f.EndLine && !anchored; line++ {
		anchored = anchorLines[line]
	}
	if !anchored {
		return fmt.Errorf("no line in [%d,%d] present in anchor lines", f.StartLine, f.EndLine)
	}
	if f.Title == "" {
		return errors.New("title is empty")
	}
	return nil
}

// validPath đòi path sạch: không rỗng, không tuyệt đối, không "." hay "..",
// và không thay đổi sau path.Clean (loại cả "./a", "a//b", "a/../b").
func validPath(p string) bool {
	return p != "" && p != "." && p != ".." &&
		!path.IsAbs(p) && !strings.HasPrefix(p, "../") && path.Clean(p) == p
}
