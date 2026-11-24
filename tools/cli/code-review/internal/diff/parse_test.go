package diff

import (
	"reflect"
	"strings"
	"testing"
)

func TestParseGolden(t *testing.T) {
	in := `diff --git a/added.go b/added.go
new file mode 100644
index 0000000..1234567
--- /dev/null
+++ b/added.go
@@ -0,0 +1,2 @@
+one
+two
diff --git a/del.txt b/del.txt
deleted file mode 100644
--- a/del.txt
+++ /dev/null
@@ -1 +0,0 @@
-gone
diff --git a/m.txt b/m.txt
index abc0000..def0000 100644
--- a/m.txt
+++ b/m.txt
@@ -1 +1 @@
-old
+new
diff --git a/ren.txt b/ren2.txt
similarity index 90%
rename from ren.txt
rename to ren2.txt
--- a/ren.txt
+++ b/ren2.txt
@@ -1 +1 @@
-a
+b
diff --git a/ins.txt b/ins.txt
--- a/ins.txt
+++ b/ins.txt
@@ -3,0 +4 @@
+ins
diff --git a/bin.dat b/bin.dat
Binary files a/bin.dat and b/bin.dat differ
`
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 6 {
		t.Fatalf("want 6 files, got %d: %+v", len(files), files)
	}
	added := files[0]
	if added.Path != "added.go" || added.Status != "added" || added.Binary {
		t.Errorf("added.go = %+v", added)
	}
	h := added.Hunks[0]
	if h.OldStart != 0 || h.OldCount != 0 || h.NewStart != 1 || h.NewCount != 2 || len(h.Lines) != 2 {
		t.Errorf("added.go hunk = %+v", h)
	}
	if h.Lines[0].Kind != '+' || h.Lines[0].Text != "one" {
		t.Errorf("added.go line 0 = %+v", h.Lines[0])
	}
	del := files[1]
	if del.Path != "del.txt" || del.Status != "deleted" {
		t.Errorf("del.txt = %+v", del)
	}
	if dh := del.Hunks[0]; dh.OldStart != 1 || dh.OldCount != 1 || dh.NewCount != 0 || dh.NewStart != 0 {
		t.Errorf("del.txt hunk = %+v", dh)
	}
	mod := files[2]
	if mod.Path != "m.txt" || mod.Status != "modified" || len(mod.Hunks) != 1 {
		t.Errorf("m.txt = %+v", mod)
	}
	if mh := mod.Hunks[0]; mh.OldStart != 1 || mh.OldCount != 1 || mh.NewStart != 1 || mh.NewCount != 1 {
		t.Errorf("m.txt hunk = %+v", mh)
	}
	ren := files[3]
	if ren.Path != "ren2.txt" || ren.OldPath != "ren.txt" || ren.Status != "renamed" || len(ren.Hunks) != 1 {
		t.Errorf("ren = %+v", ren)
	}
	ins := files[4]
	if ins.Path != "ins.txt" || ins.Status != "modified" {
		t.Errorf("ins.txt = %+v", ins)
	}
	if ih := ins.Hunks[0]; ih.OldStart != 3 || ih.OldCount != 0 || ih.NewStart != 4 || ih.NewCount != 1 {
		t.Errorf("ins.txt hunk = %+v", ih)
	}
	bin := files[5]
	if bin.Path != "bin.dat" || !bin.Binary || bin.Status != "modified" || bin.Hunks != nil {
		t.Errorf("bin.dat = %+v", bin)
	}
}

func TestParsePrologueSkipped(t *testing.T) {
	in := `commit abc1234567890
Merge: aaa111 bbb222
Author: Test <test@example.com>
Date:   Wed Dec 2 06:00:00 2026 +0700

    subject line

    body mentioning diff --git a/fake b/fake
diff --git a/x.go b/x.go
--- a/x.go
+++ b/x.go
@@ -1 +1 @@
-a
+b
`
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 1 || files[0].Path != "x.go" {
		t.Fatalf("files = %+v", files)
	}
}

func TestParseQuotedPaths(t *testing.T) {
	in := "diff --git \"a/weird \\\"n\\\".txt\" \"b/weird \\\"n\\\".txt\"\n" +
		"new file mode 100644\n" +
		"--- /dev/null\n" +
		"+++ \"b/weird \\\"n\\\".txt\"\t\n" +
		"@@ -0,0 +1 @@\n" +
		"+q\n"
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 1 || files[0].Path != `weird "n".txt` || files[0].Status != "added" {
		t.Fatalf("files = %+v", files)
	}
}

func TestParseSpacedPaths(t *testing.T) {
	in := "diff --git a/my file.txt b/my file.txt\n" +
		"--- a/my file.txt\t\n" +
		"+++ b/my file.txt\t\n" +
		"@@ -1,2 +1,2 @@\n" +
		" x\n" +
		"-y\n" +
		"+Y\n"
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 1 || files[0].Path != "my file.txt" || files[0].Status != "modified" {
		t.Fatalf("files = %+v", files)
	}
	if h := files[0].Hunks[0]; h.OldCount != 2 || h.NewCount != 2 || len(h.Lines) != 3 {
		t.Errorf("hunk = %+v", h)
	}
}

func TestParseBinaryNullSides(t *testing.T) {
	in := `diff --git a/new.bin b/new.bin
new file mode 100644
Binary files /dev/null and b/new.bin differ
diff --git a/old.bin b/old.bin
deleted file mode 100644
Binary files a/old.bin and /dev/null differ
`
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 2 {
		t.Fatalf("files = %+v", files)
	}
	if f := files[0]; f.Path != "new.bin" || !f.Binary || f.Status != "added" {
		t.Errorf("new.bin = %+v", f)
	}
	if f := files[1]; f.Path != "old.bin" || !f.Binary || f.Status != "deleted" {
		t.Errorf("old.bin = %+v", f)
	}
}

func TestParseNoNewlineMarkers(t *testing.T) {
	in := `diff --git a/nn.txt b/nn.txt
--- a/nn.txt
+++ b/nn.txt
@@ -1 +1 @@
-a
\ No newline at end of file
+b
@@ -1 +1 @@
-c
+d
\ No newline at end of file
`
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 1 || len(files[0].Hunks) != 2 {
		t.Fatalf("files = %+v", files)
	}
	for _, h := range files[0].Hunks {
		if len(h.Lines) != 2 {
			t.Errorf("hunk %+v lines = %d, want 2", h, len(h.Lines))
		}
	}
}

func TestParseHeaderLookingLineInsideHunk(t *testing.T) {
	// dòng "-−− a/other" (text bắt đầu bằng "--") trong hunk không được
	// hiểu nhầm thành header "---" của file khác.
	in := `diff --git a/x.txt b/x.txt
--- a/x.txt
+++ b/x.txt
@@ -1,2 +1,2 @@
--- a/other
+keep
 ctx
`
	files, err := parseUnifiedDiff([]byte(in))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if len(files) != 1 {
		t.Fatalf("files = %+v", files)
	}
	h := files[0].Hunks[0]
	if len(h.Lines) != 3 || h.Lines[0].Kind != '-' || h.Lines[0].Text != "-- a/other" {
		t.Errorf("hunk = %+v", h)
	}
}

func TestParseMalformed(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		{
			name: "truncated hunk",
			in:   "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,3 +1,3 @@\n line1\n-line2\n",
			want: "malformed diff at line 7",
		},
		{
			name: "garbage inside hunk",
			in:   "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n a\ngarbage\n+b\n",
			want: "malformed diff at line 6",
		},
		{
			name: "count overflow",
			in:   "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -1,1 +1,1 @@\n a\n b\n",
			want: "malformed diff at line 6",
		},
		{
			name: "bad hunk header",
			in:   "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@ -a,b +1,1 @@\n a\n",
			want: "malformed diff at line 4",
		},
		{
			name: "combined diff hunk",
			in:   "diff --git a/x b/x\n--- a/x\n+++ b/x\n@@@ -1,1 -1,1 +1,1 @@@\n a\n",
			want: "malformed diff at line 4",
		},
		{
			name: "unknown header line",
			in:   "diff --git a/x b/x\nmystery line\n",
			want: "malformed diff at line 2",
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, err := parseUnifiedDiff([]byte(tc.in))
			if err == nil {
				t.Fatalf("parse(%s): want error", tc.name)
			}
			if err.Error() != tc.want {
				t.Errorf("parse(%s) error = %q, want %q", tc.name, err, tc.want)
			}
		})
	}
}

func TestParseEmptyAndGarbage(t *testing.T) {
	for _, in := range []string{"", "hello\nworld\n", "\n"} {
		files, err := parseUnifiedDiff([]byte(in))
		if err != nil || len(files) != 0 {
			t.Errorf("parse(%q) = %+v, %v; want no files, no error", in, files, err)
		}
	}
}

func TestParseDiffLinesCRLF(t *testing.T) {
	lines := diffLines([]byte("+a\r\n-b\r\n"))
	if !reflect.DeepEqual(lines, []string{"+a", "-b"}) {
		t.Errorf("diffLines = %q", lines)
	}
	if got := diffLines([]byte("x\n")); !reflect.DeepEqual(got, []string{"x"}) {
		t.Errorf("diffLines(x\\n) = %q", got)
	}
}

func TestSplitLinesSemantics(t *testing.T) {
	tests := []struct {
		in   string
		want []string
	}{
		{"", nil},
		{"a\nb\n", []string{"a", "b"}},
		{"a\nb", []string{"a", "b"}},
		{"a\r\nb\r\n", []string{"a", "b"}},
		{"\n", nil},
	}
	for _, tc := range tests {
		got := splitLines([]byte(tc.in))
		if !reflect.DeepEqual(got, tc.want) {
			t.Errorf("splitLines(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}
}

func TestCleanRelPath(t *testing.T) {
	tests := []struct {
		in   string
		want string
	}{
		{"a.txt", "a.txt"},
		{"sub/dir/f.go", "sub/dir/f.go"},
		{"./a.txt", "a.txt"},
		{"a//b.txt", "a/b.txt"},
		{"a/./b.txt", "a/b.txt"},
	}
	for _, tc := range tests {
		got, err := cleanRelPath(tc.in)
		if err != nil || got != tc.want {
			t.Errorf("cleanRelPath(%q) = %q, %v; want %q", tc.in, got, err, tc.want)
		}
	}
	for _, p := range []string{"", "/abs.txt", "..", "../x", "a/../b", "."} {
		if _, err := cleanRelPath(p); err == nil {
			t.Errorf("cleanRelPath(%q): want error", p)
		} else if !strings.Contains(err.Error(), p) {
			t.Errorf("cleanRelPath(%q) error = %v, want path echoed", p, err)
		}
	}
}
