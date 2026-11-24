package manifest

import (
	"os"
	"path/filepath"
	"testing"
)

const validManifest = `{
  "version": 1,
  "tools": {
    "prettier": { "path": "node_modules/.bin/prettier" },
    "eslint": { "path": "node_modules/.bin/eslint" },
    "gofmt": { "path": "gofmt", "pathTool": true }
  },
  "classes": [
    {
      "name": "code-text",
      "extensions": ["ts", "md", "json"],
      "format": { "tool": "prettier", "write": ["--write"], "check": ["--check"] },
      "lint": [{ "tool": "eslint", "fix": ["--fix"], "check": [] }]
    },
    {
      "name": "sql",
      "extensions": ["sql"],
      "dialectSuffixRegex": "\\.([^.]+)\\.sql$",
      "lint": [{ "tool": "eslint" }]
    },
    {
      "name": "go",
      "extensions": ["go"],
      "format": { "tool": "gofmt", "write": ["-w"], "check": ["-l"] }
    }
  ]
}`

func writeRoot(t *testing.T, content string) string {
	t.Helper()
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, FileName), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	return root
}

func TestLoadParsesAndIndexes(t *testing.T) {
	m, err := Load(writeRoot(t, validManifest))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	if m.ByName("code-text") == nil {
		t.Fatal("class code-text not indexed")
	}
	if m.ByName("nope") != nil {
		t.Fatal("unknown class returned non-nil")
	}
}

func TestDialectExtractsCaptureGroup(t *testing.T) {
	m, err := Load(writeRoot(t, validManifest))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	sql := m.ByName("sql")
	if sql == nil {
		t.Fatal("class sql missing")
	}
	if got := sql.Dialect("migrate.sqlite.sql"); got != "sqlite" {
		t.Fatalf("dialect = %q, want sqlite", got)
	}
	if got := sql.Dialect("migrate.sql"); got != "" {
		t.Fatalf("bare file dialect = %q, want empty", got)
	}
}

func TestESLintLintableExtensionsDerivesFromLintLists(t *testing.T) {
	m, err := Load(writeRoot(t, validManifest))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	got := m.ESLintLintableExtensions()
	want := []string{"ts", "md", "json", "sql"}
	if len(got) != len(want) {
		t.Fatalf("extensions = %v, want %v", got, want)
	}
	for i, ext := range want {
		if got[i] != ext {
			t.Fatalf("extensions[%d] = %q, want %q", i, got[i], ext)
		}
	}
}

func TestLoadRejectsUnknownTool(t *testing.T) {
	broken := `{
  "version": 1,
  "tools": {},
  "classes": [{ "name": "x", "extensions": ["ts"], "lint": [{ "tool": "eslint" }] }]
}`
	if _, err := Load(writeRoot(t, broken)); err == nil {
		t.Fatal("expected error for tool missing from tools map")
	}
}

func TestLoadRejectsDuplicateClass(t *testing.T) {
	broken := `{
  "version": 1,
  "tools": { "eslint": { "path": "eslint" } },
  "classes": [
    { "name": "x", "extensions": ["ts"], "lint": [{ "tool": "eslint" }] },
    { "name": "x", "extensions": ["js"], "lint": [{ "tool": "eslint" }] }
  ]
}`
	if _, err := Load(writeRoot(t, broken)); err == nil {
		t.Fatal("expected error for duplicate class")
	}
}

func TestLoadRejectsDialectRegexWithoutCaptureGroup(t *testing.T) {
	broken := `{
  "version": 1,
  "tools": { "eslint": { "path": "eslint" } },
  "classes": [
    { "name": "sql", "extensions": ["sql"], "dialectSuffixRegex": "\\.sql$", "lint": [{ "tool": "eslint" }] }
  ]
}`
	if _, err := Load(writeRoot(t, broken)); err == nil {
		t.Fatal("expected error for dialect regex without capture group")
	}
}

func TestLoadRejectsBadVersion(t *testing.T) {
	broken := `{
  "version": 99,
  "tools": {},
  "classes": [{ "name": "x", "extensions": ["ts"], "lint": [{ "tool": "eslint" }] }]
}`
	if _, err := Load(writeRoot(t, broken)); err == nil {
		t.Fatal("expected error for unsupported version")
	}
}
