package engine_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/engine"
	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// harness dựng root + manifest + fake spawn ghi lại mọi argv theo thứ tự gọi.
type harness struct {
	root  string
	m     *manifest.Manifest
	mu    sync.Mutex
	calls []spawnCall
}

type spawnCall struct {
	argv []string
	dir  string
	env  []string
}

// fixtureManifest mô phỏng đầy đủ các class cần cho test hành vi.
const fixtureManifest = `schema_version: 3
tools:
  prettier:
    path: node_modules/.bin/prettier
  eslint:
    path: node_modules/.bin/eslint
  shfmt:
    path: .toolchains/shfmt
  sqlfluff:
    path: .toolchains/sqlfluff
  dockerfmt:
    path: .toolchains/dockerfmt
  hadolint:
    path: .toolchains/hadolint
  trivy:
    path: .toolchains/trivy
  golangci-lint:
    path: .toolchains/golangci-lint
  opengrep:
    path: .toolchains/opengrep
  zizmor:
    path: .toolchains/zizmor
    envPathPrepend: true
  jactionlint:
    path: .toolchains/jactionlint
    envPathPrepend: true
  gofmt:
    path: gofmt
    pathTool: true
  rustfmt:
    path: rustfmt
    pathTool: true
  cargo-clippy:
    path: cargo
    pathTool: true
classes:
  - name: code-text
    extensions: [ts, json, md]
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
    format:
      tool: sqlfluff
      write: [format]
      check: [format, "--check"]
      dialectArg: --dialect
    lint:
      - tool: sqlfluff
        fix: [lint]
        check: [lint]
        dialectArg: --dialect
  - name: go
    extensions: [go]
    format:
      tool: gofmt
      write: ["-w"]
      check: ["-s", "-l"]
    lint:
      - tool: golangci-lint
        fix: [run, --fix]
        check: [run]
      - tool: opengrep
        fix: [scan, --config, .opengrep/rules, --error, --strict]
        check: [scan, --config, .opengrep/rules, --error, --strict]
        lintScope:
          mode: workspace
    lintScope:
      mode: project
      marker: go.mod
  - name: rust
    extensions: [rs]
    format:
      tool: rustfmt
      write: []
      check: ["--check"]
    lint:
      - tool: cargo-clippy
        fix: [clippy, --fix, --allow-dirty, --all-targets, --, -Dwarnings]
        check: [clippy, --all-targets, --, -Dwarnings]
    lintScope:
      mode: project
      marker: Cargo.toml
  - name: dockerfile
    fileGlobs: ["**/Dockerfile", "**/Dockerfile.*", "**/*.dockerfile"]
    format:
      tool: dockerfmt
      write: ["--write", --indent, "2"]
      check: ["--check", --indent, "2"]
    lint:
      - tool: hadolint
        fix: []
        check: []
      - tool: trivy
        fix: [fs, --scanners, misconfig, --exit-code, "1"]
        check: [fs, --scanners, misconfig, --exit-code, "1"]
        lintScope:
          mode: file
  - name: actions
    fileGlobs:
      - "**/.github/workflows/**/*.yml"
      - "**/.github/workflows/**/*.yaml"
      - "**/action.yml"
      - "**/action.yaml"
    lint:
      - tool: zizmor
        check: [-qq, --no-progress]
      - tool: jactionlint
        check: [--no-hints]
`

func newHarness(t *testing.T) *harness {
	t.Helper()
	h := &harness{root: t.TempDir()}
	if err := os.WriteFile(filepath.Join(h.root, manifest.FileName), []byte(fixtureManifest), 0o600); err != nil {
		t.Fatal(err)
	}
	m, err := manifest.Load(h.root)
	if err != nil {
		t.Fatalf("Load: %v", err)
	}
	h.m = m
	return h
}

// spawn trả engine.SpawnFn mặc định exit 0; responses map theo tool cho phép đặt
// exit code/output từng tool.
func (h *harness) spawn(responses map[string]fakeResponse) engine.SpawnFn {
	return func(argv []string, dir string, env []string) (int, string) {
		h.mu.Lock()
		h.calls = append(h.calls, spawnCall{argv: argv, dir: dir, env: env})
		h.mu.Unlock()
		for tool, resp := range responses {
			if len(argv) > 0 && strings.HasSuffix(argv[0], tool) || filepath.Base(argv[0]) == tool {
				return resp.exit, resp.output
			}
		}
		return 0, ""
	}
}

type fakeResponse struct {
	exit   int
	output string
}

func (h *harness) callsFor(tool string) []spawnCall {
	h.mu.Lock()
	defer h.mu.Unlock()
	var out []spawnCall
	for _, c := range h.calls {
		if filepath.Base(c.argv[0]) == tool {
			out = append(out, c)
		}
	}
	return out
}

func writeFile(t *testing.T, root, rel, content string) {
	t.Helper()
	full := filepath.Join(root, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func TestLintFixFormatsBeforeLinting(t *testing.T) {
	h := newHarness(t)
	result, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"app.ts"}, []string{"PATH=/usr/bin"}, h.spawn(nil))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	prettier := h.callsFor("prettier")
	if len(prettier) != 1 || prettier[0].argv[len(prettier[0].argv)-1] != "app.ts" {
		t.Fatalf("prettier calls = %+v", prettier)
	}
	if prettier[0].argv[1] != "--write" {
		t.Fatalf("prettier args = %q, want --write", prettier[0].argv[1])
	}
	eslint := h.callsFor("eslint")
	if len(eslint) != 1 || eslint[0].argv[1] != "--fix" {
		t.Fatalf("eslint calls = %+v", eslint)
	}
	// Formatter chạy trước linter trong cùng class.
	if prettier[0].argv == nil || eslint[0].argv == nil {
		t.Fatal("missing calls")
	}
	if h.calls[0].argv[0] != prettier[0].argv[0] || h.calls[len(h.calls)-1].argv[0] != eslint[0].argv[0] {
		t.Fatalf("call order violates format-before-lint: %+v", h.calls)
	}
	// Mode lint: formatter fail không chặn.
	if code := result.ExitCode(engine.ModeLintFix); code != 0 {
		t.Fatalf("ExitCode = %d, want 0", code)
	}
}

func TestLintFixEslintFindingsBlock(t *testing.T) {
	h := newHarness(t)
	resp := map[string]fakeResponse{"eslint": {exit: 1, output: "app.ts:1:1 error"}}
	result, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"app.ts"}, nil, h.spawn(resp))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Runs[len(result.Runs)-1].Status != engine.StatusFilesFailed {
		t.Fatalf("eslint status = %q", result.Runs[len(result.Runs)-1].Status)
	}
	if code := result.ExitCode(engine.ModeLintFix); code != 1 {
		t.Fatalf("ExitCode = %d, want 1", code)
	}
}

func TestEslintCrashIsToolErrorNotBlocking(t *testing.T) {
	h := newHarness(t)
	resp := map[string]fakeResponse{"eslint": {exit: 2, output: "crash"}}
	result, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"app.ts"}, nil, h.spawn(resp))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	last := result.Runs[len(result.Runs)-1]
	if last.Status != engine.StatusToolError {
		t.Fatalf("status = %q, want tool-error", last.Status)
	}
	if code := result.ExitCode(engine.ModeLintFix); code != 0 {
		t.Fatalf("ExitCode = %d, want 0", code)
	}
}

func TestFormatWriteFormatterFailureBlocks(t *testing.T) {
	h := newHarness(t)
	resp := map[string]fakeResponse{"prettier": {exit: 1, output: "parse error"}}
	result, err := engine.Execute(h.m, engine.ModeFormatWrite, h.root, []string{"app.ts"}, nil, h.spawn(resp))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Runs[0].Status != engine.StatusFormatterFailed {
		t.Fatalf("status = %q", result.Runs[0].Status)
	}
	if code := result.ExitCode(engine.ModeFormatWrite); code != 1 {
		t.Fatalf("ExitCode = %d, want 1 (format mode blocks tool/formatter failures)", code)
	}
}

func TestFormatCheckListOutputMeansFailure(t *testing.T) {
	h := newHarness(t)
	resp := map[string]fakeResponse{"gofmt": {exit: 0, output: "x.go\n"}}
	result, err := engine.Execute(h.m, engine.ModeFormatCheck, h.root, []string{"x.go"}, nil, h.spawn(resp))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Runs[0].Status != engine.StatusFilesFailed {
		t.Fatalf("gofmt -l status = %q, want files-failed", result.Runs[0].Status)
	}

	h2 := newHarness(t)
	result2, err := engine.Execute(h2.m, engine.ModeFormatCheck, h2.root, []string{"x.go"}, nil, h2.spawn(nil))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result2.Runs[0].Status != engine.StatusOK {
		t.Fatalf("clean gofmt -l status = %q", result2.Runs[0].Status)
	}
}

func TestGoLintRunsAtModuleRoot(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "libs/m/go.mod", "module x\n")
	writeFile(t, h.root, "libs/m/a/x.go", "package a\n")
	if _, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"libs/m/a/x.go"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("golangci-lint")
	if len(calls) != 1 {
		t.Fatalf("golangci calls = %d", len(calls))
	}
	wantDir := filepath.Join(h.root, "libs", "m")
	if calls[0].dir != wantDir {
		t.Fatalf("cwd = %q, want %q", calls[0].dir, wantDir)
	}
	// File ở package con truyền bằng dir: named files từ hai package trong
	// một invocation bị golangci từ chối.
	if got := strings.Join(calls[0].argv[1:], " "); got != "run --fix ./a" {
		t.Fatalf("golangci args = %q", got)
	}
}

func TestGoLintSplitsRootFilesFromSubpackagePatterns(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "libs/m/go.mod", "module x\n")
	writeFile(t, h.root, "libs/m/main.go", "package main\n")
	writeFile(t, h.root, "libs/m/main_test.go", "package main\n")
	writeFile(t, h.root, "libs/m/a/x.go", "package a\n")
	writeFile(t, h.root, "libs/m/b/y.go", "package b\n")
	if _, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"libs/m/main.go", "libs/m/a/x.go", "libs/m/b/y.go", "libs/m/main_test.go"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("golangci-lint")
	if len(calls) != 2 {
		t.Fatalf("golangci calls = %d, want two invocations (named files, package patterns)", len(calls))
	}
	// go/build từ chối trộn named file với package pattern: root files chạy
	// riêng; pattern sắp xếp alphabet.
	if got := strings.Join(calls[0].argv[1:], " "); got != "run --fix ./main.go ./main_test.go" {
		t.Fatalf("root files args = %q", got)
	}
	if got := strings.Join(calls[1].argv[1:], " "); got != "run --fix ./a ./b" {
		t.Fatalf("package patterns args = %q", got)
	}
}

func TestClippyRunsAtCrateRoot(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nedition = \"2021\"\n")
	writeFile(t, h.root, "crates/a/src/lib.rs", "pub fn f() {}\n")
	if _, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"crates/a/src/lib.rs"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("cargo")
	if len(calls) != 1 {
		t.Fatalf("cargo calls = %d", len(calls))
	}
	wantDir := filepath.Join(h.root, "crates", "a")
	if calls[0].dir != wantDir {
		t.Fatalf("cwd = %q, want %q", calls[0].dir, wantDir)
	}
	if got := strings.Join(calls[0].argv[1:], " "); !strings.Contains(got, "clippy --fix --allow-dirty") {
		t.Fatalf("clippy args = %q", got)
	}
}

func TestClippyRunsWholeCrateWithoutFileArgs(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nedition = \"2021\"\n")
	writeFile(t, h.root, "crates/a/src/lib.rs", "pub fn f() {}\n")
	writeFile(t, h.root, "crates/a/src/internal/x.rs", "pub fn g() {}\n")
	if _, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"crates/a/src/lib.rs", "crates/a/src/internal/x.rs"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("cargo")
	if len(calls) != 1 {
		t.Fatalf("cargo calls = %d, want 1", len(calls))
	}
	// clippy chạy cả crate từ crate root: cargo từ chối nhiều input filename
	// trong một invocation nên argv không được mang file nguồn.
	for _, arg := range calls[0].argv[1:] {
		if strings.HasSuffix(arg, ".rs") {
			t.Fatalf("cargo argv carries source file %q: %v", arg, calls[0].argv)
		}
	}
}

func TestRustfmtCheckGetsEditionFromCargoToml(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nedition = \"2024\"\n")
	writeFile(t, h.root, "crates/a/src/lib.rs", "pub fn f() {}\n")
	if _, err := engine.Execute(h.m, engine.ModeFormatCheck, h.root, []string{"crates/a/src/lib.rs"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("rustfmt")
	if len(calls) != 1 {
		t.Fatalf("rustfmt calls = %d", len(calls))
	}
	if got := strings.Join(calls[0].argv[1:3], " "); got != "--edition 2024" {
		t.Fatalf("rustfmt args = %q, want --edition 2024", got)
	}
	if got := strings.Join(calls[0].argv[3:], " "); got != "--check crates/a/src/lib.rs" {
		t.Fatalf("rustfmt remainder = %q", got)
	}
}

func TestRustfmtGetsEditionFromSingleQuotedCargoToml(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nedition = '2021'\n")
	writeFile(t, h.root, "crates/a/src/lib.rs", "pub fn f() {}\n")
	if _, err := engine.Execute(h.m, engine.ModeFormatCheck, h.root, []string{"crates/a/src/lib.rs"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("rustfmt")
	if len(calls) != 1 {
		t.Fatalf("rustfmt calls = %d", len(calls))
	}
	if got := strings.Join(calls[0].argv[1:3], " "); got != "--edition 2021" {
		t.Fatalf("rustfmt args = %q, want --edition 2021", got)
	}
}

func TestRustfmtEditionPerCrate(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nedition = \"2021\"\n")
	writeFile(t, h.root, "crates/a/src/lib.rs", "pub fn f() {}\n")
	writeFile(t, h.root, "crates/b/Cargo.toml", "[package]\nname = \"b\"\nedition = \"2024\"\n")
	writeFile(t, h.root, "crates/b/src/lib.rs", "pub fn g() {}\n")
	if _, err := engine.Execute(h.m, engine.ModeFormatCheck, h.root, []string{"crates/b/src/lib.rs", "crates/a/src/lib.rs"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("rustfmt")
	if len(calls) != 2 {
		t.Fatalf("rustfmt calls = %d, want one run per crate", len(calls))
	}
	// Đầu vào đảo thứ tự nhưng run theo crate sorted để output tất định;
	// edition áp cho mọi file trong crate.
	if got := strings.Join(calls[0].argv[1:4], " "); got != "--edition 2021 --check" {
		t.Fatalf("crate a args = %q", calls[0].argv)
	}
	if got := strings.Join(calls[0].argv[4:], " "); got != "crates/a/src/lib.rs" {
		t.Fatalf("crate a files = %q", got)
	}
	if got := strings.Join(calls[1].argv[1:4], " "); got != "--edition 2024 --check" {
		t.Fatalf("crate b args = %q", calls[1].argv)
	}
	if got := strings.Join(calls[1].argv[4:], " "); got != "crates/b/src/lib.rs" {
		t.Fatalf("crate b files = %q", got)
	}
}

func TestRustfmtFileOutsideCrateStaysEditionless(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nedition = \"2021\"\n")
	writeFile(t, h.root, "crates/a/src/lib.rs", "pub fn f() {}\n")
	writeFile(t, h.root, "notes/main.rs", "fn main() {}\n")
	if _, err := engine.Execute(h.m, engine.ModeFormatCheck, h.root, []string{"notes/main.rs", "crates/a/src/lib.rs"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("rustfmt")
	if len(calls) != 2 {
		t.Fatalf("rustfmt calls = %d, want crate run separate from files outside any crate", len(calls))
	}
	// File ngoài mọi crate chạy riêng và không kế thừa edition của crate khác.
	want := map[string]bool{
		"--edition 2021 --check crates/a/src/lib.rs": false,
		"--check notes/main.rs":                      false,
	}
	for _, c := range calls {
		joined := strings.Join(c.argv[1:], " ")
		seen, ok := want[joined]
		if !ok || seen {
			t.Fatalf("rustfmt args = %q, want exactly one crate run and one editionless run", joined)
		}
		want[joined] = true
	}
}

func TestSQLRunsPerDialectAndBlocksBare(t *testing.T) {
	h := newHarness(t)
	result, err := engine.Execute(h.m, engine.ModeLintFix, h.root,
		[]string{"b/seed.sqlite.sql", "a/migrate.postgres.sql", "bare.sql"}, nil, h.spawn(nil))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("sqlfluff")
	// lint mode: format phase (sqlfluff format) + lint phase (sqlfluff lint),
	// mỗi phase một run per dialect.
	var lintCalls []spawnCall
	for _, c := range calls {
		if len(c.argv) > 1 && c.argv[1] == "lint" {
			lintCalls = append(lintCalls, c)
		}
	}
	if len(lintCalls) != 2 {
		t.Fatalf("sqlfluff lint calls = %d, want 2 (one per dialect)", len(lintCalls))
	}
	// Dialect xử lý theo thứ tự alphabet để output tất định: postgres < sqlite.
	if got := lintCalls[0].argv[len(lintCalls[0].argv)-2]; got != "postgres" || lintCalls[0].argv[len(lintCalls[0].argv)-3] != "--dialect" {
		t.Fatalf("first run dialect args = %v", lintCalls[0].argv)
	}
	var bareRun *engine.Run
	for i := range result.Runs {
		if result.Runs[i].Status == engine.StatusFilesFailed && len(result.Runs[i].Files) == 1 && result.Runs[i].Files[0] == "bare.sql" {
			bareRun = &result.Runs[i]
		}
	}
	if bareRun == nil {
		t.Fatalf("bare.sql not blocked: %+v", result.Runs)
	}
	if code := result.ExitCode(engine.ModeLintFix); code != 1 {
		t.Fatalf("ExitCode = %d, want 1", code)
	}
}

func TestFormatSkipsBareDialectFiles(t *testing.T) {
	h := newHarness(t)
	if _, err := engine.Execute(h.m, engine.ModeFormatWrite, h.root, []string{"bare.sql"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if calls := h.callsFor("sqlfluff"); len(calls) != 0 {
		t.Fatalf("bare.sql must be skipped in format mode, got %d calls", len(calls))
	}
}

func TestActionsRunsGetToolchainsOnPath(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, ".toolchains/zizmor", "")
	if _, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{".github/workflows/ci.yml"}, []string{"PATH=/usr/bin"}, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	zizmor := h.callsFor("zizmor")
	if len(zizmor) != 1 {
		t.Fatalf("zizmor calls = %d", len(zizmor))
	}
	var pathEnv string
	for _, kv := range zizmor[0].env {
		if strings.HasPrefix(kv, "PATH=") {
			pathEnv = kv
		}
	}
	wantPrefix := "PATH=" + filepath.Join(h.root, ".toolchains")
	if !strings.HasPrefix(pathEnv, wantPrefix) {
		t.Fatalf("PATH env = %q, want prefix %q", pathEnv, wantPrefix)
	}
}

func TestActionsLintOrderZizmorThenJactionlint(t *testing.T) {
	h := newHarness(t)
	result, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{".github/workflows/ci.yml"}, nil, h.spawn(nil))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	// Hai run riêng để findings của một tool không giấu tool kia.
	if got := fmt.Sprint(result.Runs[0].Tool, ",", result.Runs[1].Tool); got != "zizmor,jactionlint" {
		t.Fatalf("runs = %q", got)
	}
}

func TestDockerfileGlobRoutingInEngine(t *testing.T) {
	h := newHarness(t)
	if _, err := engine.Execute(h.m, engine.ModeFormatWrite, h.root, []string{"deploy/Dockerfile.api"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("dockerfmt")
	if len(calls) != 1 {
		t.Fatalf("dockerfmt calls = %+v", calls)
	}
	if got := strings.Join(calls[0].argv[1:], " "); got != "--write --indent 2 deploy/Dockerfile.api" {
		t.Fatalf("dockerfmt args = %q", got)
	}
}

func TestTrivyLintRunsOncePerFileInEveryLintMode(t *testing.T) {
	for _, mode := range []engine.Mode{engine.ModeLintCheck, engine.ModeLintFix} {
		h := newHarness(t)
		if _, err := engine.Execute(h.m, mode, h.root, []string{"deploy/Dockerfile", "svc/Dockerfile"}, nil, h.spawn(nil)); err != nil {
			t.Fatalf("Execute %s: %v", mode, err)
		}
		// hadolint giữ batching: một call nhận cả hai file.
		hadolint := h.callsFor("hadolint")
		if len(hadolint) != 1 || strings.Join(hadolint[0].argv[1:], " ") != "deploy/Dockerfile svc/Dockerfile" {
			t.Fatalf("%s: hadolint calls = %+v", mode, hadolint)
		}
		// trivy fs chỉ nhận một target: mỗi file một run riêng.
		trivy := h.callsFor("trivy")
		if len(trivy) != 2 {
			t.Fatalf("%s: trivy calls = %d, want one per file", mode, len(trivy))
		}
		for i, file := range []string{"deploy/Dockerfile", "svc/Dockerfile"} {
			// trivy không có auto-fix và từ chối argv trần thiếu subcommand:
			// fix mode lặp nguyên argv check.
			if got := strings.Join(trivy[i].argv[1:], " "); got != "fs --scanners misconfig --exit-code 1 "+file {
				t.Fatalf("%s: trivy run %d args = %q", mode, i, got)
			}
			if trivy[i].dir != h.root {
				t.Fatalf("%s: trivy cwd = %q, want workspace root", mode, trivy[i].dir)
			}
		}
	}
}

func TestLintCheckRunsCheckArgsWithoutFormatting(t *testing.T) {
	h := newHarness(t)
	result, err := engine.Execute(h.m, engine.ModeLintCheck, h.root, []string{"app.ts"}, nil, h.spawn(nil))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if calls := h.callsFor("prettier"); len(calls) != 0 {
		t.Fatalf("check mode must not format, got %d prettier calls", len(calls))
	}
	eslint := h.callsFor("eslint")
	if len(eslint) != 1 {
		t.Fatalf("eslint calls = %d", len(eslint))
	}
	// eslint khai báo check rỗng: argv chỉ gồm binary + file.
	if got := strings.Join(eslint[0].argv[1:], " "); got != "app.ts" {
		t.Fatalf("eslint args = %q", got)
	}
	if code := result.ExitCode(engine.ModeLintCheck); code != 0 {
		t.Fatalf("ExitCode = %d, want 0", code)
	}
}

func TestLintCheckBlocksAnyNonOKStatus(t *testing.T) {
	h := newHarness(t)
	// tool-error cũng chặn ở check mode — đối lập với policy "chỉ files-failed
	// mới chặn" của fix mode.
	resp := map[string]fakeResponse{"eslint": {exit: 2, output: "crash"}}
	result, err := engine.Execute(h.m, engine.ModeLintCheck, h.root, []string{"app.ts"}, nil, h.spawn(resp))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	last := result.Runs[len(result.Runs)-1]
	if last.Status != engine.StatusToolError {
		t.Fatalf("status = %q, want tool-error", last.Status)
	}
	if code := result.ExitCode(engine.ModeLintCheck); code != 1 {
		t.Fatalf("ExitCode = %d, want 1 (check gate is strict)", code)
	}
}

func TestLintCheckGoUsesRunAtModuleRoot(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "libs/m/go.mod", "module x\n")
	writeFile(t, h.root, "libs/m/a/x.go", "package a\n")
	if _, err := engine.Execute(h.m, engine.ModeLintCheck, h.root, []string{"libs/m/a/x.go"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("golangci-lint")
	if len(calls) != 1 {
		t.Fatalf("golangci calls = %d", len(calls))
	}
	if got := strings.Join(calls[0].argv[1:], " "); got != "run ./a" {
		t.Fatalf("golangci check args = %q, want run subcommand + package dir", got)
	}
	if calls[0].dir != filepath.Join(h.root, "libs", "m") {
		t.Fatalf("cwd = %q", calls[0].dir)
	}
}

func TestLintCheckFailsWithoutCheckArgs(t *testing.T) {
	h := newHarness(t)
	// check [] (eslint) là argv rỗng hợp lệ; capability không khai báo check
	// (nil) là manifest thiếu và phải lỗi thay vì chạy argv rỗng.
	h.m.ByName("rust").Lint[0].Check = nil
	_, err := engine.Execute(h.m, engine.ModeLintCheck, h.root, []string{"crates/a/src/lib.rs"}, nil, h.spawn(nil))
	if err == nil || !strings.Contains(err.Error(), "declares no check args") {
		t.Fatalf("err = %v, want missing check args error", err)
	}
}

func TestLintCheckSQLRunsLintWithoutFormat(t *testing.T) {
	h := newHarness(t)
	result, err := engine.Execute(h.m, engine.ModeLintCheck, h.root, []string{"a/migrate.postgres.sql", "bare.sql"}, nil, h.spawn(nil))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	calls := h.callsFor("sqlfluff")
	if len(calls) != 1 {
		t.Fatalf("sqlfluff calls = %d, want 1 lint run (no format phase)", len(calls))
	}
	if calls[0].argv[1] != "lint" {
		t.Fatalf("sqlfluff args = %v", calls[0].argv)
	}
	var bareRun *engine.Run
	for i := range result.Runs {
		if len(result.Runs[i].Files) == 1 && result.Runs[i].Files[0] == "bare.sql" {
			bareRun = &result.Runs[i]
		}
	}
	if bareRun == nil {
		t.Fatalf("bare.sql not blocked: %+v", result.Runs)
	}
	if code := result.ExitCode(engine.ModeLintCheck); code != 1 {
		t.Fatalf("ExitCode = %d, want 1", code)
	}
}

func TestCapabilityWorkspaceScopeOverridesClassProjectScope(t *testing.T) {
	h := newHarness(t)
	writeFile(t, h.root, "libs/m/go.mod", "module x\n")
	writeFile(t, h.root, "libs/m/a/x.go", "package a\n")
	if _, err := engine.Execute(h.m, engine.ModeLintCheck, h.root, []string{"libs/m/a/x.go"}, nil, h.spawn(nil)); err != nil {
		t.Fatalf("Execute: %v", err)
	}
	// golangci giữ scope của class (project/go.mod): cwd = module root.
	golangci := h.callsFor("golangci-lint")
	if len(golangci) != 1 || golangci[0].dir != filepath.Join(h.root, "libs", "m") {
		t.Fatalf("golangci calls = %+v, want one run at module root", golangci)
	}
	// opengrep khai báo lintScope workspace: chạy batched ở workspace root dù
	// class là go — config .opengrep/rules tương đối workspace root.
	og := h.callsFor("opengrep")
	if len(og) != 1 {
		t.Fatalf("opengrep calls = %d, want 1", len(og))
	}
	if og[0].dir != h.root {
		t.Fatalf("opengrep cwd = %q, want workspace root", og[0].dir)
	}
	if got := strings.Join(og[0].argv[1:], " "); got != "scan --config .opengrep/rules --error --strict libs/m/a/x.go" {
		t.Fatalf("opengrep args = %q", got)
	}
}

func TestOpengrepFindingsBlockButStrictConfigErrorIsToolError(t *testing.T) {
	h := newHarness(t)
	resp := map[string]fakeResponse{"opengrep": {exit: 1, output: "finding"}}
	result, err := engine.Execute(h.m, engine.ModeLintFix, h.root, []string{"libs/a.go"}, nil, h.spawn(resp))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	last := result.Runs[len(result.Runs)-1]
	if last.Tool != "opengrep" || last.Status != engine.StatusFilesFailed {
		t.Fatalf("exit 1 status = %q, want files-failed", last.Status)
	}
	if code := result.ExitCode(engine.ModeLintFix); code != 1 {
		t.Fatalf("ExitCode = %d, want 1", code)
	}

	h2 := newHarness(t)
	// --strict biến lỗi config/target thành exit 2: lỗi tool/config, không
	// phải vi phạm trên file — chặn gate qua lint-check nhưng không tính là
	// findings ở fix mode.
	resp2 := map[string]fakeResponse{"opengrep": {exit: 2, output: "invalid config"}}
	result2, err := engine.Execute(h2.m, engine.ModeLintFix, h2.root, []string{"libs/a.go"}, nil, h2.spawn(resp2))
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	last2 := result2.Runs[len(result2.Runs)-1]
	if last2.Tool != "opengrep" || last2.Status != engine.StatusToolError {
		t.Fatalf("exit 2 status = %q, want tool-error", last2.Status)
	}
	if code := result2.ExitCode(engine.ModeLintFix); code != 0 {
		t.Fatalf("ExitCode = %d, want 0", code)
	}
}
