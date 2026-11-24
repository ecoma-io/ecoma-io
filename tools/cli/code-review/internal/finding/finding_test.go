package finding_test

import (
	"testing"

	"ecoma.io/tools/cli/code-review/internal/finding"
)

// validFinding là finding hợp lệ cho mọi dòng của file 10 dòng.
func validFinding() finding.Finding {
	return finding.Finding{
		Path:      "src/main.go",
		StartLine: 3,
		EndLine:   5,
		Severity:  finding.SeverityHigh,
		Category:  finding.CategoryBug,
		Title:     "nil map write",
	}
}

func TestRuleID(t *testing.T) {
	tests := []struct {
		category finding.Category
		want     string
	}{
		{finding.CategoryBug, "ecoma-cr/bug"},
		{finding.CategorySecurity, "ecoma-cr/security"},
		{finding.CategoryPerformance, "ecoma-cr/performance"},
		{finding.CategoryMaintainability, "ecoma-cr/maintainability"},
		{finding.CategoryStyle, "ecoma-cr/style"},
		{finding.CategoryTest, "ecoma-cr/test"},
		{finding.CategoryDocumentation, "ecoma-cr/documentation"},
		{finding.CategoryOther, "ecoma-cr/other"},
	}
	for _, tt := range tests {
		t.Run(tt.want, func(t *testing.T) {
			f := validFinding()
			f.Category = tt.category
			if got := f.RuleID(); got != tt.want {
				t.Errorf("RuleID() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestValidateAccepts(t *testing.T) {
	tests := []struct {
		name    string
		mutate  func(*finding.Finding)
		anchors finding.LineSet
	}{
		{
			name:    "finding on anchored lines",
			mutate:  func(_ *finding.Finding) {},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "range wider than anchors still passes when one line matches",
			mutate: func(f *finding.Finding) {
				f.EndLine = 7
			},
			anchors: finding.LineSet{5: true},
		},
		{
			name: "single line finding",
			mutate: func(f *finding.Finding) {
				f.StartLine, f.EndLine = 10, 10
			},
			anchors: finding.LineSet{10: true},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := validFinding()
			tt.mutate(&f)
			if err := finding.Validate(f, 10, tt.anchors); err != nil {
				t.Errorf("Validate() error = %v, want nil", err)
			}
		})
	}
}

func TestValidateRejects(t *testing.T) {
	tests := []struct {
		name    string
		mutate  func(*finding.Finding)
		anchors finding.LineSet
	}{
		{
			name: "unknown severity",
			mutate: func(f *finding.Finding) {
				f.Severity = finding.Severity("blocker")
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "unknown category",
			mutate: func(f *finding.Finding) {
				f.Category = finding.Category("spelling")
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "empty path",
			mutate: func(f *finding.Finding) {
				f.Path = ""
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "absolute path",
			mutate: func(f *finding.Finding) {
				f.Path = "/etc/passwd"
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "parent directory path",
			mutate: func(f *finding.Finding) {
				f.Path = "../outside/main.go"
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "path with dot-dot segment",
			mutate: func(f *finding.Finding) {
				f.Path = "a/../b.go"
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "unclean path",
			mutate: func(f *finding.Finding) {
				f.Path = "./src/main.go"
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "start line below one",
			mutate: func(f *finding.Finding) {
				f.StartLine = 0
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "start after end",
			mutate: func(f *finding.Finding) {
				f.StartLine, f.EndLine = 5, 3
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name: "end beyond line count",
			mutate: func(f *finding.Finding) {
				f.EndLine = 11
			},
			anchors: finding.LineSet{3: true},
		},
		{
			name:    "no anchor line in range",
			mutate:  func(_ *finding.Finding) {},
			anchors: finding.LineSet{7: true},
		},
		{
			name:    "empty anchor set",
			mutate:  func(_ *finding.Finding) {},
			anchors: finding.LineSet{},
		},
		{
			name: "empty title",
			mutate: func(f *finding.Finding) {
				f.Title = ""
			},
			anchors: finding.LineSet{3: true},
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			f := validFinding()
			tt.mutate(&f)
			if err := finding.Validate(f, 10, tt.anchors); err == nil {
				t.Error("Validate() error = nil, want descriptive error")
			}
		})
	}
}
