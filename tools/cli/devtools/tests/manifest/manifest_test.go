package manifest_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

const validManifest = `schema_version: 3
tools:
  prettier:
    path: node_modules/.bin/prettier
  eslint:
    path: node_modules/.bin/eslint
  gofmt:
    path: gofmt
    pathTool: true
classes:
  - name: code-text
    extensions: [ts, md, json]
    format:
      tool: prettier
      write: ["--write"]
      check: ["--check"]
    lint:
      - tool: eslint
        fix: ["--fix"]
        check: []
  - name: sql
    extensions: [sql]
    dialectSuffixRegex: \.([^.]+)\.sql$
    lint:
      - tool: eslint
  - name: go
    extensions: [go]
    format:
      tool: gofmt
      write: ["-w"]
      check: ["-l"]
`

// fakeSHA là checksum hex 64 ký tự hợp lệ về shape cho fixture cài đặt.
var fakeSHA = strings.Repeat("ab", 32)

// managedToolYaml dựng manifest tối thiểu với một tool installable: kind rỗng
// = binary; assetsBody là phần thân `assets` (rỗng để bỏ hẳn mục assets);
// extraToolFields chèn thêm trường cho tool.
func managedToolYaml(kind, assetsBody, extraToolFields string) string {
	kindLine := ""
	if kind != "" {
		kindLine = "    kind: " + kind + "\n"
	}
	assetsSection := ""
	if assetsBody != "" {
		assetsSection = "    assets:\n" + assetsBody
	}
	return `schema_version: 3
tools:
  mytool:
    version: 1.0.0
    repository: https://example.com/mytool
` + kindLine + extraToolFields + assetsSection + `classes:
  - name: x
    extensions: [ts]
    format:
      tool: mytool
      write: ["-w"]
      check: ["-l"]
`
}

func managedAssets() string {
	return `      linux/x64:
        archive: raw
        sha256: ` + fakeSHA + `
        url: https://example.com/mytool-linux-x64
`
}

func managedTool() string {
	return managedToolYaml("", managedAssets(), "")
}

func writeRoot(t *testing.T, content string) string {
	t.Helper()
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, manifest.FileName), []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return root
}

func loadOK(t *testing.T, content string) *manifest.Manifest {
	t.Helper()
	m, err := manifest.Load(writeRoot(t, content))
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	return m
}

// loadErr assert Load lỗi; substr kiểm thêm thông điệp khi được truyền.
func loadErr(t *testing.T, content string, substr ...string) {
	t.Helper()
	_, err := manifest.Load(writeRoot(t, content))
	if err == nil {
		t.Fatal("Load expected error")
	}
	for _, s := range substr {
		if !strings.Contains(err.Error(), s) {
			t.Fatalf("error %v does not contain %q", err, s)
		}
	}
}

func TestLoadParsesAndIndexes(t *testing.T) {
	m := loadOK(t, validManifest)
	if m.ByName("code-text") == nil {
		t.Fatal("class code-text not indexed")
	}
	if m.ByName("nope") != nil {
		t.Fatal("unknown class returned non-nil")
	}
}

func TestDialectExtractsCaptureGroup(t *testing.T) {
	m := loadOK(t, validManifest)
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
	m := loadOK(t, validManifest)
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
	broken := `schema_version: 3
tools:
  prettier:
    path: node_modules/.bin/prettier
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
`
	loadErr(t, broken)
}

func TestLoadRejectsDuplicateClass(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
  - name: x
    extensions: [js]
    lint:
      - tool: eslint
`
	loadErr(t, broken)
}

func TestLoadRejectsDialectRegexWithoutCaptureGroup(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: sql
    extensions: [sql]
    dialectSuffixRegex: \\.sql$
    lint:
      - tool: eslint
`
	loadErr(t, broken)
}

func TestLoadRejectsBadVersion(t *testing.T) {
	broken := strings.Replace(validManifest, "schema_version: 3", "schema_version: 99", 1)
	loadErr(t, broken, "schema_version")
}

func TestLoadRejectsProjectScopeWithoutMarker(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
    lintScope:
      mode: project
`
	loadErr(t, broken)
}

func TestLoadRejectsWorkspaceScopeWithMarker(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
    lintScope:
      mode: workspace
      marker: go.mod
`
	loadErr(t, broken)
}

func TestLoadRejectsCapabilityScopeWithUnknownMode(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
        lintScope:
          mode: bogus
`
	loadErr(t, broken)
}

func TestLoadParsesCapabilityWorkspaceScope(t *testing.T) {
	valid := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
        lintScope:
          mode: workspace
`
	scope := loadOK(t, valid).ByName("x").Lint[0].LintScope
	if scope == nil || scope.Mode != "workspace" || scope.Marker != "" {
		t.Fatalf("capability lintScope = %+v, want workspace without marker", scope)
	}
}

func TestLoadRejectsFileScopeWithMarker(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
    lintScope:
      mode: file
      marker: go.mod
`
	loadErr(t, broken)
}

func TestLoadParsesCapabilityFileScope(t *testing.T) {
	valid := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: x
    extensions: [ts]
    lint:
      - tool: eslint
        lintScope:
          mode: file
`
	scope := loadOK(t, valid).ByName("x").Lint[0].LintScope
	if scope == nil || scope.Mode != "file" || scope.Marker != "" {
		t.Fatalf("capability lintScope = %+v, want file without marker", scope)
	}
}

func TestLoadRejectsFileScopeOnDialectClass(t *testing.T) {
	broken := `schema_version: 3
tools:
  eslint:
    path: eslint
classes:
  - name: sql
    extensions: [sql]
    dialectSuffixRegex: \.([^.]+)\.sql$
    lint:
      - tool: eslint
        lintScope:
          mode: file
`
	loadErr(t, broken)
}

func TestLoadDerivesPathForInstallableTool(t *testing.T) {
	m := loadOK(t, managedTool())
	tool := m.Tools["mytool"]
	if tool.Path != ".toolchains/mytool" {
		t.Fatalf("derived path %q, want .toolchains/mytool", tool.Path)
	}
}

func TestLoadRejectsVenvWithoutPackage(t *testing.T) {
	broken := managedToolYaml("venv", "", "")
	loadErr(t, broken, "package")
}

func TestLoadRejectsVenvWithAssets(t *testing.T) {
	broken := `schema_version: 3
tools:
  mytool:
    version: 1.0.0
    kind: venv
    package: mytool
    repository: https://example.com/mytool
    assets:
      linux/x64:
        archive: raw
        sha256: ` + fakeSHA + `
        url: https://example.com/mytool
classes:
  - name: x
    extensions: [ts]
    format:
      tool: mytool
      write: ["-w"]
      check: ["-l"]
`
	loadErr(t, broken)
}

func TestLoadRejectsBinaryWithoutAssets(t *testing.T) {
	broken := managedToolYaml("", "", "")
	loadErr(t, broken, "assets")
}

func TestLoadRejectsBadSha256(t *testing.T) {
	broken := strings.Replace(managedTool(), fakeSHA, "not-hex", 1)
	loadErr(t, broken, "sha256")
}

func TestLoadRejectsTarGzWithoutExecutable(t *testing.T) {
	broken := strings.Replace(managedTool(), "archive: raw", "archive: tar.gz", 1)
	loadErr(t, broken, "executable")
}

func TestLoadRejectsUnknownField(t *testing.T) {
	broken := strings.Replace(managedTool(), "    version: 1.0.0", "    version: 1.0.0\n    bogusField: true", 1)
	loadErr(t, broken, "bogusField")
}

func TestLoadRejectsInstallFieldsWithoutVersion(t *testing.T) {
	broken := strings.Replace(managedTool(), "    version: 1.0.0\n", "", 1)
	loadErr(t, broken, "without version")
}

func TestLoadRejectsBadAssetKey(t *testing.T) {
	broken := strings.Replace(managedTool(), "linux/x64", "linuxx64", 1)
	loadErr(t, broken, "asset key")
}

func TestLoadRejectsUnsafeSchemaFileName(t *testing.T) {
	broken := `schema_version: 3
tools:
  mytool:
    version: 1.0.0
    repository: https://example.com/mytool
    schemas:
      - file: ../evil.json
        url: https://example.com/schema.json
    assets:
      linux/x64:
        archive: raw
        sha256: ` + fakeSHA + `
        url: https://example.com/mytool
classes:
  - name: x
    extensions: [ts]
    format:
      tool: mytool
      write: ["-w"]
      check: ["-l"]
`
	loadErr(t, broken, "safe .json name")
}

func TestProbeArgsDefaultsAndOverride(t *testing.T) {
	m := loadOK(t, managedTool())
	if got := m.Tools["mytool"].ProbeArgs(); len(got) != 1 || got[0] != "--version" {
		t.Fatalf("ProbeArgs = %v, want [--version]", got)
	}
	custom := strings.Replace(managedTool(), "    version: 1.0.0", "    version: 1.0.0\n    version_args: [version, --brief]", 1)
	m = loadOK(t, custom)
	got := m.Tools["mytool"].ProbeArgs()
	if len(got) != 2 || got[0] != "version" || got[1] != "--brief" {
		t.Fatalf("ProbeArgs = %v, want [version --brief]", got)
	}
}

const validGithooks = `
githooks:
  pre-commit:
    parallel: true
    jobs:
      - name: format
        run: go run ./tools/cli/devtools format --write {staged_files}
        stage_fixed: true
      - name: conformance
        run: pnpm exec nx conformance:check
`

func TestLoadGithooks(t *testing.T) {
	m := loadOK(t, validManifest+validGithooks)
	hook, ok := m.GitHooks["pre-commit"]
	if !ok || !hook.Parallel || len(hook.Jobs) != 2 {
		t.Fatalf("githooks = %+v", m.GitHooks)
	}
	format := hook.Jobs[0]
	if format.Name != "format" || format.Run == "" || !format.StageFixed {
		t.Fatalf("format job = %+v", format)
	}
	if hook.Jobs[1].StageFixed {
		t.Fatalf("stage_fixed leaked to a job that did not set it: %+v", hook.Jobs[1])
	}
}

func TestLoadWithoutGithooks(t *testing.T) {
	if m := loadOK(t, validManifest); len(m.GitHooks) != 0 {
		t.Fatalf("GitHooks = %+v, want empty", m.GitHooks)
	}
}

func TestLoadRejectsBadGithookName(t *testing.T) {
	broken := strings.Replace(validManifest+validGithooks, "  pre-commit:", "  Pre_Commit:", 1)
	loadErr(t, broken, "unknown git hook name")

	broken = strings.Replace(validManifest+validGithooks, "  pre-commit:", "  precommit:", 1)
	loadErr(t, broken, "unknown git hook name")
}

func TestLoadRejectsGithookWithoutJobs(t *testing.T) {
	broken := validManifest + `
githooks:
  pre-push:
    parallel: true
`
	loadErr(t, broken, "needs at least one job")
}

func TestLoadRejectsGithookJobWithoutRun(t *testing.T) {
	broken := validManifest + `
githooks:
  pre-push:
    jobs:
      - name: commit-signing-check
`
	loadErr(t, broken, "run is required")
}

func TestLoadRejectsUnknownGithookField(t *testing.T) {
	broken := strings.Replace(validManifest+validGithooks, "        stage_fixed: true", "        stage_fixed: true\n        shell: bash", 1)
	loadErr(t, broken)
}

func TestLoadRejectsDuplicateGithookJobName(t *testing.T) {
	broken := validManifest + `
githooks:
  pre-push:
    jobs:
      - name: secret-leaks-check
        run: ./.toolchains/gitleaks dir
      - name: secret-leaks-check
        run: ./.toolchains/trivy filesystem . --scanners secret
`
	loadErr(t, broken, "duplicate job name")
}

func TestLoadRejectsWhitespaceOnlyGithookRun(t *testing.T) {
	broken := strings.Replace(validManifest+validGithooks, "        run: go run ./tools/cli/devtools format --write {staged_files}", "        run: \" \"", 1)
	loadErr(t, broken, "run is required")
}

func TestLoadRejectsEmbeddedPlaceholder(t *testing.T) {
	broken := strings.Replace(validManifest+validGithooks, "run: pnpm exec nx conformance:check", "run: pnpm exec foo --out={staged_files}", 1)
	loadErr(t, broken, "unknown placeholder")
}
