package ownership

import (
	"reflect"
	"testing"
)

func TestAttributeAssignsNearestProjectRoot(t *testing.T) {
	res := Attribute([]string{
		"project.json",
		"apps/a/project.json",
		"apps/a/src/main.ts",
		"apps/a/README.md",
		"libs/b/project.json",
		"libs/b/src/main.ts",
	})

	got := res.FilesByRoot["apps/a"]
	if !reflect.DeepEqual(got, []string{"apps/a/README.md", "apps/a/project.json", "apps/a/src/main.ts"}) {
		t.Fatalf("apps/a files = %v", got)
	}
	if !reflect.DeepEqual(res.FilesByRoot["libs/b"], []string{"libs/b/project.json", "libs/b/src/main.ts"}) {
		t.Fatalf("libs/b files = %v", res.FilesByRoot["libs/b"])
	}
	if !res.HasRoot {
		t.Fatal("root project.json present, HasRoot = false")
	}
}

func TestAttributeUnclaimedFilesGoToRootProject(t *testing.T) {
	res := Attribute([]string{
		"project.json",
		"apps/a/project.json",
		"README.md",
		"toolchain.yaml",
	})

	got := res.FilesByRoot["."]
	// project.json ở root cũng thuộc root project — dir của nó là ".".
	if !reflect.DeepEqual(got, []string{"README.md", "project.json", "toolchain.yaml"}) {
		t.Fatalf("root files = %v, want unclaimed files + its own project.json", got)
	}
	if files := res.FilesByRoot["apps/a"]; !reflect.DeepEqual(files, []string{"apps/a/project.json"}) {
		t.Fatalf("apps/a files = %v, want only its own project.json", files)
	}
}

func TestAttributeSkipsUnclaimedWithoutRootProject(t *testing.T) {
	res := Attribute([]string{
		"apps/a/project.json",
		"apps/a/src/main.ts",
		"README.md",
	})

	if res.HasRoot {
		t.Fatal("no root project.json, HasRoot = true")
	}
	if _, ok := res.FilesByRoot["."]; ok {
		t.Fatalf("unclaimed files must be dropped, got %v", res.FilesByRoot["."])
	}
	if len(res.FilesByRoot["apps/a"]) != 2 {
		t.Fatalf("apps/a files = %v", res.FilesByRoot["apps/a"])
	}
}

func TestAttributeNestedProjectRootsTakeNearest(t *testing.T) {
	res := Attribute([]string{
		"tools/project.json",
		"tools/cli/devtools/project.json",
		"tools/cli/devtools/main.go",
		"tools/plugins/nx/lint/project.json",
		"tools/plugins/nx/lint/src/plugin.ts",
	})

	if got := res.FilesByRoot["tools/cli/devtools"]; !reflect.DeepEqual(got, []string{"tools/cli/devtools/main.go", "tools/cli/devtools/project.json"}) {
		t.Fatalf("devtools files = %v", got)
	}
	if got := res.FilesByRoot["tools"]; !reflect.DeepEqual(got, []string{"tools/project.json"}) {
		t.Fatalf("tools files = %v, want only its own project.json", got)
	}
}

func TestKnownListsRootAndSortedProjectRoots(t *testing.T) {
	res := Attribute([]string{
		"project.json",
		"apps/a/project.json",
		"README.md",
	})

	got := res.Known()
	if !reflect.DeepEqual(got, []string{".", "apps/a"}) {
		t.Fatalf("Known = %v", got)
	}
}

func TestKnownWithoutRootProject(t *testing.T) {
	res := Attribute([]string{"apps/a/project.json", "README.md"})
	got := res.Known()
	if !reflect.DeepEqual(got, []string{"apps/a"}) {
		t.Fatalf("Known = %v", got)
	}
}
