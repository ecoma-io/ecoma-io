// run_test.go test nội bộ các helper thuần của Run: phân loại trạng
// thái, cap warning excluded, và pipeline neo/validate/dedup finding.
package report

import (
	"errors"
	"strconv"
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/agent"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/finding"
)

func TestClassifyStatus(t *testing.T) {
	tests := []struct {
		name string
		rerr error
		res  agent.Result
		want Status
	}{
		{
			name: "engine error wins", rerr: errors.New("all review groups failed"),
			res: agent.Result{GroupsFailed: 2, BudgetGated: 1}, want: StatusFailed,
		},
		{
			name: "real group failures", rerr: nil,
			res: agent.Result{GroupsFailed: 2, BudgetGated: 1}, want: StatusPartialFailed,
		},
		{
			name: "all failures budget-gated", rerr: nil,
			res: agent.Result{GroupsFailed: 3, BudgetGated: 3}, want: StatusPartialBudget,
		},
		{
			name: "budget stopped mid-group", rerr: nil,
			res: agent.Result{BudgetStopped: true}, want: StatusPartialBudget,
		},
		{
			name: "clean run", rerr: nil,
			res: agent.Result{}, want: StatusComplete,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := classifyStatus(tt.rerr, tt.res); got != tt.want {
				t.Errorf("classifyStatus() = %q, want %q", got, tt.want)
			}
		})
	}
}

func TestExcludedWarnings(t *testing.T) {
	if got := excludedWarnings(nil, nil); got != nil {
		t.Errorf("excludedWarnings(nil) = %v, want nil", got)
	}
	// 26 file bị loại: 20 dòng đầu + một dòng "... and 6 more excluded
	// files"; list của Load đứng trước list của selection.
	loadList := []diff.ExcludedFile{{Path: "a.png", Reason: "binary file"}}
	selList := make([]diff.ExcludedFile, 25)
	for i := range selList {
		selList[i] = diff.ExcludedFile{Path: "f" + strconv.Itoa(i) + ".png", Reason: "unsupported file type"}
	}
	got := excludedWarnings(loadList, selList)
	if len(got) != 21 {
		t.Fatalf("len = %d, want 21 (20 lines + 1 summary)", len(got))
	}
	if got[0] != "excluded a.png: binary file" {
		t.Errorf("first line = %q, want the Load list to come first", got[0])
	}
	if got[20] != "... and 6 more excluded files" {
		t.Errorf("summary line = %q", got[20])
	}
}

// tln là cặp (kind, text) dựng hunk gọn.
type tln struct {
	kind byte
	text string
}

func tHunk(newStart int, lines ...tln) diff.Hunk {
	h := diff.Hunk{NewStart: newStart}
	for _, l := range lines {
		h.Lines = append(h.Lines, diff.Line{Kind: l.kind, Text: l.text})
		if l.kind == ' ' || l.kind == '+' {
			h.NewCount++
		}
	}
	return h
}

func TestAnchorFindings(t *testing.T) {
	aFile := diff.FileDiff{
		Path: "a.go", Status: "modified",
		Hunks:      []diff.Hunk{tHunk(1, tln{' ', "package main"}, tln{'+', "x := 1"}, tln{' ', "}"})},
		NewContent: []string{"package main", "x := 1", "}"},
	}
	bFile := diff.FileDiff{
		Path: "b.go", Status: "modified",
		Hunks:      []diff.Hunk{tHunk(1, tln{'+', "beta := 2"})},
		NewContent: []string{"beta := 2"},
	}
	// sparse.go: quote chỉ match ngoài hunk → validate fail vì không cắt
	// dòng nào của diff.
	sparseFile := diff.FileDiff{
		Path: "sparse.go", Status: "modified",
		Hunks:      []diff.Hunk{tHunk(1, tln{'+', "first"})},
		NewContent: []string{"first", "l2", "l3", "l4", "l5"},
	}
	all := []diff.FileDiff{aFile, bFile, sparseFile}

	f := func(path, quote, title string) finding.Finding {
		return finding.Finding{
			Path: path, Severity: finding.SeverityMedium, Category: finding.CategoryBug,
			Title: title, Message: title, ExistingCode: quote,
		}
	}
	in := []finding.Finding{
		f("a.go", "x := 1", "keep me"),                   // neo + giữ
		f("a.go", "x := 1", "duplicate"),                 // trùng cái trên
		f("a.go", "nowhere to be found", "unanchorable"), // không neo được
		f("zz.go", "x := 1", "unknown path"),             // path lạ
		f("a.go", "beta := 2", "relocated"),              // chỉ có ở b.go
		f("sparse.go", "l4", "outside hunk"),             // neo ngoài hunk → validate fail
		f("a.go", "}", ""),                               // title rỗng
	}
	out, warnings := anchorFindings(in, all)

	if len(out) != 2 {
		t.Fatalf("kept findings = %d, want 2: %+v", len(out), out)
	}
	if out[0].Path != "a.go" || out[0].StartLine != 2 || out[0].EndLine != 2 {
		t.Errorf("out[0] = %s:%d-%d, want a.go:2-2", out[0].Path, out[0].StartLine, out[0].EndLine)
	}
	if out[1].Path != "b.go" || out[1].StartLine != 1 || out[1].EndLine != 1 {
		t.Errorf("out[1] = %s:%d-%d, want b.go:1-1 (relocated)", out[1].Path, out[1].StartLine, out[1].EndLine)
	}
	want := []string{
		"duplicate finding dropped at a.go:2",
		"finding dropped: could not anchor quote in a.go",
		`finding dropped: unknown path "zz.go"`,
		"finding dropped: sparse.go: no line in [4,4] present in anchor lines",
		"finding dropped: a.go: title is empty",
	}
	if strings.Join(warnings, "\n") != strings.Join(want, "\n") {
		t.Errorf("warnings =\n%v\nwant\n%v", warnings, want)
	}
}
