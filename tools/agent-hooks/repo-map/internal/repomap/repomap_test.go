// Suite dựng cây thư mục của hook repo-map: fixture dựng cây thư mục thật để
// kiểm tra giới hạn project, hình dạng cây và thứ tự output tất định.
package repomap_test

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"unicode/utf8"

	"ecoma.io/tools/agent-hooks/repo-map/internal/repomap"
)

func writeProject(t *testing.T, root, dir, description string) {
	t.Helper()
	manifest := `{"metadata":{"description":` + quote(description) + `}}`
	writeFile(t, root, filepath.Join(dir, "project.json"), manifest)
}

func writeFile(t *testing.T, root, name, content string) {
	t.Helper()
	absolute := filepath.Join(root, name)
	if err := os.MkdirAll(filepath.Dir(absolute), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func mkdir(t *testing.T, root, name string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(root, name), 0o750); err != nil {
		t.Fatal(err)
	}
}

func mustScanRender(t *testing.T, root string) []string {
	t.Helper()
	tree, err := repomap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}
	return repomap.RenderLines(tree)
}

func quote(value string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(value) + `"`
}

func TestScanBuildsTreeAndStopsAtProjectBoundaries(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, ".", "Root workspace project.")
	mkdir(t, root, "apps/webs/demo/src")
	writeProject(t, root, "apps/webs/demo", "Demo web application.")
	writeProject(t, root, "tools/cli/thing", "Thing CLI.")
	mkdir(t, root, "tools/cli/thing/internal")

	want := []string{
		"- ./: Root workspace project.",
		"  - apps/",
		"    - webs/",
		"      - demo/: Demo web application.",
		"  - tools/",
		"    - cli/",
		"      - thing/: Thing CLI.",
	}
	if got := mustScanRender(t, root); !reflect.DeepEqual(got, want) {
		t.Fatalf("lines = %q, want %q", got, want)
	}
}

func TestScanWalksDotDirectoriesButSkipsIgnoredDirs(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, ".agents", "Agent configuration source of truth.")
	mkdir(t, root, "node_modules/pkg/a")
	mkdir(t, root, "dist/generated")
	mkdir(t, root, "out-tsc/generated")
	mkdir(t, root, "coverage/generated")
	mkdir(t, root, ".git/internal")
	mkdir(t, root, ".nx/workspace")
	mkdir(t, root, ".claude/skills/ship")
	mkdir(t, root, ".opencode/plugins")

	want := []string{"- ./", "  - .agents/: Agent configuration source of truth."}
	if got := mustScanRender(t, root); !reflect.DeepEqual(got, want) {
		t.Fatalf("lines = %q, want only the .agents project", got)
	}
}

func TestScanSkipsNestedManifestsInsideProjectDirs(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, "outer", "Outer project.")
	writeProject(t, root, "outer/nested", "Nested project.")

	want := []string{"- ./", "  - outer/: Outer project."}
	if got := mustScanRender(t, root); !reflect.DeepEqual(got, want) {
		t.Fatalf("lines = %q, want only outer (projects do not nest)", got)
	}
}

func TestScanRootProjectCoexistsWithSubprojects(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, ".", "Root.")
	writeProject(t, root, "apps/web", "")

	want := []string{"- ./: Root.", "  - apps/", "    - web/"}
	if got := mustScanRender(t, root); !reflect.DeepEqual(got, want) {
		t.Fatalf("lines = %q, want the root project descended through", got)
	}
}

func TestScanReturnsErrorForMalformedManifest(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "broken/project.json", "not json")

	if _, err := repomap.Scan(root); err == nil {
		t.Fatal("err = nil, want parse error naming the file")
	} else if !strings.Contains(err.Error(), filepath.Join("broken", "project.json")) {
		t.Fatalf("err = %v, want it to name the manifest path", err)
	}
}

func TestScanReturnsErrorForUnreadableDirectory(t *testing.T) {
	root := t.TempDir()
	closed := filepath.Join(root, "closed")
	if err := os.Mkdir(closed, 0o000); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(closed, 0o600) }()

	if _, err := repomap.Scan(root); err == nil {
		t.Fatal("err = nil, want read error")
	}
}

func TestRenderLinesFormatsTreeWithIndentationAndDescriptions(t *testing.T) {
	tree := &repomap.Dir{
		Rel:         ".",
		Description: "Root.",
		Children: []*repomap.Dir{
			{
				Rel: "libs",
				Children: []*repomap.Dir{
					{Rel: "web", Description: "Web UI library."},
					{Rel: "core"},
				},
			},
		},
	}

	want := []string{
		"- ./: Root.",
		"  - libs/",
		"    - web/: Web UI library.",
		"    - core/",
	}
	if got := repomap.RenderLines(tree); !reflect.DeepEqual(got, want) {
		t.Fatalf("lines = %q, want %q", got, want)
	}
}

func TestRenderLinesPreservesChildOrderFromScan(t *testing.T) {
	tree := &repomap.Dir{
		Rel: ".",
		Children: []*repomap.Dir{
			{Rel: "zeta"},
			{Rel: "alpha"},
		},
	}

	want := []string{"- ./", "  - zeta/", "  - alpha/"}
	if got := repomap.RenderLines(tree); !reflect.DeepEqual(got, want) {
		t.Fatalf("lines = %q, want %q (order is the Scan contract)", got, want)
	}
}

func TestRenderLinesTruncatesLongDescriptionsToTheBudget(t *testing.T) {
	long := strings.Repeat("a", 100)
	tree := &repomap.Dir{
		Rel:         "web",
		Description: long,
	}

	got := repomap.RenderLines(tree)
	want := "- web/: " + strings.Repeat("a", 61) + "..."
	if len(got) != 1 || got[0] != want {
		t.Fatalf("lines = %q, want %q", got, want)
	}
}

func TestRenderLinesKeepsDescriptionsAtTheBudgetBoundary(t *testing.T) {
	exact := strings.Repeat("a", 64)
	tree := &repomap.Dir{Rel: "web", Description: exact}

	got := repomap.RenderLines(tree)
	want := "- web/: " + exact
	if len(got) != 1 || got[0] != want {
		t.Fatalf("lines = %q, want %q", got, want)
	}
}

func TestRenderLinesTruncationDropsNoInvalidUTF8(t *testing.T) {
	tree := &repomap.Dir{Rel: "web", Description: strings.Repeat("a", 60) + "à" + strings.Repeat("b", 10)}

	got := repomap.RenderLines(tree)
	if len(got) != 1 || !utf8.ValidString(got[0]) || !strings.HasSuffix(got[0], "...") {
		t.Fatalf("lines = %q, want valid UTF-8 ending with the ellipsis", got)
	}
}

func TestRenderLinesBareRootWithoutDescriptionOrChildren(t *testing.T) {
	if got := repomap.RenderLines(&repomap.Dir{Rel: "."}); !reflect.DeepEqual(got, []string{"- ./"}) {
		t.Fatalf("lines = %q, want the bare root line", got)
	}
}
