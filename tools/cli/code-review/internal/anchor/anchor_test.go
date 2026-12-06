package anchor

import (
	"testing"

	"ecoma.io/tools/cli/code-review/internal/diff"
)

// ln là cặp (kind, text) để dựng hunk gọn trong test.
type ln struct {
	kind byte
	text string
}

// hunkOf dựng Hunk bắt đầu từ newStart; NewCount chỉ đếm dòng new-side.
func hunkOf(newStart int, lines ...ln) diff.Hunk {
	h := diff.Hunk{NewStart: newStart}
	for _, l := range lines {
		h.Lines = append(h.Lines, diff.Line{Kind: l.kind, Text: l.text})
		if l.kind == ' ' || l.kind == '+' {
			h.NewCount++
		}
	}
	return h
}

// fileOf dựng FileDiff với hunks và NewContent.
func fileOf(path string, hunks []diff.Hunk, content []string) diff.FileDiff {
	return diff.FileDiff{Path: path, Status: "modified", Hunks: hunks, NewContent: content}
}

// mainFile: số dòng new-side của hunk trùng vị trí trong NewContent.
//
// NewContent: [package main, func main() {, x := 1, "", y := 2, z := 3, }]
// hunk new-side: 1 "package main"(ctx), 2 "func main() {"(ctx),
// 3 "x := 1"(+), 4 ""(ctx), 5 "y := 2"(+), 6 "z := 3"(+), 7 "}"(ctx).
var mainFile = fileOf("main.go",
	[]diff.Hunk{hunkOf(1,
		ln{' ', "package main"}, ln{' ', "func main() {"}, ln{'+', "x := 1"},
		ln{' ', ""}, ln{'+', "y := 2"}, ln{'+', "z := 3"}, ln{' ', "}"})},
	[]string{"package main", "func main() {", "x := 1", "", "y := 2", "z := 3", "}"})

// deletedFile: hunk chỉ có dòng '-' (nội dung chỉ tồn tại ở file cũ).
var deletedFile = fileOf("old.go",
	[]diff.Hunk{hunkOf(1, ln{'-', "gone := 1"}, ln{'-', "gone2 := 2"})},
	[]string{"still here"})

// twinFile: file chứa quote dùng chung cho test mập mờ.
func twinFile(path string) diff.FileDiff {
	return fileOf(path,
		[]diff.Hunk{hunkOf(2, ln{'+', "beta := 2"})},
		[]string{"alpha := 1", "beta := 2"})
}

func TestAnchor(t *testing.T) {
	tests := []struct {
		name      string
		quote     string
		fd        diff.FileDiff
		all       []diff.FileDiff
		wantPath  string
		wantStart int
		wantEnd   int
		wantOK    bool
	}{
		{
			name: "exact quote", quote: "y := 2\nz := 3",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantPath: "main.go", wantStart: 5, wantEnd: 6, wantOK: true,
		},
		{
			// marker '+' trên một số dòng: bỏ MỘT ký tự đầu rồi so khớp.
			name: "quote with leading plus markers on some lines", quote: "+x := 1\ny := 2",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantPath: "main.go", wantStart: 3, wantEnd: 5, wantOK: true,
		},
		{
			name: "whitespace padded quote", quote: "  y := 2  \n\tz := 3\t",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantPath: "main.go", wantStart: 5, wantEnd: 6, wantOK: true,
		},
		{
			// dòng rỗng trong quote bị bỏ; khoảng dòng vẫn là vị trí thật
			// (3..5 nhảy qua dòng 4 rỗng).
			name: "blank line inside quote", quote: "x := 1\n\ny := 2",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantPath: "main.go", wantStart: 3, wantEnd: 5, wantOK: true,
		},
		{
			name: "multi hit keeps first occurrence", quote: "x := 1\ny := 2",
			fd: fileOf("dup.go",
				[]diff.Hunk{hunkOf(2, ln{'+', "x := 1"}, ln{'+', "y := 2"})},
				[]string{"x := 1", "x := 1", "y := 2", "w := 9", "x := 1", "y := 2"}),
			all:      []diff.FileDiff{},
			wantPath: "dup.go", wantStart: 2, wantEnd: 3, wantOK: true,
		},
		{
			name: "quote matching only old-side lines fails", quote: "gone := 1\ngone2 := 2",
			fd: deletedFile, all: []diff.FileDiff{deletedFile},
			wantOK: false,
		},
		{
			name: "unique cross-file relocation", quote: "beta := 2",
			fd: mainFile, all: []diff.FileDiff{mainFile, twinFile("b.go")},
			wantPath: "b.go", wantStart: 2, wantEnd: 2, wantOK: true,
		},
		{
			name: "ambiguous cross-file relocation refused", quote: "beta := 2",
			fd: mainFile, all: []diff.FileDiff{mainFile, twinFile("b.go"), twinFile("c.go")},
			wantOK: false,
		},
		{
			name: "no match anywhere", quote: "no such line",
			fd: mainFile, all: []diff.FileDiff{mainFile, deletedFile},
			wantOK: false,
		},
		{
			name: "empty quote", quote: "",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantOK: false,
		},
		{
			name: "quote of only blank lines", quote: "\n \n",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantOK: false,
		},
		{
			// context (dòng 2) + added (dòng 3) nằm liền trong run.
			name: "quote spanning context and added lines", quote: "func main() {\nx := 1",
			fd: mainFile, all: []diff.FileDiff{mainFile},
			wantPath: "main.go", wantStart: 2, wantEnd: 3, wantOK: true,
		},
		{
			// hunk không có dòng new-side; match qua toàn bộ NewContent.
			name: "match via whole new content", quote: "still here",
			fd: deletedFile, all: []diff.FileDiff{deletedFile},
			wantPath: "old.go", wantStart: 1, wantEnd: 1, wantOK: true,
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			path, start, end, ok := Anchor(tt.quote, tt.fd, tt.all)
			if ok != tt.wantOK {
				t.Fatalf("ok = %v, want %v (path=%q start=%d end=%d)", ok, tt.wantOK, path, start, end)
			}
			if !tt.wantOK {
				return
			}
			if path != tt.wantPath || start != tt.wantStart || end != tt.wantEnd {
				t.Errorf("got (%q, %d, %d), want (%q, %d, %d)",
					path, start, end, tt.wantPath, tt.wantStart, tt.wantEnd)
			}
		})
	}
}
