package diff_test

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
)

func commitConfig(commit string) config.Config {
	return config.Config{Mode: "commit", Commit: commit, DiffContext: 3}
}

func rangeConfig(from, to string) config.Config {
	return config.Config{Mode: "range", From: from, To: to, DiffContext: 3}
}

func TestCommitRegular(t *testing.T) {
	g := newRepo(t)
	g.write("a.go", "one\n")
	c1 := g.commit("first")
	g.write("a.go", "one\ntwo\n")
	c2 := g.commit("second")

	e := g.engine(commitConfig(c2))
	set, err := e.Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	fd := findFile(t, set.Files, "a.go")
	if fd.Status != "modified" || len(fd.Hunks) != 1 {
		t.Errorf("a.go = %+v", fd)
	}
	if !reflect.DeepEqual(fd.NewContent, []string{"one", "two"}) {
		t.Errorf("a.go NewContent = %q", fd.NewContent)
	}
	sealer := e.(diff.Sealer)
	if sealer.SealedCommit() != c2 {
		t.Errorf("sealedCommit = %q, want %q", sealer.SealedCommit(), c2)
	}
	if sealer.FirstParent() != c1 {
		t.Errorf("firstParent = %q, want %q", sealer.FirstParent(), c1)
	}
}

func TestCommitRootHasNoParent(t *testing.T) {
	g := newRepo(t)
	g.write("a.go", "one\n")
	c1 := g.commit("first")
	e := g.engine(commitConfig(c1))
	set, err := e.Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if got := e.(diff.Sealer).FirstParent(); got != "" {
		t.Errorf("firstParent = %q, want empty for root commit", got)
	}
	// root commit: diff với cây rỗng, mọi dòng là thêm.
	fd := findFile(t, set.Files, "a.go")
	if fd.Status != "added" || len(fd.Hunks) != 1 {
		t.Errorf("a.go = %+v, want added", fd)
	}
}

func TestCommitMergeFirstParent(t *testing.T) {
	g := newRepo(t)
	g.write("f.txt", "base\n")
	g.write("m.txt", "m\n")
	g.commit("main base")
	g.git("checkout", "-qb", "feat")
	g.write("f.txt", "feat\n")
	g.write("n.txt", "new\n")
	g.commit("feat work")
	g.git("checkout", "-q", "main")
	g.write("m.txt", "m-main\n")
	g.commit("main work")
	g.git("merge", "--no-ff", "--no-edit", "-q", "-m", "merge feat", "feat")

	// dùng tên nhánh để đồng thời tập seal ref
	e := g.engine(commitConfig("main"))
	set, err := e.Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	// diff first-parent: chỉ chứa thay đổi từ nhánh feat, không có m.txt.
	f := findFile(t, set.Files, "f.txt")
	if f.Status != "modified" || len(f.Hunks) != 1 {
		t.Fatalf("f.txt = %+v", f)
	}
	found := false
	for _, ln := range f.Hunks[0].Lines {
		if ln.Kind == '+' && ln.Text == "feat" {
			found = true
		}
	}
	if !found {
		t.Errorf("f.txt hunk missing +feat: %+v", f.Hunks[0].Lines)
	}
	if !reflect.DeepEqual(f.NewContent, []string{"feat"}) {
		t.Errorf("f.txt NewContent = %q", f.NewContent)
	}
	findFile(t, set.Files, "n.txt")
	for _, fd := range set.Files {
		if fd.Path == "m.txt" {
			t.Errorf("m.txt must not appear in first-parent merge diff: %+v", fd)
		}
	}
}

func TestCommitSealAfterBranchMoved(t *testing.T) {
	g := newRepo(t)
	g.write("w.go", "v1\n")
	g.commit("first")
	e := g.engine(commitConfig("main"))
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	// di chuyển nhánh sang commit mới; ReadFile vẫn phải đọc bản cũ.
	g.write("w.go", "v2\n")
	g.commit("second")

	got, err := e.ReadFile(t.Context(), "w.go", 1, 1)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if !reflect.DeepEqual(got, []string{"v1"}) {
		t.Errorf("ReadFile after branch moved = %q, want [v1]", got)
	}
}

func TestRangeMergeBase(t *testing.T) {
	g := newRepo(t)
	g.write("base.txt", "b\n")
	g.commit("base")
	g.git("checkout", "-qb", "feat")
	g.write("feat.txt", "f\n")
	g.commit("feat work")
	g.git("checkout", "-q", "main")
	g.write("main.txt", "m\n")
	g.commit("main work")

	e := g.engine(rangeConfig("main", "feat"))
	set, err := e.Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(set.Files) != 1 {
		t.Fatalf("want only feat.txt, got %+v", set.Files)
	}
	fd := findFile(t, set.Files, "feat.txt")
	if fd.Status != "added" || !reflect.DeepEqual(fd.NewContent, []string{"f"}) {
		t.Errorf("feat.txt = %+v", fd)
	}
}

func TestRangeToDefaultsHEAD(t *testing.T) {
	g := newRepo(t)
	g.write("base.txt", "b\n")
	g.commit("base")
	g.git("checkout", "-qb", "feat")
	g.write("feat.txt", "f\n")
	g.commit("feat work")
	g.git("checkout", "-q", "main")
	g.write("main.txt", "m\n")
	g.commit("main work")

	e := g.engine(rangeConfig("feat", ""))
	set, err := e.Load(t.Context())
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if len(set.Files) != 1 {
		t.Fatalf("want only main.txt, got %+v", set.Files)
	}
	if fd := findFile(t, set.Files, "main.txt"); fd.Status != "added" {
		t.Errorf("main.txt status = %q", fd.Status)
	}
}

func TestRangeNoMergeBase(t *testing.T) {
	g := newRepo(t)
	g.git("commit", "--allow-empty", "-q", "-m", "root main")
	g.git("checkout", "-q", "--orphan", "other")
	g.git("commit", "--allow-empty", "-q", "-m", "root other")
	g.git("checkout", "-q", "main")

	_, err := g.engine(rangeConfig("main", "other")).Load(t.Context())
	if err == nil || err.Error() != "no merge base" {
		t.Fatalf("Load = %v, want no merge base", err)
	}
}

func TestRangeReadFileSealed(t *testing.T) {
	g := newRepo(t)
	g.write("base.txt", "b\n")
	g.commit("base")
	g.git("checkout", "-qb", "feat")
	g.write("sealed.txt", "kept\n")
	g.commit("feat work")
	g.git("checkout", "-q", "main")

	e := g.engine(rangeConfig("main", "feat"))
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	// xoá cả nhánh lẫn file trên đĩa; ReadFile vẫn đọc từ SHA đã seal.
	g.git("branch", "-D", "feat")
	if err := os.Remove(filepath.Join(g.dir, "sealed.txt")); err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	got, err := e.ReadFile(t.Context(), "sealed.txt", 1, 1)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if !reflect.DeepEqual(got, []string{"kept"}) {
		t.Errorf("ReadFile = %q, want [kept]", got)
	}
}

func TestRangeReadFileRangeCheck(t *testing.T) {
	g := newRepo(t)
	g.write("base.txt", "b\n")
	g.commit("base")
	g.git("checkout", "-qb", "feat")
	g.write("r.txt", "l1\nl2\n")
	g.commit("feat work")
	g.git("checkout", "-q", "main")

	e := g.engine(rangeConfig("main", "feat"))
	if _, err := e.Load(t.Context()); err != nil {
		t.Fatalf("Load: %v", err)
	}
	if _, err := e.ReadFile(t.Context(), "r.txt", 1, 3); err == nil {
		t.Error("ReadFile(1,3) on 2-line file: want error")
	}
}

func TestLoadDeterminism(t *testing.T) {
	g := newRepo(t)
	g.write("a.txt", "l1\nl2\nl3\n")
	g.commit("base")
	g.write("a.txt", "l1\nX\nl3\n")
	g.write("u.go", "one\ntwo\n")

	set1, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load 1: %v", err)
	}
	set2, err := g.engine(wsConfig()).Load(t.Context())
	if err != nil {
		t.Fatalf("Load 2: %v", err)
	}
	if !reflect.DeepEqual(set1, set2) {
		t.Errorf("two Loads differ:\n%+v\n%+v", set1, set2)
	}
}

func TestNewEngineRejectsBadConfig(t *testing.T) {
	g := newRepo(t)
	g.write("a.txt", "a\n")
	g.commit("base")
	g.t.Chdir(g.dir)
	if _, err := diff.NewEngine(config.Config{Mode: "bogus"}); err == nil {
		t.Error("NewEngine with bogus mode: want error")
	}
	if _, err := diff.NewEngine(config.Config{Mode: "workspace", DiffContext: -1}); err == nil {
		t.Error("NewEngine with negative diff context: want error")
	}
}
