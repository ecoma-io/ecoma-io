package ownership

import (
	"os"
	"path/filepath"
	"testing"
)

func writeProjectManifest(t *testing.T, dir, content string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o750); err != nil {
		t.Fatalf("mkdir %s: %v", dir, err)
	}
	if err := os.WriteFile(filepath.Join(dir, "project.json"), []byte(content), 0o600); err != nil {
		t.Fatalf("write project.json: %v", err)
	}
}

func TestProjectNameReadsDeclaredName(t *testing.T) {
	root := t.TempDir()
	writeProjectManifest(t, filepath.Join(root, "apps", "webs", "console-site"), `{"name": "console-site"}`)

	got := ProjectName(root, filepath.ToSlash(filepath.Join("apps", "webs", "console-site")))
	if got != "console-site" {
		t.Fatalf("ProjectName = %q, want console-site", got)
	}
}

func TestProjectNameFallsBackToDirectoryBase(t *testing.T) {
	root := t.TempDir()
	writeProjectManifest(t, filepath.Join(root, "apps", "webs", "home-site"), `{"description": "unnamed"}`)

	got := ProjectName(root, filepath.ToSlash(filepath.Join("apps", "webs", "home-site")))
	if got != "home-site" {
		t.Fatalf("ProjectName = %q, want home-site", got)
	}
}

func TestProjectNameHandlesMissingManifest(t *testing.T) {
	root := t.TempDir()

	got := ProjectName(root, filepath.ToSlash(filepath.Join("libs", "ui")))
	if got != "ui" {
		t.Fatalf("ProjectName = %q, want ui", got)
	}
}

func TestHasManifestRequiresWorkingTreeManifest(t *testing.T) {
	root := t.TempDir()
	writeProjectManifest(t, root, `{"name": "workspace"}`)
	writeProjectManifest(t, filepath.Join(root, "apps", "webs", "console-site"), `{"name": "console-site"}`)

	if !HasManifest(root, ".") {
		t.Fatal("root manifest present, HasManifest = false")
	}
	if !HasManifest(root, filepath.ToSlash(filepath.Join("apps", "webs", "console-site"))) {
		t.Fatal("manifest present, HasManifest = false")
	}
	if HasManifest(root, filepath.ToSlash(filepath.Join("apps", "webs", "renamed-away"))) {
		t.Fatal("manifest absent, HasManifest = true")
	}
}

func TestProjectNameStripsNpmScope(t *testing.T) {
	root := t.TempDir()
	writeProjectManifest(t, filepath.Join(root, "libs", "scoped"), `{"name": "@workspace/scoped"}`)

	got := ProjectName(root, filepath.ToSlash(filepath.Join("libs", "scoped")))
	if got != "scoped" {
		t.Fatalf("ProjectName = %q, want scoped", got)
	}
}

func TestProjectNameRootUsesWorkspaceBase(t *testing.T) {
	root := filepath.Join(t.TempDir(), "ecoma-io")
	if err := os.MkdirAll(root, 0o750); err != nil {
		t.Fatalf("mkdir %s: %v", root, err)
	}
	writeProjectManifest(t, root, `{"name": "workspace"}`)

	got := ProjectName(root, ".")
	if got != "workspace" {
		t.Fatalf("ProjectName = %q, want workspace", got)
	}

	unnamed := filepath.Join(t.TempDir(), "my-repo")
	if err := os.MkdirAll(unnamed, 0o750); err != nil {
		t.Fatalf("mkdir %s: %v", unnamed, err)
	}

	if got := ProjectName(unnamed, "."); got != "my-repo" {
		t.Fatalf("ProjectName = %q, want my-repo", got)
	}
}
