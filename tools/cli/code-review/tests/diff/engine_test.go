package diff_test

import (
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
)

func TestWorkspaceModifiedAddedDeleted(t *testing.T) {
	g := newRepo(t)
	g.write("a.txt", "l1\nl2\nl3\n")
	g.write("b.txt", "keep\n")
	g.commit("base")
	g.write("a.txt", "l1\nCHANGED\nl3\n")
	g.git("rm", "-q", "b.txt")
	g.write("c.txt", "new content\n")
	g.git("add", "c.txt")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(set.Files) != 3 {
		t.Fatalf("want 3 files, got %d: %+v", len(set.Files), set.Files)
	}
	a := findFile(t, set.Files, "a.txt")
	if a.Status != "modified" || len(a.Hunks) != 1 || a.Binary {
		t.Errorf("a.txt: status=%q hunks=%d binary=%v", a.Status, len(a.Hunks), a.Binary)
	}
	if !reflect.DeepEqual(a.NewContent, []string{"l1", "CHANGED", "l3"}) {
		t.Errorf("a.txt NewContent = %q", a.NewContent)
	}
	b := findFile(t, set.Files, "b.txt")
	if b.Status != "deleted" || b.NewContent != nil || len(b.Hunks) != 1 {
		t.Errorf("b.txt: status=%q newContent=%v hunks=%d", b.Status, b.NewContent, len(b.Hunks))
	}
	c := findFile(t, set.Files, "c.txt")
	if c.Status != "added" || len(c.Hunks) != 1 {
		t.Errorf("c.txt: status=%q hunks=%d", c.Status, len(c.Hunks))
	}
	if !reflect.DeepEqual(c.NewContent, []string{"new content"}) {
		t.Errorf("c.txt NewContent = %q", c.NewContent)
	}
}

func TestWorkspaceUntrackedSynthesized(t *testing.T) {
	g := newRepo(t)
	g.write("base.go", "x\n")
	g.commit("base")
	g.write("u.go", "one\ntwo\nthree\n")
	g.write("sub/inner.go", "nested\n")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(set.Files) != 2 {
		t.Fatalf("want 2 files, got %d: %+v", len(set.Files), set.Files)
	}
	u := findFile(t, set.Files, "u.go")
	if u.Status != "added" {
		t.Errorf("u.go status = %q, want added", u.Status)
	}
	if len(u.Hunks) != 1 {
		t.Fatalf("u.go hunks = %d, want 1", len(u.Hunks))
	}
	h := u.Hunks[0]
	if h.OldStart != 0 || h.OldCount != 0 || h.NewStart != 1 || h.NewCount != 3 {
		t.Errorf("u.go hunk header = %+v", h)
	}
	for _, ln := range h.Lines {
		if ln.Kind != '+' {
			t.Errorf("u.go hunk line %q kind = %c, want '+'", ln.Text, ln.Kind)
		}
	}
	if !reflect.DeepEqual(u.NewContent, []string{"one", "two", "three"}) {
		t.Errorf("u.go NewContent = %q", u.NewContent)
	}
	if inner := findFile(t, set.Files, "sub/inner.go"); inner.Status != "added" {
		t.Errorf("sub/inner.go status = %q, want added", inner.Status)
	}
}

func TestWorkspaceUntrackedBinary(t *testing.T) {
	g := newRepo(t)
	g.write("base.go", "x\n")
	g.commit("base")
	g.write("blob.bin", "ok\x00binary")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	b := findFile(t, set.Files, "blob.bin")
	if !b.Binary || b.Hunks != nil || b.NewContent != nil {
		t.Errorf("blob.bin = %+v, want binary without hunks", b)
	}
	if b.Status != "added" {
		t.Errorf("blob.bin status = %q, want added", b.Status)
	}
}

func TestWorkspaceUntrackedTooLarge(t *testing.T) {
	g := newRepo(t)
	g.write("base.go", "x\n")
	g.commit("base")
	full := filepath.Join(g.dir, "big.dat")
	// #nosec G304 -- full là file fixture trong temp dir của test.
	f, err := os.Create(full)
	if err != nil {
		t.Fatal(err)
	}
	// sparse, không ghi 64 MiB thật vào đĩa
	if err := f.Truncate(diff.MaxFileSize + 1); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	b := findFile(t, set.Files, "big.dat")
	if !b.Binary || b.NewContent != nil {
		t.Errorf("big.dat = %+v, want binary without content", b)
	}
}

func TestWorkspaceUnborn(t *testing.T) {
	g := newRepo(t)
	g.write("staged.txt", "staged\n")
	g.git("add", "staged.txt")
	g.write("untracked.txt", "untracked\n")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load on unborn repo: %v", err)
	}
	s := findFile(t, set.Files, "staged.txt")
	if s.Status != "added" || len(s.Hunks) != 1 {
		t.Errorf("staged.txt = %+v, want added with hunk", s)
	}
	if len(s.Hunks) == 1 {
		ln := s.Hunks[0].Lines[0]
		if ln.Kind != '+' || ln.Text != "staged" {
			t.Errorf("staged.txt hunk line = %c %q", ln.Kind, ln.Text)
		}
	}
	if !reflect.DeepEqual(s.NewContent, []string{"staged"}) {
		t.Errorf("staged.txt NewContent = %q", s.NewContent)
	}
	u := findFile(t, set.Files, "untracked.txt")
	if u.Status != "added" || len(u.Hunks) != 1 {
		t.Errorf("untracked.txt = %+v, want synthesized added", u)
	}
}

func TestWorkspaceRename(t *testing.T) {
	g := newRepo(t)
	g.write("old.go", "package a\n")
	g.commit("base")
	g.git("mv", "old.go", "new.go")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	r := findFile(t, set.Files, "new.go")
	if r.Status != "renamed" || r.OldPath != "old.go" || len(r.Hunks) != 0 {
		t.Errorf("rename = %+v, want pure rename", r)
	}
}

func TestWorkspaceRenameWithContentChange(t *testing.T) {
	g := newRepo(t)
	g.write("old.go", "package a\n\nfunc A() {}\n\nfunc B() {}\n")
	g.commit("base")
	g.git("mv", "old.go", "new.go")
	// đổi nội dung một dòng nhưng giữ đủ ngữ nghĩa để similarity >= 50%
	g.write("new.go", "package b\n\nfunc A() {}\n\nfunc B() {}\n")
	g.git("add", "-A")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	r := findFile(t, set.Files, "new.go")
	if r.Status != "renamed" || r.OldPath != "old.go" || len(r.Hunks) != 1 {
		t.Errorf("rename = %+v, want rename with one hunk", r)
	}
}

func TestWorkspaceQuotedPaths(t *testing.T) {
	g := newRepo(t)
	g.write("plain.txt", "x\n")
	g.write("my file.txt", "a\nb\n")
	g.write(`weird "q".txt`, "c\n")
	g.commit("base")
	g.write("plain.txt", "y\n")
	g.write("my file.txt", "a\nB\n")
	g.write(`weird "q".txt`, "D\n")
	g.write("new file.txt", "untracked\n")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got := findFile(t, set.Files, "my file.txt"); got.Status != "modified" {
		t.Errorf(`"my file.txt" status = %q`, got.Status)
	}
	if got := findFile(t, set.Files, `weird "q".txt`); got.Status != "modified" || len(got.Hunks) != 1 {
		t.Errorf(`"weird \"q\".txt" = %+v`, got)
	}
	if got := findFile(t, set.Files, "new file.txt"); got.Status != "added" || len(got.Hunks) != 1 {
		t.Errorf(`"new file.txt" = %+v`, got)
	}
}

func TestWorkspaceCRLFStripped(t *testing.T) {
	g := newRepo(t)
	g.write("crlf.txt", "a\r\nb\r\n")
	g.commit("base")
	g.write("crlf.txt", "a\r\nB\r\nc\r\n")

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	c := findFile(t, set.Files, "crlf.txt")
	if len(c.Hunks) != 1 {
		t.Fatalf("crlf.txt hunks = %d", len(c.Hunks))
	}
	for _, ln := range c.Hunks[0].Lines {
		if strings.HasSuffix(ln.Text, "\r") || strings.ContainsRune(ln.Text, '\r') {
			t.Errorf("crlf.txt line %q still carries CR", ln.Text)
		}
	}
	if !reflect.DeepEqual(c.NewContent, []string{"a", "B", "c"}) {
		t.Errorf("crlf.txt NewContent = %q", c.NewContent)
	}
}

func TestWorkspaceDiffContext(t *testing.T) {
	var lines []string
	for i := 1; i <= 10; i++ {
		lines = append(lines, "l"+strconv.Itoa(i))
	}
	base := strings.Join(lines, "\n") + "\n"

	for _, tc := range []struct {
		ctx          int
		wantOldStart int
		wantCounts   int
		wantKinds    string
	}{
		{ctx: 2, wantOldStart: 3, wantCounts: 5, wantKinds: "  -+  "},
		{ctx: 1, wantOldStart: 4, wantCounts: 3, wantKinds: " -+ "},
	} {
		g := newRepo(t)
		g.write("ten.txt", base)
		g.commit("base")
		g.write("ten.txt", strings.Join([]string{"l1", "l2", "l3", "l4", "L5", "l6", "l7", "l8", "l9", "l10"}, "\n")+"\n")

		e := g.engine(config.Config{Mode: "workspace", DiffContext: tc.ctx})
		set, err := e.Load(t.Context())
		if err != nil {
			t.Fatalf("Load: %v", err)
		}
		fd := findFile(t, set.Files, "ten.txt")
		if len(fd.Hunks) != 1 {
			t.Fatalf("ctx=%d: hunks = %d, want 1", tc.ctx, len(fd.Hunks))
		}
		h := fd.Hunks[0]
		if h.OldStart != tc.wantOldStart || h.OldCount != tc.wantCounts || h.NewCount != tc.wantCounts {
			t.Errorf("ctx=%d: header = %+v", tc.ctx, h)
		}
		var kinds []byte
		for _, ln := range h.Lines {
			kinds = append(kinds, ln.Kind)
		}
		if string(kinds) != tc.wantKinds {
			t.Errorf("ctx=%d: kinds = %q, want %q", tc.ctx, kinds, tc.wantKinds)
		}
	}
}

func TestWorkspaceSealedBase(t *testing.T) {
	g := newRepo(t)
	g.write("f.go", "v1\n")
	sha := g.commit("base")
	e := g.engine(wsConfig())
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got := e.(diff.Sealer).SealedBase(); got != sha {
		t.Errorf("sealedBase = %q, want HEAD %q", got, sha)
	}
}

func TestReadFileWorkspace(t *testing.T) {
	g := newRepo(t)
	var lines []string
	for i := 1; i <= 10; i++ {
		lines = append(lines, "l"+strconv.Itoa(i))
	}
	g.write("ten.txt", strings.Join(lines, "\n")+"\n")
	g.commit("base")
	e := g.engine(wsConfig())
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	ctx := t.Context()

	got, err := e.ReadFile(ctx, "ten.txt", 2, 4)
	if err != nil {
		t.Fatalf("ReadFile(2,4): %v", err)
	}
	if !reflect.DeepEqual(got, []string{"l2", "l3", "l4"}) {
		t.Errorf("ReadFile(2,4) = %q", got)
	}
	if got, err := e.ReadFile(ctx, "ten.txt", 1, 10); err != nil || len(got) != 10 {
		t.Errorf("ReadFile(1,10) = %q, %v", got, err)
	}
	for _, tc := range []struct{ start, end int }{
		{0, 3}, {5, 3}, {1, 11},
	} {
		_, err := e.ReadFile(ctx, "ten.txt", tc.start, tc.end)
		if err == nil {
			t.Errorf("ReadFile(%d,%d): want error", tc.start, tc.end)
			continue
		}
		if !strings.Contains(err.Error(), "has 10 lines") {
			t.Errorf("ReadFile(%d,%d) error = %q, want line count", tc.start, tc.end, err)
		}
	}
}

func TestReadFilePathRejected(t *testing.T) {
	g := newRepo(t)
	g.write("a.txt", "a\n")
	g.commit("base")
	e := g.engine(wsConfig())
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	for _, p := range []string{"/abs.txt", "..", "../x.txt", "a/../b.txt", ".", ""} {
		if _, err := e.ReadFile(t.Context(), p, 1, 1); err == nil {
			t.Errorf("ReadFile(%q): want containment error", p)
		}
	}
}

func TestReadFileNotLoaded(t *testing.T) {
	g := newRepo(t)
	g.write("a.txt", "a\n")
	g.commit("base")
	e := g.engine(wsConfig())
	if _, err := e.ReadFile(t.Context(), "a.txt", 1, 1); err == nil {
		t.Error("ReadFile before Load: want error")
	}
}

func TestWorkspaceFromSubdirectory(t *testing.T) {
	g := newRepo(t)
	g.write("sub/inner/a.go", "x\n")
	g.commit("base")
	g.write("sub/inner/a.go", "y\n")

	// NewEngine tra repo root từ cwd: gọi từ thư mục con vẫn phải hoạt động.
	g.t.Chdir(filepath.Join(g.dir, "sub", "inner"))
	eng, err := diff.NewEngine(wsConfig())
	if err != nil {
		t.Fatalf("NewEngine: %v", err)
	}
	set, err := eng.Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	fd := findFile(t, set.Files, "sub/inner/a.go")
	if fd.Status != "modified" {
		t.Errorf("a.go status = %q", fd.Status)
	}
	got, err := eng.ReadFile(t.Context(), "sub/inner/a.go", 1, 1)
	if err != nil || !reflect.DeepEqual(got, []string{"y"}) {
		t.Errorf("ReadFile = %q, %v", got, err)
	}
}

func TestWorkspaceReadFileSymlinkEscape(t *testing.T) {
	g := newRepo(t)
	g.write("a.go", "safe\n")
	g.commit("base")
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("secret\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(g.dir, "escape.txt")); err != nil {
		t.Fatal(err)
	}
	e := g.engine(wsConfig())
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	_, err := e.ReadFile(t.Context(), "escape.txt", 1, 1)
	if err == nil {
		t.Fatal("ReadFile through escaping symlink: want error")
	}
	if !strings.Contains(err.Error(), "escapes repository") {
		t.Errorf("error = %q, want containment error", err)
	}
	// thư mục trung gian là symlink trỏ ra ngoài cũng phải bị chặn.
	outDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(outDir, "f.txt"), []byte("x\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outDir, filepath.Join(g.dir, "dirlink")); err != nil {
		t.Fatal(err)
	}
	_, err = e.ReadFile(t.Context(), "dirlink/f.txt", 1, 1)
	if err == nil || !strings.Contains(err.Error(), "escapes repository") {
		t.Errorf("dirlink/f.txt error = %v, want containment", err)
	}
}

func TestWorkspaceReadFileSymlinkInsideOK(t *testing.T) {
	g := newRepo(t)
	g.write("a.go", "safe\n")
	g.commit("base")
	if err := os.Symlink("a.go", filepath.Join(g.dir, "link.go")); err != nil {
		t.Fatal(err)
	}
	e := g.engine(wsConfig())
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	got, err := e.ReadFile(t.Context(), "link.go", 1, 1)
	if err != nil {
		t.Fatalf("ReadFile through in-repo symlink: %v", err)
	}
	if !reflect.DeepEqual(got, []string{"safe"}) {
		t.Errorf("ReadFile = %q, want [safe]", got)
	}
}

func TestWorkspaceUntrackedSymlinkEscapeExcluded(t *testing.T) {
	g := newRepo(t)
	g.write("base.go", "x\n")
	g.commit("base")
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("secret\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(g.dir, "evil.go")); err != nil {
		t.Fatal(err)
	}

	set, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	for _, f := range set.Files {
		if f.Path == "evil.go" {
			t.Errorf("escaping symlink must not appear in Files: %+v", f)
		}
	}
	if len(set.Excluded) != 1 || set.Excluded[0].Path != "evil.go" || set.Excluded[0].Reason != "unreadable path" {
		t.Fatalf("Excluded = %+v, want evil.go unreadable path", set.Excluded)
	}
}
