package root_test

import (
	"os"
	"path/filepath"
	"testing"

	"ecoma.io/tools/agent-hooks/lint/internal/root"
)

func TestResolveWalksUpToDirectoryContainingNxJson(t *testing.T) {
	workspace := t.TempDir()
	if err := os.WriteFile(filepath.Join(workspace, "nx.json"), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	nested := filepath.Join(workspace, "tools", "cli", "thing")
	if err := os.MkdirAll(nested, 0o750); err != nil {
		t.Fatal(err)
	}

	if got := root.Resolve(nested); got != workspace {
		t.Fatalf("root = %q, want %q", got, workspace)
	}
}

func TestResolveReturnsStartWhenNoNxJsonFound(t *testing.T) {
	outside := t.TempDir()
	nested := filepath.Join(outside, "deep", "deeper")
	if err := os.MkdirAll(nested, 0o750); err != nil {
		t.Fatal(err)
	}

	if got := root.Resolve(nested); got != nested {
		t.Fatalf("root = %q, want %q (start unchanged)", got, nested)
	}
}
