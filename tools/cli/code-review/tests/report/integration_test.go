// integration_test.go test tích hợp đầu-cuối: report.Run với engine thật
// (client LLM + grouping + agent) trên git repo tạm và fake Chat
// Completions server. Scenarios theo sóng D của plan.
package report_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/report"
)

func TestMain(m *testing.M) {
	testutils.ScrubGitEnv()
	os.Exit(m.Run())
}

// ---------- git repo fixture ----------

// repoFixture là git repo tạm; NewEngine giải repo root từ cwd nên fixture
// chdir vào repo ngay khi dựng.
type repoFixture struct {
	t   *testing.T
	dir string
}

func newRepo(t *testing.T) *repoFixture {
	t.Helper()
	g := &repoFixture{t: t, dir: t.TempDir()}
	g.git("init", "-q", "-b", "main", ".")
	g.git("config", "user.email", "test@example.com")
	g.git("config", "user.name", "Test")
	g.git("config", "commit.gpgsign", "false")
	t.Chdir(g.dir)
	return g
}

// git chạy lệnh git trong repo, fail test nếu lỗi.
func (g *repoFixture) git(args ...string) {
	g.t.Helper()
	// #nosec G204 -- fixture git repo: các args là chuỗi tĩnh trong test,
	// không tới từ input ngoài.
	cmd := exec.CommandContext(context.Background(), "git", args...)
	cmd.Dir = g.dir
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		g.t.Fatalf("git %v: %v: %s", args, err, errb.String())
	}
}

func (g *repoFixture) write(rel, content string) {
	g.t.Helper()
	full := filepath.Join(g.dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		g.t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
		g.t.Fatal(err)
	}
}

func (g *repoFixture) commit(msg string) {
	g.t.Helper()
	g.git("add", "-A")
	g.git("commit", "-q", "-m", msg)
}

// ---------- fake Chat Completions server ----------

// chatReq là phần request mà script cần xem để chọn response.
type chatReq struct {
	Messages []struct {
		Role    string `json:"role"`
		Content string `json:"content"`
	} `json:"messages"`
	Tools []struct {
		Function struct {
			Name string `json:"name"`
		} `json:"function"`
	} `json:"tools"`
}

// firstUser trả nội dung tin nhắn user đầu tiên (prompt review).
func (r chatReq) firstUser() string {
	for _, m := range r.Messages {
		if m.Role == "user" {
			return m.Content
		}
	}
	return ""
}

// hasToolMsg báo hiệu hội thoại đã có kết quả tool (vòng ≥ 2).
func (r chatReq) hasToolMsg() bool {
	for _, m := range r.Messages {
		if m.Role == "tool" {
			return true
		}
	}
	return false
}

// fakeCall là một tool_call trong response script.
type fakeCall struct {
	id, name, args string
}

// scriptResp là một response script: content hoặc tool calls, kèm usage.
type scriptResp struct {
	content    string
	calls      []fakeCall
	prompt     int64
	completion int64
}

// chatServer đếm request; script chọn response theo (thứ tự, body).
type chatServer struct {
	srv *httptest.Server
	mu  sync.Mutex
	n   int
}

func startChat(t *testing.T, script func(n int, body chatReq) scriptResp) *chatServer {
	t.Helper()
	cs := &chatServer{}
	cs.srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		var req chatReq
		if err := json.Unmarshal(body, &req); err != nil {
			t.Errorf("request body is not JSON: %v", err)
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		cs.mu.Lock()
		n := cs.n
		cs.n++
		cs.mu.Unlock()
		writeChat(w, script(n, req))
	}))
	t.Cleanup(cs.srv.Close)
	return cs
}

func (cs *chatServer) count() int {
	cs.mu.Lock()
	defer cs.mu.Unlock()
	return cs.n
}

// writeChat viết một response Chat Completions từ scriptResp.
func writeChat(w http.ResponseWriter, resp scriptResp) {
	var b strings.Builder
	b.WriteString(`{"choices":[{"message":{"role":"assistant","content":`)
	writeJSONString(&b, resp.content)
	if len(resp.calls) > 0 {
		b.WriteString(`,"tool_calls":[`)
		for i, c := range resp.calls {
			if i > 0 {
				b.WriteByte(',')
			}
			fmt.Fprintf(&b, `{"id":%q,"type":"function","function":{"name":%q,"arguments":`, c.id, c.name)
			writeJSONString(&b, c.args)
			b.WriteString(`}}`)
		}
		b.WriteString(`]`)
	}
	finish := "stop"
	if len(resp.calls) > 0 {
		finish = "tool_calls"
	}
	fmt.Fprintf(&b, `},"finish_reason":%q}],"usage":{"prompt_tokens":%d,"completion_tokens":%d}}`,
		finish, resp.prompt, resp.completion)
	w.Header().Set("Content-Type", "application/json")
	_, _ = io.WriteString(w, b.String())
}

// writeJSONString ghi s dạng JSON string (Marshal của chuỗi không lỗi).
func writeJSONString(b *strings.Builder, s string) {
	q, _ := json.Marshal(s)
	b.Write(q)
}

// taskDone là response gọi task_done state DONE.
func taskDone(id string) scriptResp {
	return scriptResp{calls: []fakeCall{{id: id, name: "task_done", args: `{"state":"DONE"}`}}}
}

// comment là một comment trong tool code_comment.
type comment struct {
	path, content, code, severity, category string
}

func (c comment) json() string {
	return fmt.Sprintf(`{"path":%q,"content":%q,"suggestion_code":"","existing_code":%q,"severity":%q,"category":%q}`,
		c.path, c.content, c.code, c.severity, c.category)
}

// codeComment là response gọi code_comment với các comment cho trước.
func codeComment(comments ...comment) scriptResp {
	parts := make([]string, len(comments))
	for i, c := range comments {
		parts[i] = c.json()
	}
	return scriptResp{
		calls: []fakeCall{{id: "c1", name: "code_comment", args: `{"comments":[` + strings.Join(parts, ",") + `]}`}},
	}
}

// runCfg dựng config đã validate trỏ về server. Mặc định --effort low để
// mỗi nhóm chỉ một vòng review — các scenario dưới đây đếm request theo
// mô hình một hội thoại; test effort riêng sẽ ghi đè bằng cờ phía sau.
func runCfg(t *testing.T, baseURL string, extra ...string) config.Config {
	t.Helper()
	args := append([]string{
		"--base-url", baseURL, "--api-key", "test-key", "--model", "test-model",
		"--effort", "low",
	}, extra...)
	cfg, err := config.Parse(args, func(string) string { return "" })
	if err != nil {
		t.Fatalf("config.Parse: %v", err)
	}
	return cfg
}

func runRes(t *testing.T, cfg config.Config) (report.RunResult, *bytes.Buffer, *bytes.Buffer) {
	t.Helper()
	var stdout, stderr bytes.Buffer
	res, err := report.Run(t.Context(), cfg, &stdout, &stderr)
	if err != nil {
		t.Fatalf("Run() error = %v, want nil (status carries the failure)", err)
	}
	return res, &stdout, &stderr
}

func requireStatus(t *testing.T, res report.RunResult, want report.Status) {
	t.Helper()
	if res.Status != want {
		t.Fatalf("status = %q, want %q (warnings: %v)", res.Status, want, res.Warnings)
	}
}

func requireWarning(t *testing.T, res report.RunResult, substr string) {
	t.Helper()
	for _, w := range res.Warnings {
		if strings.Contains(w, substr) {
			return
		}
	}
	t.Errorf("warning %q missing in %v", substr, res.Warnings)
}

// ---------- scenarios ----------

// writeBaseAndChange dựng repo 1 commit rồi sửa a.go (thêm "x := 1" ở
// dòng 4) và b.go (thêm 2 dòng).
func writeBaseAndChange(t *testing.T, changeB bool) *repoFixture {
	t.Helper()
	g := newRepo(t)
	g.write("a.go", "package main\n\nfunc main() {\n}\n")
	if changeB {
		g.write("b.go", "package b\n")
	}
	g.commit("base")
	g.write("a.go", "package main\n\nfunc main() {\nx := 1\n}\n")
	if changeB {
		g.write("b.go", "package b\n\nvar s = 1\n")
	}
	return g
}

func TestRunCompleteReview(t *testing.T) {
	writeBaseAndChange(t, true)
	cs := startChat(t, func(n int, body chatReq) scriptResp {
		if len(body.Tools) == 0 {
			t.Errorf("no grouping request expected for a small diff, got request %d", n)
			return scriptResp{content: "no grouping"}
		}
		if !body.hasToolMsg() {
			resp := codeComment(
				comment{path: "a.go", content: "Title line\nBody text", code: "x := 1", severity: "high", category: "bug"})
			resp.prompt, resp.completion = 100, 20
			return resp
		}
		resp := taskDone("c2")
		resp.prompt, resp.completion = 50, 5
		return resp
	})

	res, stdout, stderr := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if report.ExitCode(res) != 0 {
		t.Errorf("ExitCode = %d, want 0", report.ExitCode(res))
	}
	if len(res.Findings) != 1 {
		t.Fatalf("findings = %d, want 1: %+v", len(res.Findings), res.Findings)
	}
	f := res.Findings[0]
	if f.Path != "a.go" || f.StartLine != 4 || f.EndLine != 4 {
		t.Errorf("finding = %s:%d-%d, want a.go:4-4", f.Path, f.StartLine, f.EndLine)
	}
	if f.Title != "Title line" || f.Severity != "high" || f.Category != "bug" {
		t.Errorf("finding fields wrong: %q %q %q", f.Title, f.Severity, f.Category)
	}
	if res.Usage.PromptTokens != 150 || res.Usage.CompletionTokens != 25 {
		t.Errorf("usage = %+v, want 150/25", res.Usage)
	}
	if res.ToolCalls != 2 {
		t.Errorf("toolCalls = %d, want 2", res.ToolCalls)
	}
	if len(res.Warnings) != 0 {
		t.Errorf("warnings = %v, want none", res.Warnings)
	}
	if len(res.Groups) != 1 || len(res.Groups[0].Files) != 2 || res.Groups[0].Rounds != 2 ||
		res.Groups[0].Findings != 1 || res.Groups[0].Failed {
		t.Errorf("groups = %+v, want one 2-file group with 2 rounds", res.Groups)
	}
	if stdout.Len() != 0 {
		t.Errorf("Run wrote stdout %q itself; renderers own output", stdout.String())
	}
	// stderr chỉ chứa dòng tiến trình "[cr] ..." — không bao giờ stdout hay
	// nội dung prompt.
	for line := range strings.SplitSeq(stderr.String(), "\n") {
		if line != "" && !strings.HasPrefix(line, "[cr] ") {
			t.Errorf("stderr line without [cr] prefix: %q", line)
		}
	}
	if cs.count() != 2 {
		t.Errorf("requests = %d, want 2", cs.count())
	}
}

func TestRunPartialBudgetGatesDispatch(t *testing.T) {
	writeBaseAndChange(t, false)
	cs := startChat(t, func(n int, _ chatReq) scriptResp {
		t.Errorf("no LLM request expected when the budget gates dispatch, got request %d", n)
		return scriptResp{}
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL, "--max-tokens-budget", "1"))
	requireStatus(t, res, report.StatusPartialBudget)
	if report.ExitCode(res) != 0 {
		t.Errorf("ExitCode = %d, want 0 (budget-only partial exits zero)", report.ExitCode(res))
	}
	if len(res.Findings) != 0 {
		t.Errorf("findings = %d, want 0", len(res.Findings))
	}
	if !res.Groups[0].Failed {
		t.Errorf("gated group must still count as failed in stats: %+v", res.Groups)
	}
	requireWarning(t, res, "token budget exhausted before dispatch")
	if cs.count() != 0 {
		t.Errorf("requests = %d, want 0", cs.count())
	}
}

func TestRunFailedWhenAllGroupsFail(t *testing.T) {
	writeBaseAndChange(t, false)
	var mu sync.Mutex
	n := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		n++
		mu.Unlock()
		http.Error(w, "bad key", http.StatusUnauthorized)
	}))
	t.Cleanup(srv.Close)

	res, _, _ := runRes(t, runCfg(t, srv.URL))
	requireStatus(t, res, report.StatusFailed)
	if report.ExitCode(res) != 1 {
		t.Errorf("ExitCode = %d, want 1", report.ExitCode(res))
	}
	requireWarning(t, res, "review failed: all review groups failed")
	requireWarning(t, res, "status 401")
	if !res.Groups[0].Failed {
		t.Errorf("group must be failed: %+v", res.Groups)
	}
	mu.Lock()
	defer mu.Unlock()
	// 401 fail nhanh: không retry, và grace round không chạy sau lỗi request.
	if n != 1 {
		t.Errorf("requests = %d, want 1 (fail-fast on 401, no grace round after request error)", n)
	}
}

func TestRunDropsUnanchorableFinding(t *testing.T) {
	writeBaseAndChange(t, false)
	cs := startChat(t, func(_ int, body chatReq) scriptResp {
		if !body.hasToolMsg() {
			return codeComment(
				comment{path: "a.go", content: "Imaginary bug", code: "quote that appears nowhere", severity: "low", category: "style"})
		}
		return taskDone("c2")
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if report.ExitCode(res) != 0 {
		t.Errorf("ExitCode = %d, want 0", report.ExitCode(res))
	}
	if len(res.Findings) != 0 {
		t.Errorf("findings = %d, want 0", len(res.Findings))
	}
	requireWarning(t, res, "finding dropped: could not anchor quote in a.go")
}

func TestRunRelocatesFindingToChangedFile(t *testing.T) {
	writeBaseAndChange(t, true)
	cs := startChat(t, func(_ int, body chatReq) scriptResp {
		if !body.hasToolMsg() {
			// Comment khai path a.go nhưng quote chỉ tồn tại trong b.go.
			return codeComment(
				comment{path: "a.go", content: "Wrong file", code: "var s = 1", severity: "medium", category: "bug"})
		}
		return taskDone("c2")
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if len(res.Findings) != 1 {
		t.Fatalf("findings = %d, want 1: %+v", len(res.Findings), res.Findings)
	}
	f := res.Findings[0]
	if f.Path != "b.go" || f.StartLine != 3 || f.EndLine != 3 {
		t.Errorf("finding = %s:%d-%d, want b.go:3-3 (relocated)", f.Path, f.StartLine, f.EndLine)
	}
}

func TestRunNoFilesWhenOnlyExcludedChanges(t *testing.T) {
	g := newRepo(t)
	g.write("base.go", "package main\n")
	g.commit("base")
	// File untracked chứa NUL → binary → bị selection loại.
	g.write("img.png", "\x89PNG\x00\x00\x00")
	cs := startChat(t, func(n int, _ chatReq) scriptResp {
		t.Errorf("no LLM request expected without reviewable files, got request %d", n)
		return scriptResp{}
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusNoFiles)
	if report.ExitCode(res) != 0 {
		t.Errorf("ExitCode = %d, want 0", report.ExitCode(res))
	}
	if len(res.Findings) != 0 {
		t.Errorf("findings = %d, want 0", len(res.Findings))
	}
	requireWarning(t, res, "excluded img.png: binary file")
	if cs.count() != 0 {
		t.Errorf("requests = %d, want 0", cs.count())
	}
}

func TestRunGroupingFallsBackPerFile(t *testing.T) {
	// 5 file × 50 dòng thêm → churn 250 ≥ 200 và ≥ 4 file: grouping LLM
	// được gọi; response rác → fallback per-file rồi review từng file.
	g := newRepo(t)
	for i := range 5 {
		g.write(fmt.Sprintf("f%d.go", i), "package f\n")
	}
	g.commit("base")
	for i := range 5 {
		g.write(fmt.Sprintf("f%d.go", i), "package f\n"+strings.Repeat("// padding line\n", 50))
	}
	cs := startChat(t, func(n int, body chatReq) scriptResp {
		if len(body.Tools) == 0 {
			return scriptResp{content: "I cannot group these files"}
		}
		if !body.hasToolMsg() {
			return taskDone(fmt.Sprintf("d%d", n))
		}
		t.Errorf("unexpected follow-up request %d after task_done", n)
		return scriptResp{}
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if report.ExitCode(res) != 0 {
		t.Errorf("ExitCode = %d, want 0", report.ExitCode(res))
	}
	requireWarning(t, res, "semantic grouping failed:")
	requireWarning(t, res, "falling back to per-file review")
	if len(res.Groups) != 5 {
		t.Fatalf("groups = %d, want 5 (per-file fallback): %+v", len(res.Groups), res.Groups)
	}
	for i, st := range res.Groups {
		if len(st.Files) != 1 || st.Failed {
			t.Errorf("group %d = %+v, want one healthy single-file group", i, st)
		}
	}
	if cs.count() != 6 {
		t.Errorf("requests = %d, want 6 (1 grouping + 5 per-file reviews)", cs.count())
	}
}

// promptRecorder là server bắt prompt user đầu tiên rồi trả task_done.
func promptRecorder(t *testing.T, captured *string) *chatServer {
	t.Helper()
	return startChat(t, func(n int, body chatReq) scriptResp {
		if len(body.Tools) != 0 && *captured == "" {
			*captured = body.firstUser()
		}
		if len(body.Tools) == 0 {
			return scriptResp{content: "no grouping"}
		}
		return taskDone(fmt.Sprintf("d%d", n))
	})
}

func TestRunBackgroundFallsBackToCommitMessage(t *testing.T) {
	// Commit mode không có --background: fallback là message của commit đã
	// seal, inject trong khung <requirement_background> sau dòng "Review mode:".
	g := writeBaseAndChange(t, false)
	g.commit("implement feature X\n\nDetailed intent here.\n")
	var got string
	cs := promptRecorder(t, &got)

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL, "--commit", "HEAD"))
	requireStatus(t, res, report.StatusComplete)
	modeIdx := strings.Index(got, "Review mode: commit\n")
	bgIdx := strings.Index(got, "<requirement_background>\nimplement feature X\n\nDetailed intent here.\n</requirement_background>")
	if modeIdx < 0 || bgIdx < 0 || bgIdx < modeIdx {
		t.Errorf("background block missing or misplaced:\n%s", got)
	}
	if !strings.Contains(got, "It is not code truth.") {
		t.Errorf("background framing line missing:\n%s", got)
	}
}

func TestRunBackgroundBlockInjectedInWorkspace(t *testing.T) {
	writeBaseAndChange(t, false)
	var got string
	cs := promptRecorder(t, &got)

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL, "--background", "focus on the parser"))
	requireStatus(t, res, report.StatusComplete)
	if !strings.Contains(got, "<requirement_background>\nfocus on the parser\n</requirement_background>") {
		t.Errorf("background block missing:\n%s", got)
	}
}

func TestRunBackgroundTagRejected(t *testing.T) {
	writeBaseAndChange(t, false)
	cfg := runCfg(t, "http://127.0.0.1:1", "--background", "please <requirement_background> this")
	var stdout, stderr bytes.Buffer
	_, err := report.Run(t.Context(), cfg, &stdout, &stderr)
	if err == nil || err.Error() != `usage: background must not contain "<requirement_background>"` {
		t.Fatalf("Run() error = %v, want usage error naming the tag", err)
	}
}

func TestRunBackgroundSoftCapWarning(t *testing.T) {
	writeBaseAndChange(t, false)
	cs := startChat(t, func(_ int, body chatReq) scriptResp {
		if len(body.Tools) == 0 {
			return scriptResp{content: "no grouping"}
		}
		return taskDone("d")
	})
	res, _, _ := runRes(t, runCfg(t, cs.srv.URL, "--background", strings.Repeat("y", 2001)))
	requireStatus(t, res, report.StatusComplete)
	requireWarning(t, res, "background is long (over 2000 characters); review quality might be impacted")
}

func TestRunRuleFileResolvesIntoPrompt(t *testing.T) {
	g := writeBaseAndChange(t, false)
	g.write(".code-review/rule.json", `{"rules":[{"path":"**/*.go","rule":"Always check error returns."}]}`)
	var got string
	cs := promptRecorder(t, &got)

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if !strings.Contains(got, "### Review Checklist\nAlways check error returns.") {
		t.Errorf("checklist section missing:\n%s", got)
	}
	_ = g
}

func TestRunRuleFileIncludeExcludeWarnings(t *testing.T) {
	// include không khớp file nào: a.go bị loại kèm đúng lý do của H1 và
	// không còn file để review.
	g := writeBaseAndChange(t, false)
	g.write(".code-review/rule.json", `{"include":["zzz.go"]}`)
	cs := startChat(t, func(_ int, _ chatReq) scriptResp {
		t.Error("no LLM request expected when include excludes every file")
		return scriptResp{}
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusNoFiles)
	requireWarning(t, res, "excluded a.go: not matched by rule.json include patterns")
	_ = g
}

func TestRunAutoRuleInvalidIsUsageError(t *testing.T) {
	g := writeBaseAndChange(t, false)
	g.write(".code-review/rule.json", `{"rules":[{"path":"**/*.go","rule": BROKEN}`)
	var stdout, stderr bytes.Buffer
	cfg := runCfg(t, "http://127.0.0.1:1")
	_, err := report.Run(t.Context(), cfg, &stdout, &stderr)
	if err == nil || !strings.HasPrefix(err.Error(), "usage: invalid rule file") {
		t.Fatalf("Run() error = %v, want usage error from rule.json load", err)
	}
}

// writeGlobalRule ghi rule.json vào ~/.code-review của một home tạm và
// trỏ HOME của test vào đó.
func writeGlobalRule(t *testing.T, content string) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	p := filepath.Join(home, ".code-review", "rule.json")
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
}

func TestRunGlobalRuleResolvesIntoPrompt(t *testing.T) {
	writeBaseAndChange(t, false)
	// Không rule dự án, không --rule: tier toàn cục thay built-in.
	writeGlobalRule(t, `{"rules":[{"path":"**/*.go","rule":"Global house rule."}]}`)
	var got string
	cs := promptRecorder(t, &got)

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if !strings.Contains(got, "### Review Checklist\nGlobal house rule.") {
		t.Errorf("global rule checklist missing:\n%s", got)
	}
}

func TestRunGlobalRuleInvalidWarnsAndContinues(t *testing.T) {
	writeBaseAndChange(t, false)
	writeGlobalRule(t, `{"rules":[ BROKEN`)
	cs := promptRecorder(t, new(string))

	var stdout, stderr bytes.Buffer
	res, err := report.Run(t.Context(), runCfg(t, cs.srv.URL), &stdout, &stderr)
	if err != nil {
		t.Fatalf("Run() error = %v, want nil (invalid global file must not fail the run)", err)
	}
	requireStatus(t, res, report.StatusComplete)
	if !strings.Contains(stderr.String(), "[cr] warning: global rule file invalid:") {
		t.Errorf("global warning line missing in stderr:\n%s", stderr.String())
	}
}

func TestRunProjectRuleFileResolvesIntoPrompt(t *testing.T) {
	// Tier dự án: rule_file tương đối phân giải theo thư mục chứa rule.json
	// (repo root/.code-review).
	g := writeBaseAndChange(t, false)
	g.write(".code-review/rule.json", `{"rules":[{"path":"**/*.go","rule_file":"docs/go-rules.md"}]}`)
	g.write(".code-review/docs/go-rules.md", "Project rule from file.")
	var got string
	cs := promptRecorder(t, &got)

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if !strings.Contains(got, "### Review Checklist\nProject rule from file.") {
		t.Errorf("project rule_file content missing:\n%s", got)
	}
	_ = g
}

func TestRunGlobalRuleFileConcatOrder(t *testing.T) {
	// Tier global: rule nội dòng trước, nội dung rule_file sau (phân giải
	// tương đối theo ~/.code-review).
	writeBaseAndChange(t, false)
	home := t.TempDir()
	t.Setenv("HOME", home)
	p := filepath.Join(home, ".code-review", "rule.json")
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	if err := os.WriteFile(p, []byte(`{"rules":[{"path":"**/*.go","rule":"Global inline.","rule_file":"more.md"}]}`), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	if err := os.WriteFile(filepath.Join(home, ".code-review", "more.md"), []byte("Global from file."), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	var got string
	cs := promptRecorder(t, &got)

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusComplete)
	if !strings.Contains(got, "### Review Checklist\nGlobal inline.\n\nGlobal from file.") {
		t.Errorf("global combined checklist missing:\n%s", got)
	}
}

func TestRunGlobalRuleFilterJoinsUnion(t *testing.T) {
	// Exclude của tier toàn cục tham gia union bộ lọc: a.go bị loại kèm
	// lý do pattern và không còn file nào để review.
	writeBaseAndChange(t, false)
	writeGlobalRule(t, `{"exclude":["a.go"]}`)
	cs := startChat(t, func(_ int, _ chatReq) scriptResp {
		t.Error("no LLM request expected when the global exclude removes every file")
		return scriptResp{}
	})

	res, _, _ := runRes(t, runCfg(t, cs.srv.URL))
	requireStatus(t, res, report.StatusNoFiles)
	requireWarning(t, res, "excluded a.go: excluded by rule.json exclude pattern")
}

func TestRunProgressStartupSummaryLines(t *testing.T) {
	writeBaseAndChange(t, true)
	cs := startChat(t, func(_ int, body chatReq) scriptResp {
		if len(body.Tools) == 0 {
			return scriptResp{content: "no grouping"}
		}
		if !body.hasToolMsg() {
			resp := codeComment(comment{path: "a.go", content: "Title line\nBody text", code: "x := 1", severity: "high", category: "bug"})
			resp.prompt, resp.completion = 100, 20
			return resp
		}
		resp := taskDone("c2")
		resp.prompt, resp.completion = 50, 5
		return resp
	})
	var stdout, stderr bytes.Buffer
	res, err := report.Run(t.Context(), runCfg(t, cs.srv.URL), &stdout, &stderr)
	if err != nil {
		t.Fatalf("Run() error = %v", err)
	}
	requireStatus(t, res, report.StatusComplete)
	want := []string{
		"[cr] 2 file(s) changed, reviewing 2 (mode: workspace, effort: low)",
		"[cr] token budget: 1000000",
		"[cr] group 1/1: 2 file(s), ~48 tokens",
		"[cr] group 1/1 round 1/1",
		"[cr] group 1/1 \u25b6 code_comment (1 comment(s))",
		"[cr] group 1/1 \u2714 code_comment",
		"[cr] summary: complete \u2014 1 finding(s), ~150 prompt + ~25 completion tokens,",
	}
	// Mỗi dòng quan trọng phải xuất hiện đúng thứ tự tương đối (các dòng
	// ToolDone có duration nên chỉ khớp prefix).
	at := 0
	for _, w := range want {
		idx := strings.Index(stderr.String()[at:], w)
		if idx < 0 {
			t.Errorf("expected line %q missing or out of order:\n%s", w, stderr.String())
			continue
		}
		at += idx + len(w)
	}
	if stdout.Len() != 0 {
		t.Errorf("stdout = %q, want empty", stdout.String())
	}
}
