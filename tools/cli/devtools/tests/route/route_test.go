package route_test

import (
	"os"
	"path/filepath"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/manifest"

	"ecoma.io/tools/cli/devtools/internal/route"
)

// fixture trả manifest mô phỏng cấu trúc lint-format.json thật: class glob
// (dockerfile, actions) trước, class extension sau.
func fixture(t *testing.T) *manifest.Manifest {
	t.Helper()
	const config = `{
  "version": 1,
  "tools": {
    "prettier": { "path": "node_modules/.bin/prettier" },
    "eslint": { "path": "node_modules/.bin/eslint" },
    "shfmt": { "path": ".toolchains/shfmt" },
    "sqlfluff": { "path": ".toolchains/sqlfluff" },
    "hadolint": { "path": ".toolchains/hadolint" },
    "zizmor": { "path": ".toolchains/zizmor" }
  },
  "classes": [
    {
      "name": "dockerfile",
      "fileGlobs": ["**/Dockerfile", "**/Dockerfile.*", "**/*.dockerfile"],
      "format": { "tool": "shfmt", "write": ["-w"], "check": ["-l"] },
      "lint": [{ "tool": "hadolint" }]
    },
    {
      "name": "actions",
      "fileGlobs": [
        "**/.github/workflows/**/*.yml",
        "**/.github/workflows/**/*.yaml",
        "**/action.yml",
        "**/action.yaml"
      ],
      "lint": [{ "tool": "zizmor" }]
    },
    {
      "name": "code-text",
      "extensions": ["ts", "yml", "yaml"],
      "format": { "tool": "prettier", "write": ["--write"], "check": ["--check"] },
      "lint": [{ "tool": "eslint", "fix": ["--fix"], "check": [] }]
    },
    {
      "name": "sql",
      "extensions": ["sql"],
      "dialectSuffixRegex": "\\.([^.]+)\\.sql$",
      "format": { "tool": "sqlfluff", "write": ["format"], "check": ["format", "--check"], "dialectArg": "--dialect" }
    }
  ]
}`
	root := t.TempDir()
	return writeManifest(t, root, config)
}

func writeManifest(t *testing.T, root, config string) *manifest.Manifest {
	t.Helper()
	if err := os.WriteFile(filepath.Join(root, manifest.FileName), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	m, err := manifest.Load(root)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	return m
}

func groupOf(t *testing.T, groups []route.Group, class string) route.Group {
	t.Helper()
	for _, g := range groups {
		if g.Class == class {
			return g
		}
	}
	t.Fatalf("no group for class %q", class)
	return route.Group{}
}

func TestGlobClassBeatsExtensionClass(t *testing.T) {
	m := fixture(t)
	groups, err := route.Route(m, []string{"Dockerfile.ci", "lib/dockerfile.ts"})
	if err != nil {
		t.Fatalf("Route: %v", err)
	}
	docker := groupOf(t, groups, "dockerfile")
	if len(docker.Files) != 1 || docker.Files[0] != "Dockerfile.ci" {
		t.Fatalf("dockerfile group = %v, want [Dockerfile.ci]", docker.Files)
	}
	code := groupOf(t, groups, "code-text")
	// `dockerfile.ts` lowercase không khớp `Dockerfile.*` case-sensitive nên
	// về code-text — loại nghệ exclude `dockerfile*.ts` của lefthook.
	if len(code.Files) != 1 || code.Files[0] != "lib/dockerfile.ts" {
		t.Fatalf("code-text group = %v, want [lib/dockerfile.ts]", code.Files)
	}
}

func TestActionsGlobMatchesNestedWorkflows(t *testing.T) {
	m := fixture(t)
	groups, err := route.Route(m, []string{
		".github/workflows/ci.yml",
		".github/workflows/nested/deep.yaml",
		"libs/x/action.yml",
		"plain.yml",
	})
	if err != nil {
		t.Fatalf("Route: %v", err)
	}
	actions := groupOf(t, groups, "actions")
	if len(actions.Files) != 3 {
		t.Fatalf("actions group = %v, want 3 workflow files", actions.Files)
	}
	code := groupOf(t, groups, "code-text")
	if len(code.Files) != 1 || code.Files[0] != "plain.yml" {
		t.Fatalf("code-text group = %v, want [plain.yml]", code.Files)
	}
}

func TestSQLGroupsByDialectAndKeepsBare(t *testing.T) {
	m := fixture(t)
	groups, err := route.Route(m, []string{"a/migrate.postgres.sql", "b/seed.sqlite.sql", "bare.sql"})
	if err != nil {
		t.Fatalf("Route: %v", err)
	}
	sql := groupOf(t, groups, "sql")
	if got := sql.ByDialect["postgres"]; len(got) != 1 || got[0] != "a/migrate.postgres.sql" {
		t.Fatalf("postgres group = %v", got)
	}
	if got := sql.ByDialect["sqlite"]; len(got) != 1 || got[0] != "b/seed.sqlite.sql" {
		t.Fatalf("sqlite group = %v", got)
	}
	if len(sql.BareDialect) != 1 || sql.BareDialect[0] != "bare.sql" {
		t.Fatalf("bare = %v", sql.BareDialect)
	}
}

func TestUnmatchedFileIsIgnored(t *testing.T) {
	m := fixture(t)
	groups, err := route.Route(m, []string{"logo.png", "Makefile"})
	if err != nil {
		t.Fatalf("Route: %v", err)
	}
	if len(groups) != 0 {
		t.Fatalf("groups = %v, want empty", groups)
	}
}

func TestResultOrderFollowsManifestPrecedence(t *testing.T) {
	m := fixture(t)
	groups, err := route.Route(m, []string{".github/workflows/ci.yml", "Dockerfile", "x.ts"})
	if err != nil {
		t.Fatalf("Route: %v", err)
	}
	want := []string{"dockerfile", "actions", "code-text"}
	if len(groups) != len(want) {
		t.Fatalf("groups = %d, want %d", len(groups), len(want))
	}
	for i, class := range want {
		if groups[i].Class != class {
			t.Fatalf("groups[%d] = %q, want %q", i, groups[i].Class, class)
		}
	}
}
