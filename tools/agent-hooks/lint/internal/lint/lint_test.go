// Suite orchestration lint → devtools của PostToolUse hook.
package lint_test

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/lint/internal/lint"
	"ecoma.io/tools/agent-hooks/lint/internal/payload"
)

// fakeRunner ghi lại mỗi lần gọi và trả response định sẵn; call git
// (check-ignore) mặc định thoát 1 — không path nào bị ignore, hoặc trả
// gitResponse khi test định sẵn.
type fakeRunner struct {
	calls       []fakeCall
	response    lint.RunResult
	gitResponse *lint.RunResult
}

type fakeCall struct {
	argv []string
	cwd  string
	env  []string
}

func (f *fakeRunner) run(argv []string, cwd string, env []string, _ string) lint.RunResult {
	f.calls = append(f.calls, fakeCall{argv: argv, cwd: cwd, env: env})
	if argv[0] == "git" {
		if f.gitResponse != nil {
			return *f.gitResponse
		}
		return lint.RunResult{Exit: 1, Spawned: true}
	}
	return f.response
}

func devtoolsCalls(f *fakeRunner) []fakeCall {
	var calls []fakeCall
	for _, call := range f.calls {
		if call.argv[0] != "git" {
			calls = append(calls, call)
		}
	}
	return calls
}

// resultJson mô phỏng stdout của `devtools lint --result json`.
func resultJSON(runs []string) string {
	return fmt.Sprintf(`{"runs":[%s]}`, strings.Join(runs, ",")) + "\n"
}

func runJSON(tool, status string, extra ...string) string {
	fields := []string{`"class":"code-text"`, fmt.Sprintf(`"tool":%q`, tool), fmt.Sprintf(`"status":%q`, status)}
	fields = append(fields, extra...)
	return "{" + strings.Join(fields, ",") + "}"
}

func TestRunLintDelegatesToDevtoolsOnceAndMapsOkRunsToExitZero(t *testing.T) {
	root := t.TempDir()
	ts := writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{Exit: 0, Spawned: true, Stdout: resultJSON([]string{runJSON("prettier", "ok"), runJSON("eslint", "ok")})}}

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run})

	if exitCode != 0 {
		t.Fatalf("exitCode = %d, want 0", exitCode)
	}
	if len(devtoolsCalls(fake)) != 1 {
		t.Fatalf("devtools calls = %d, want 1", len(devtoolsCalls(fake)))
	}
	call := devtoolsCalls(fake)[0]
	wantArgv := []string{"go", "run", "./tools/cli/devtools", "lint", "--fix", "--root", root, "--result", "json", ts}
	if len(call.argv) != len(wantArgv) {
		t.Fatalf("argv = %q, want %q", call.argv, wantArgv)
	}
	for i, arg := range call.argv {
		if arg != wantArgv[i] {
			t.Fatalf("argv = %q, want %q", call.argv, wantArgv)
		}
	}
	if call.cwd != root {
		t.Fatalf("cwd = %q, want %q", call.cwd, root)
	}
}

func TestRunLintPassesEveryPayloadFileThroughOneDevtoolsRun(t *testing.T) {
	root := t.TempDir()
	ts := writeFile(t, root, "a.ts")
	goFile := writeFile(t, root, filepath.Join("pkg", "b.go"))
	fake := &fakeRunner{response: lint.RunResult{Exit: 0, Spawned: true, Stdout: resultJSON(nil)}}

	lint.RunLint(payload.Payload{ToolInput: map[string]any{
		"files": []any{"a.ts", "pkg/b.go"},
	}}, lint.Options{Root: root, RunTool: fake.run})

	if len(devtoolsCalls(fake)) != 1 {
		t.Fatalf("devtools calls = %d, want 1", len(devtoolsCalls(fake)))
	}
	files := devtoolsCalls(fake)[0].argv[9:]
	if len(files) != 2 || files[0] != ts || files[1] != goFile {
		t.Fatalf("files = %q, want [%q %q]", files, ts, goFile)
	}
}

func TestRunLintSkipsDevtoolsWhenPayloadHasNoInRootFiles(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "notes.txt")
	fake := &fakeRunner{}

	if exitCode := lint.RunLint(payload.Payload{}, lint.Options{Root: root, RunTool: fake.run}); exitCode != 0 {
		t.Fatalf("empty payload: exitCode = %d, want 0", exitCode)
	}
	if exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "/etc/passwd"}}, lint.Options{Root: root, RunTool: fake.run}); exitCode != 0 {
		t.Fatalf("outside root: exitCode = %d, want 0", exitCode)
	}
	// extractHookFiles chỉ giữ file tồn tại trên đĩa
	if exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "ghost.ts"}}, lint.Options{Root: root, RunTool: fake.run}); exitCode != 0 {
		t.Fatalf("ghost file: exitCode = %d, want 0", exitCode)
	}
	if len(fake.calls) != 0 {
		t.Fatalf("calls = %d, want 0", len(fake.calls))
	}
}

func TestRunLintSkipsDevtoolsWhenEveryPayloadFileIsGitignored(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	allIgnored := lint.RunResult{Exit: 0, Spawned: true, Stdout: "a.ts\x00"}
	fake := &fakeRunner{gitResponse: &allIgnored}

	if exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run}); exitCode != 0 {
		t.Fatalf("exitCode = %d, want 0", exitCode)
	}
	if len(fake.calls) != 1 || fake.calls[0].argv[0] != "git" {
		t.Fatalf("calls = %d, argv0 = %q, want 1 git check-ignore run", len(fake.calls), fake.calls[0].argv[0])
	}
}

func TestRunLintFailsOpenToOriginalFilesWhenIgnoredFilterErrors(t *testing.T) {
	root := t.TempDir()
	ts := writeFile(t, root, "a.ts")
	gitBroken := lint.RunResult{Exit: -1, Spawned: false}
	fake := &fakeRunner{gitResponse: &gitBroken, response: lint.RunResult{Exit: 0, Spawned: true, Stdout: resultJSON(nil)}}
	var reports []string

	lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	if len(devtoolsCalls(fake)) != 1 {
		t.Fatalf("devtools calls = %d, want 1", len(devtoolsCalls(fake)))
	}
	if got := devtoolsCalls(fake)[0].argv[9:]; len(got) != 1 || got[0] != ts {
		t.Fatalf("files = %q, want [%q]", got, ts)
	}
	if !containsAll(reports, "ignored-file filter failed") {
		t.Fatalf("reports = %q", reports)
	}
}

func TestRunLintBlocksWithExitTwoWhenARunReportsFilesFailed(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{
		Exit:    1,
		Spawned: true,
		Stdout:  resultJSON([]string{runJSON("prettier", "ok"), runJSON("eslint", "files-failed", `"exit":1`, `"output":"a.ts:1:1 error"`)}),
	}}
	var reports []string

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	if exitCode != 2 {
		t.Fatalf("exitCode = %d, want 2", exitCode)
	}
	if !containsAll(reports, "eslint (code-text) files-failed", "a.ts:1:1 error") {
		t.Fatalf("reports = %q", reports)
	}
}

func TestRunLintBlocksForBareSqlFilesSurfacedAsFilesFailed(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, filepath.Join("db", "migration.sql"))
	fake := &fakeRunner{response: lint.RunResult{
		Exit:    1,
		Spawned: true,
		Stdout:  resultJSON([]string{`{"class":"sql","tool":"devtools","status":"files-failed","exit":0,"output":"db/migration.sql"}`}),
	}}
	var reports []string

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "db/migration.sql"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	if exitCode != 2 {
		t.Fatalf("exitCode = %d, want 2", exitCode)
	}
	if !containsAll(reports, "db/migration.sql") {
		t.Fatalf("reports = %q", reports)
	}
}

func TestRunLintReportsFormatterFailedAndToolErrorRunsWithoutBlocking(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{
		Exit:    0,
		Spawned: true,
		Stdout:  resultJSON([]string{runJSON("prettier", "formatter-failed", `"exit":2`, `"output":"parse error"`), runJSON("eslint", "tool-error", `"exit":2`, `"output":"crash"`)}),
	}}
	var reports []string

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	if exitCode != 0 {
		t.Fatalf("exitCode = %d, want 0", exitCode)
	}
	if len(reports) != 2 {
		t.Fatalf("reports = %d, want 2", len(reports))
	}
	if !containsAll(reports, "formatter-failed", "tool-error") {
		t.Fatalf("reports = %q", reports)
	}
}

func TestRunLintReportsAndFailsOpenWhenDevtoolsOutputIsNotJSON(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{
		Exit:    2,
		Spawned: true,
		Stderr:  "devtools: read toolchain.yaml: openat toolchain.yaml: no such file or directory\n",
	}}
	var reports []string

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	// devtools hỏng là tool error: report nhưng không chặn agent
	if exitCode != 0 {
		t.Fatalf("exitCode = %d, want 0", exitCode)
	}
	if !containsAll(reports, "lint pipeline failed", "no such file") {
		t.Fatalf("reports = %q", reports)
	}
}

func TestRunLintReportsAndFailsOpenWhenDevtoolsProcessCannotSpawn(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{Exit: -1, Spawned: false}}
	var reports []string

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	if exitCode != 0 {
		t.Fatalf("exitCode = %d, want 0", exitCode)
	}
	if !containsAll(reports, "lint pipeline failed", "exit signal") {
		t.Fatalf("reports = %q", reports)
	}
}

func TestRunLintForwardsTheInjectedEnvToTheDevtoolsProcess(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{Exit: 0, Spawned: true, Stdout: resultJSON(nil)}}
	env := []string{"PATH=/custom"}

	lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, Env: env, RunTool: fake.run})

	if len(devtoolsCalls(fake)) != 1 || !strings.Contains(strings.Join(devtoolsCalls(fake)[0].env, "\n"), "PATH=/custom") {
		t.Fatalf("env = %q, want PATH=/custom", devtoolsCalls(fake)[0].env)
	}
}

func TestRunLintReportsRunOutputThroughReportChannel(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	fake := &fakeRunner{response: lint.RunResult{
		Exit:    1,
		Spawned: true,
		Stdout:  resultJSON([]string{runJSON("eslint", "files-failed", `"exit":1`, `"output":"boom"`)}),
	}}
	var reports []string

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run, Report: collect(&reports)})

	if exitCode != 2 {
		t.Fatalf("exitCode = %d, want 2", exitCode)
	}
	if !containsAll(reports, "boom") {
		t.Fatalf("reports = %q", reports)
	}
}

// Kết quả files-failed cỡ lớn vẫn parse được: runner thật dùng buffer không
// giới hạn (không có maxBuffer 1 MiB cắt ngang như bản cũ trước khi fix).
func TestRunLintStillBlocksWithExitTwoForVeryLargeResults(t *testing.T) {
	root := t.TempDir()
	writeFile(t, root, "a.ts")
	padding := strings.Repeat("x", 2*1024*1024)
	fake := &fakeRunner{response: lint.RunResult{
		Exit:    1,
		Spawned: true,
		Stdout:  resultJSON([]string{runJSON("eslint", "files-failed", `"exit":1`, fmt.Sprintf(`"output":%q`, padding))}),
	}}

	exitCode := lint.RunLint(payload.Payload{ToolInput: map[string]any{"file_path": "a.ts"}}, lint.Options{Root: root, RunTool: fake.run})

	if exitCode != 2 {
		t.Fatalf("exitCode = %d, want 2", exitCode)
	}
}

// Runner thật phải bắt stdout (JSON) và stderr (log tool) tách biệt: gộp
// một buffer thì JSON parse luôn fail.
func TestSpawnToolCapturesStreamsSeparately(t *testing.T) {
	run := lint.SpawnTool([]string{"sh", "-c", "echo OUT; echo ERR >&2"}, t.TempDir(), nil, "")
	if run.Stdout != "OUT\n" || run.Stderr != "ERR\n" || run.Exit != 0 || !run.Spawned {
		t.Fatalf("run = %+v, want stdout OUT, stderr ERR, exit 0, spawned", run)
	}
}

// Exit code và stderr của process thoát non-zero phải được truyền nguyên để
// consumer report đúng lý do.
func TestSpawnToolPropagatesExitCodeAndStderr(t *testing.T) {
	run := lint.SpawnTool([]string{"sh", "-c", "echo log >&2; exit 3"}, t.TempDir(), nil, "")
	if run.Exit != 3 || !run.Spawned || run.Stderr != "log\n" {
		t.Fatalf("run = %+v, want exit 3, spawned, stderr log", run)
	}
}

func collect(sink *[]string) func(string) {
	return func(message string) { *sink = append(*sink, message) }
}

func containsAll(haystack []string, needles ...string) bool {
	joined := strings.Join(haystack, "\n")
	for _, needle := range needles {
		if !strings.Contains(joined, needle) {
			return false
		}
	}
	return true
}

func writeFile(t *testing.T, root, name string) string {
	t.Helper()
	absolute := filepath.Join(root, name)
	if err := os.MkdirAll(filepath.Dir(absolute), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	return absolute
}
