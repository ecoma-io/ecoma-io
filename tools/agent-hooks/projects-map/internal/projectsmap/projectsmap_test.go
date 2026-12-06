// Suite quét project.json của hook bản đồ workspace: fixture dựng cây thư
// mục thật để kiểm tra giới hạn project và thứ tự output.
package projectsmap_test

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/projects-map/internal/projectsmap"
)

// writeProject tạo project.json với name và metadata.description.
func writeProject(t *testing.T, root, dir, name, description string) {
	t.Helper()
	manifest := `{"name":` + quote(name) + `,"metadata":{"description":` + quote(description) + `}}`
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

func quote(value string) string {
	return `"` + strings.NewReplacer(`\`, `\\`, `"`, `\"`).Replace(value) + `"`
}

func TestScanFindsProjectsAndStopsAtProjectBoundaries(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, ".", "workspace", "Root workspace project.")
	writeProject(t, root, "apps/demo/web", "apps-demo-web", "Demo web application.")
	writeProject(t, root, "libs/engineering/process", "libs-engineering-process", "")
	writeProject(t, root, "tools/cli/thing", "thing-cli", "Thing CLI.")

	projects, err := projectsmap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}

	want := []projectsmap.Project{
		{Name: "workspace", Root: ".", Description: "Root workspace project."},
		{Name: "apps-demo-web", Root: "apps/demo/web", Description: "Demo web application."},
		{Name: "libs-engineering-process", Root: "libs/engineering/process", Description: ""},
		{Name: "thing-cli", Root: "tools/cli/thing", Description: "Thing CLI."},
	}
	if !reflect.DeepEqual(projects, want) {
		t.Fatalf("projects = %+v, want %+v", projects, want)
	}
}

func TestScanWalksDotDirectoriesButSkipsIgnoredDirs(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, ".agents", "agents", "Agent configuration source of truth.")
	writeProject(t, root, "node_modules/pkg/a", "should-not-appear", "")
	writeProject(t, root, "dist/generated", "should-not-appear", "")
	writeProject(t, root, "out-tsc/generated", "should-not-appear", "")
	writeProject(t, root, "coverage/generated", "should-not-appear", "")
	writeProject(t, root, ".git/internal", "should-not-appear", "")
	writeProject(t, root, ".nx/workspace", "should-not-appear", "")

	projects, err := projectsmap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}

	if len(projects) != 1 || projects[0].Name != "agents" {
		t.Fatalf("projects = %+v, want only agents", projects)
	}
}

func TestScanSkipsNestedManifestsInsideProjectDirs(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, "outer", "outer-project", "")
	writeProject(t, root, "outer/nested", "nested-project", "")

	projects, err := projectsmap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(projects) != 1 || projects[0].Name != "outer-project" {
		t.Fatalf("projects = %+v, want only outer-project (projects do not nest)", projects)
	}
}

func TestScanRootProjectCoexistsWithSubprojects(t *testing.T) {
	root := t.TempDir()
	writeProject(t, root, ".", "workspace", "Root.")
	writeProject(t, root, "apps/web", "web", "")

	projects, err := projectsmap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(projects) != 2 {
		t.Fatalf("projects = %+v, want 2 (root always descends)", projects)
	}
}

func TestScanReturnsErrorForMalformedManifest(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "broken/project.json", "not json")

	if _, err := projectsmap.Scan(root); err == nil {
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

	if _, err := projectsmap.Scan(root); err == nil {
		t.Fatal("err = nil, want read error")
	}
}

func TestRenderLinesPreservesInputOrderAndFormatsLines(t *testing.T) {
	lines := projectsmap.RenderLines([]projectsmap.Project{
		{Name: "tools-cli-thing", Root: "tools/cli/thing", Description: "Thing CLI."},
		{Name: "libs-engineering-process", Root: "libs/engineering/process", Description: ""},
	})

	want := []string{
		"tools-cli-thing (tools/cli/thing): Thing CLI.",
		"libs-engineering-process (libs/engineering/process):",
	}
	if !reflect.DeepEqual(lines, want) {
		t.Fatalf("lines = %q, want %q", lines, want)
	}
}

func TestRenderLinesReturnsEmptyForNoProjects(t *testing.T) {
	if lines := projectsmap.RenderLines(nil); len(lines) != 0 {
		t.Fatalf("lines = %q, want empty", lines)
	}
}

func TestRenderLinesRootProjectUsesDotRoot(t *testing.T) {
	lines := projectsmap.RenderLines([]projectsmap.Project{{Name: "workspace", Root: ".", Description: "Root."}})
	if !reflect.DeepEqual(lines, []string{"workspace (.): Root."}) {
		t.Fatalf("lines = %q", lines)
	}
}

func TestSortByFirstCommitPutsRootFirstThenDatesAscending(t *testing.T) {
	projects := []projectsmap.Project{
		{Name: "newest", Root: "apps/newest"},
		{Name: "workspace", Root: "."},
		{Name: "oldest", Root: "libs/oldest"},
	}
	// Root cố tình không có entry date: root-first đứng trước tra cứu date.
	projectsmap.SortByFirstCommit(projects, map[string]int64{
		"libs/oldest": 100,
		"apps/newest": 200,
	})

	want := []projectsmap.Project{
		{Name: "workspace", Root: "."},
		{Name: "oldest", Root: "libs/oldest"},
		{Name: "newest", Root: "apps/newest"},
	}
	if !reflect.DeepEqual(projects, want) {
		t.Fatalf("projects = %+v, want %+v", projects, want)
	}
}

func TestSortByFirstCommitBreaksDateTiesByName(t *testing.T) {
	projects := []projectsmap.Project{
		{Name: "charlie", Root: "c"},
		{Name: "alpha", Root: "a"},
		{Name: "bravo", Root: "b"},
	}
	projectsmap.SortByFirstCommit(projects, map[string]int64{"a": 1, "b": 1, "c": 1})

	want := []projectsmap.Project{
		{Name: "alpha", Root: "a"},
		{Name: "bravo", Root: "b"},
		{Name: "charlie", Root: "c"},
	}
	if !reflect.DeepEqual(projects, want) {
		t.Fatalf("projects = %+v, want %+v", projects, want)
	}
}

func TestSortByFirstCommitPutsUndatedProjectsLastByName(t *testing.T) {
	projects := []projectsmap.Project{
		{Name: "zulu", Root: "z"},
		{Name: "dated", Root: "d"},
		{Name: "alpha", Root: "a"},
	}
	projectsmap.SortByFirstCommit(projects, map[string]int64{"d": 1})

	want := []projectsmap.Project{
		{Name: "dated", Root: "d"},
		{Name: "alpha", Root: "a"},
		{Name: "zulu", Root: "z"},
	}
	if !reflect.DeepEqual(projects, want) {
		t.Fatalf("projects = %+v, want %+v", projects, want)
	}
}

func TestSortByFirstCommitWithoutAnyDateFallsBackToNameOrder(t *testing.T) {
	projects := []projectsmap.Project{
		{Name: "zulu", Root: "z"},
		{Name: "workspace", Root: "."},
		{Name: "alpha", Root: "a"},
	}
	projectsmap.SortByFirstCommit(projects, nil)

	want := []projectsmap.Project{
		{Name: "workspace", Root: "."},
		{Name: "alpha", Root: "a"},
		{Name: "zulu", Root: "z"},
	}
	if !reflect.DeepEqual(projects, want) {
		t.Fatalf("projects = %+v, want %+v", projects, want)
	}
}
