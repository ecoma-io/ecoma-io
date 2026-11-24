package agent

import (
	"context"
	"fmt"
	"io"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/llm"
	"ecoma.io/tools/cli/code-review/internal/rules"
	"ecoma.io/tools/cli/code-review/internal/runmeta"
)

// testCfg dựng Config mặc định cho test.
func testCfg() config.Config {
	return config.Config{
		Model: "test-model", Mode: "workspace",
		Concurrency: 4, MaxRounds: 20, MaxTokensBudget: 1_000_000,
		MaxRetries: 1, Timeout: time.Minute, DiffContext: 3,
	}
}

// newTestResolver là resolver built-in cho test (không rule.json).
func newTestResolver() rules.Resolver { return rules.NewResolver(nil, nil, nil) }

// newTestProgress là Progress bỏ vào io.Discard cho test không kiểm log.
func newTestProgress(*testing.T) *Progress { return NewProgress(io.Discard) }

// gFile dựng FileDiff một hunk các dòng '+'.
func gFile(path string, lines ...string) diff.FileDiff {
	hl := make([]diff.Line, len(lines))
	for i, l := range lines {
		hl[i] = diff.Line{Kind: '+', Text: l}
	}
	return diff.FileDiff{
		Path: path, Status: "modified",
		Hunks: []diff.Hunk{{OldStart: 1, OldCount: 0, NewStart: 1, NewCount: len(lines), Lines: hl}},
	}
}

// gSet dựng Set từ các file.
func gSet(files ...diff.FileDiff) diff.Set {
	return diff.Set{Files: files}
}

// fakeEngine trả nội dung file cố định, bỏ qua start/end.
type fakeEngine struct {
	files map[string][]string
}

func (e fakeEngine) Load(_ context.Context) (diff.Set, error) { return diff.Set{}, nil }

func (e fakeEngine) CommitMessage(_ context.Context) string { return "" }

func (e fakeEngine) ReadFile(_ context.Context, path string, _, _ int) ([]string, error) {
	lines, ok := e.files[path]
	if !ok {
		return nil, fmt.Errorf("file %q not found", path)
	}
	return lines, nil
}

// recordingEngine gói fakeEngine để ghi nhận range engine thực sự nhận được.
type recordingEngine struct {
	inner fakeEngine
	seen  map[string]int
}

func (e *recordingEngine) ReadFile(ctx context.Context, path string, start, end int) ([]string, error) {
	e.seen["start"] = start
	e.seen["end"] = end
	return e.inner.ReadFile(ctx, path, start, end)
}

func (e *recordingEngine) Load(_ context.Context) (diff.Set, error) { return diff.Set{}, nil }

func (e *recordingEngine) CommitMessage(_ context.Context) string { return "" }

// fakeClient ghi lại request và trả response theo hàm respFor; theo dõi
// số Chat đồng thời để test semaphore.
type fakeClient struct {
	mu      sync.Mutex
	reqs    []llm.Request
	respFor func(n int, req llm.Request) (llm.Response, error)
	live    atomic.Int32
	peak    int
}

func (f *fakeClient) Chat(_ context.Context, req llm.Request) (llm.Response, error) {
	n := f.live.Add(1)
	f.mu.Lock()
	if int(n) > f.peak {
		f.peak = int(n)
	}
	nth := len(f.reqs)
	f.reqs = append(f.reqs, req)
	f.mu.Unlock()
	defer f.live.Add(-1)
	return f.respFor(nth, req)
}

func (f *fakeClient) reqCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.reqs)
}

func (f *fakeClient) req(n int) llm.Request {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.reqs[n]
}

// call trả tool call shorthand.
func call(id, name, args string) llm.ToolCall {
	return llm.ToolCall{ID: id, Name: name, Arguments: args}
}

// toolMsgContent tìm nội dung tool message theo tool_call_id.
func toolMsgContent(req llm.Request, id string) (string, bool) {
	for _, m := range req.Messages {
		if m.Role == "tool" && m.ToolCallID == id {
			return m.Content, true
		}
	}
	return "", false
}

// toolNames trả tên các tool trong request.
func toolNames(tools []llm.Tool) []string {
	out := make([]string, len(tools))
	for i, t := range tools {
		out[i] = t.Name
	}
	return out
}

func TestFileReadRoundTripTruncated(t *testing.T) {
	lines := make([]string, 600)
	for i := range lines {
		lines[i] = "line " + strconv.Itoa(i)
	}
	eng := fakeEngine{files: map[string][]string{"a.txt": lines}}
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "file_read", `{"file_path":"a.txt","start_line":1,"end_line":0}`)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{call("c2", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	rv := NewReviewer(testCfg(), eng, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Stats[0].Rounds != 2 || res.ToolCalls != 2 {
		t.Fatalf("rounds=%d toolCalls=%d, want 2 and 2", res.Stats[0].Rounds, res.ToolCalls)
	}
	// Request đầu có system prompt và review_files.
	r0 := fc.req(0)
	if r0.Messages[0].Role != "system" || !strings.Contains(r0.Messages[1].Content, "### a.txt") {
		t.Fatalf("initial prompt wrong: %v / %q", r0.Messages[0].Role, r0.Messages[1].Content)
	}
	if len(r0.Tools) != 6 || r0.MaxTokens != perRequestMaxTokens {
		t.Fatalf("tools=%v maxTokens=%d", toolNames(r0.Tools), r0.MaxTokens)
	}
	// Tool result bị kẹp 500 dòng + ghi chú truncate, mỗi dòng có số "N|".
	content, ok := toolMsgContent(fc.req(1), "c1")
	if !ok {
		t.Fatal("tool message for c1 missing")
	}
	if !strings.Contains(content, "(truncated, 600 total lines") {
		t.Errorf("truncation note missing: %q", tail(content))
	}
	if !strings.Contains(content, "File: a.txt (total lines: 600) truncated: true line range: 1-500") {
		t.Errorf("header line missing: %q", strings.SplitN(content, "\n", 2)[0])
	}
	if !strings.HasPrefix(strings.SplitN(content, "\n", 2)[1], "1|line 0") {
		t.Errorf("numbering missing: %q", strings.SplitN(content, "\n", 2)[1])
	}
	if strings.Count(content, "\n") != 501 {
		t.Errorf("want header + 500 lines + note, got %d newlines", strings.Count(content, "\n"))
	}
}

func TestFileReadZeroStartEnd(t *testing.T) {
	// F6: start_line/end_line = 0 được dịch sang [1, 500] trước khi gọi engine.
	lines := make([]string, 700)
	for i := range lines {
		lines[i] = "line " + strconv.Itoa(i+1)
	}
	eng := fakeEngine{files: map[string][]string{"a.txt": lines}}
	seen := map[string]int{}
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "file_read", `{"file_path":"a.txt","start_line":0,"end_line":0}`)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{call("c2", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	// Bọc engine để ghi lại range nhận được.
	eng2 := &recordingEngine{inner: eng, seen: seen}
	rv := NewReviewer(testCfg(), eng2, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if seen["start"] != 1 || seen["end"] != 500 {
		t.Errorf("engine range = %+v, want start=1 end=500", seen)
	}
	content, ok := toolMsgContent(fc.req(1), "c1")
	if !ok {
		t.Fatal("tool message for c1 missing")
	}
	if strings.Count(content, "\n") != 501 {
		t.Errorf("want header + 500 lines, got %d newlines", strings.Count(content, "\n"))
	}
	if !strings.Contains(content, "line 1") || strings.Contains(content, "line 501") {
		t.Errorf("window wrong: head=%q", tail(content))
	}
	if len(res.Findings) != 0 || res.Stats[0].Rounds != 2 {
		t.Errorf("stats = %+v", res.Stats[0])
	}
}

func TestCodeCommentTaskDoneFlow(t *testing.T) {
	args := `{"comments":[{"path":"a.txt","content":"Title line\nBody text","suggestion_code":"fixed code","existing_code":"+x","severity":"high","category":"bug"}]}`
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "code_comment", args)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{call("c2", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.Findings) != 1 {
		t.Fatalf("findings = %d, want 1", len(res.Findings))
	}
	f := res.Findings[0]
	if f.Path != "a.txt" || f.StartLine != 0 || f.EndLine != 0 {
		t.Errorf("path/lines wrong: %q %d-%d", f.Path, f.StartLine, f.EndLine)
	}
	if f.Severity != "high" || f.Category != "bug" {
		t.Errorf("severity/category wrong: %q %q", f.Severity, f.Category)
	}
	if f.Title != "Title line" || f.Message != "Title line\nBody text" {
		t.Errorf("title/message wrong: %q %q", f.Title, f.Message)
	}
	if f.Suggestion != "fixed code" || f.ExistingCode != "+x" {
		t.Errorf("suggestion/quote wrong: %q %q", f.Suggestion, f.ExistingCode)
	}
	if res.Stats[0].Findings != 1 || res.Stats[0].Failed || res.GroupsFailed != 0 {
		t.Errorf("stats wrong: %+v failed=%d", res.Stats[0], res.GroupsFailed)
	}
	if content, _ := toolMsgContent(fc.req(1), "c1"); !strings.Contains(content, "accepted 1 finding(s), dropped 0") {
		t.Errorf("tool result = %q", content)
	}
}

func TestStopsAtMaxRoundsWithGraceRound(t *testing.T) {
	cfg := testCfg()
	cfg.MaxRounds = 3
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n < 3 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c", "file_read", `{"file_path":"a.txt"}`)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{call("d", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	eng := fakeEngine{files: map[string][]string{"a.txt": {"line"}}}
	rv := NewReviewer(cfg, eng, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if n := fc.reqCount(); n != 4 {
		t.Fatalf("requests = %d, want 3 rounds + 1 grace", n)
	}
	if res.Stats[0].Rounds != 4 {
		t.Errorf("rounds = %d, want 4 (3 loop + grace)", res.Stats[0].Rounds)
	}
	grace := fc.req(3)
	if got := toolNames(grace.Tools); len(got) != 2 {
		t.Errorf("grace tools = %v, want only code_comment + task_done", got)
	} else {
		for _, name := range got {
			if name != "code_comment" && name != "task_done" {
				t.Errorf("grace tools = %v, want only code_comment + task_done", got)
			}
		}
	}
	last := grace.Messages[len(grace.Messages)-1]
	if last.Role != "user" || last.Content != graceMessage {
		t.Errorf("grace message wrong: %q", last.Content)
	}
	if res.Stats[0].Failed {
		t.Error("group must not fail on round exhaustion")
	}
	// A4: hết round (không phải budget) không được đếm là budget stop.
	if res.BudgetStopped || res.BudgetGated != 0 {
		t.Errorf("BudgetStopped=%v BudgetGated=%d, want false/0", res.BudgetStopped, res.BudgetGated)
	}
}

func TestThreeConsecutiveEmptyRoundsStop(t *testing.T) {
	fc := &fakeClient{respFor: func(_ int, _ llm.Request) (llm.Response, error) {
		return llm.Response{Content: "I am thinking...", FinishReason: "stop"}, nil
	}}
	rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if n := fc.reqCount(); n != 3 {
		t.Fatalf("requests = %d, want 3 (stop after 3 empty rounds)", n)
	}
	if res.Stats[0].Rounds != 3 || res.Stats[0].Failed {
		t.Errorf("stats = %+v", res.Stats[0])
	}
	if len(res.Findings) != 0 {
		t.Errorf("findings = %d, want 0", len(res.Findings))
	}
	// Request sau vòng rỗng phải kèm nudge.
	second := fc.req(1)
	last := second.Messages[len(second.Messages)-1]
	if last.Role != "user" || last.Content != nudgeMessage {
		t.Errorf("nudge message missing: %+v", last)
	}
}

func TestBudgetGateStopsDispatch(t *testing.T) {
	cfg := testCfg()
	cfg.Concurrency = 1
	cfg.MaxTokensBudget = 6000
	small := gFile("a.txt", "+x")
	bigLines := make([]string, 100)
	for i := range bigLines {
		bigLines[i] = strings.Repeat("padding ", 5)
	}
	big := gFile("b.txt", bigLines...)

	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			// Vòng 1 nhóm A: tốn 5000 prompt token rồi vòng 2 bị gate.
			return llm.Response{
				ToolCalls: []llm.ToolCall{call("c1", "file_read", `{"file_path":"a.txt"}`)},
				Usage:     usage(5000, 0),
			}, nil
		}
		// Grace round của nhóm A: task_done.
		return llm.Response{ToolCalls: []llm.ToolCall{call("c2", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	eng := fakeEngine{files: map[string][]string{"a.txt": {"line"}}}
	rv := NewReviewer(cfg, eng, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{small}, {big}}, gSet(small, big))
	if err != nil {
		t.Fatalf("unexpected error: %v (partial failure must not error)", err)
	}
	if n := fc.reqCount(); n != 2 {
		t.Fatalf("requests = %d, want 2 (group B never dispatched)", n)
	}
	if !res.Stats[1].Failed || res.GroupsFailed != 1 {
		t.Errorf("group B must be marked failed: %+v failed=%d", res.Stats, res.GroupsFailed)
	}
	// A4: budget classification không dựa vào string matching.
	if res.BudgetGated != 1 {
		t.Errorf("BudgetGated = %d, want 1 (group B gated before dispatch)", res.BudgetGated)
	}
	if !res.BudgetStopped {
		t.Error("BudgetStopped must be true: group A loop stopped at the per-request budget gate")
	}
	if res.Stats[0].Failed {
		t.Error("group A must complete via grace round")
	}
	found := false
	for _, w := range res.Warnings {
		if strings.Contains(w, "token budget exhausted before dispatch of group 1") {
			found = true
		}
	}
	if !found {
		t.Errorf("budget warning missing: %v", res.Warnings)
	}
	if res.Usage.PromptTokens != 5000 {
		t.Errorf("usage = %+v, want prompt 5000", res.Usage)
	}
}

func TestTaskDoneFailedMarksGroupFailed(t *testing.T) {
	args := `{"comments":[{"path":"a.txt","content":"Found a bug","existing_code":"+x","severity":"low","category":"style"}]}`
	fc := &fakeClient{respFor: func(_ int, _ llm.Request) (llm.Response, error) {
		return llm.Response{ToolCalls: []llm.ToolCall{
			call("c1", "code_comment", args),
			call("c2", "task_done", `{"state":"FAILED"}`),
		}}, nil
	}}
	rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err == nil || err.Error() != "all review groups failed" {
		t.Fatalf("err = %v, want all review groups failed", err)
	}
	if !res.Stats[0].Failed || res.GroupsFailed != 1 {
		t.Errorf("group must be failed: %+v", res.Stats)
	}
	if len(res.Findings) != 1 {
		t.Errorf("findings must be kept after task_done FAILED, got %d", len(res.Findings))
	}
	found := false
	for _, w := range res.Warnings {
		if strings.Contains(w, "state FAILED") {
			found = true
		}
	}
	if !found {
		t.Errorf("FAILED warning missing: %v", res.Warnings)
	}
}

func TestDroppedCommentWarnings(t *testing.T) {
	args := `{"comments":[` +
		`{"path":"a.txt","content":"bad severity","existing_code":"+x","severity":"extreme","category":"bug"},` +
		`{"path":"other.txt","content":"bad path","existing_code":"+x","severity":"low","category":"bug"},` +
		`{"path":"a.txt","content":"empty quote","existing_code":"","severity":"low","category":"bug"}]}`
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "code_comment", args)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{call("c2", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(res.Findings) != 0 {
		t.Errorf("findings = %d, want 0", len(res.Findings))
	}
	for _, want := range []string{
		`invalid severity "extreme"`,
		`unchanged path "other.txt"`,
		"existing_code is empty",
	} {
		if !containsWarning(res.Warnings, want) {
			t.Errorf("warning %q missing in %v", want, res.Warnings)
		}
	}
}

func TestCommentsAsStringRepair(t *testing.T) {
	comment := `{"path":"a.txt","content":"Title","existing_code":"+x","severity":"high","category":"security"}`
	tests := []struct {
		name string
		args string
	}{
		// comments là chuỗi chứa mảng (pattern hỏng thấy ở gateway thật).
		{"comments is a string", `{"comments":` + strconv.Quote("["+comment+"]") + `}`},
		// Cả object bị bọc thêm một lớp chuỗi JSON.
		{"object double-encoded", strconv.Quote(`{"comments":[` + comment + `]}`)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
				if n == 0 {
					return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "code_comment", tt.args)}}, nil
				}
				return llm.Response{ToolCalls: []llm.ToolCall{call("c2", "task_done", `{"state":"DONE"}`)}}, nil
			}}
			rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))
			res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if len(res.Findings) != 1 {
				t.Fatalf("findings = %d, want 1 (repair must work)", len(res.Findings))
			}
			if res.Findings[0].Path != "a.txt" || res.Findings[0].Category != "security" {
				t.Errorf("finding wrong: %+v", res.Findings[0])
			}
		})
	}
}

func TestPanicIsolation(t *testing.T) {
	a := gFile("a.txt", "+a")
	b := gFile("b.txt", "+b")
	fc := &fakeClient{respFor: func(_ int, req llm.Request) (llm.Response, error) {
		toolMsgs := 0
		for _, m := range req.Messages {
			if m.Role == "tool" {
				toolMsgs++
			}
		}
		user := req.Messages[1].Content
		switch {
		case strings.Contains(user, "### a.txt") && toolMsgs == 0:
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "file_read", `{"file_path":"a.txt"}`)}}, nil
		case strings.Contains(user, "### a.txt"):
			return llm.Response{ToolCalls: []llm.ToolCall{
				call("c2", "code_comment", `{"comments":[{"path":"a.txt","content":"Bug here","existing_code":"+a","severity":"high","category":"bug"}]}`),
				call("c3", "task_done", `{"state":"DONE"}`),
			}}, nil
		default:
			return llm.Response{ToolCalls: []llm.ToolCall{call("c4", "file_read", `{"file_path":"b.txt"}`)}}, nil
		}
	}}
	eng := fakeEngine{files: map[string][]string{"a.txt": {"line"}, "b.txt": {"line"}}}
	rv := NewReviewer(testCfg(), eng, fc, newTestResolver(), newTestProgress(t)).(*reviewer)
	// Seam: file_read panic khi đọc b.txt, nhóm A vẫn chạy bình thường.
	orig := rv.tools["file_read"]
	rv.tools["file_read"] = func(ctx context.Context, c llm.ToolCall, changed map[string]bool) toolResult {
		if strings.Contains(c.Arguments, "b.txt") {
			panic("boom")
		}
		return orig(ctx, c, changed)
	}

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{a}, {b}}, gSet(a, b))
	if err != nil {
		t.Fatalf("partial panic must not fail the run: %v", err)
	}
	if res.Stats[0].Failed || res.Stats[0].Findings != 1 {
		t.Errorf("group A must complete: %+v", res.Stats[0])
	}
	if !res.Stats[1].Failed || res.GroupsFailed != 1 {
		t.Errorf("group B must be failed: %+v failed=%d", res.Stats, res.GroupsFailed)
	}
	for _, w := range res.Warnings {
		if strings.Contains(w, "panicked") {
			if strings.Contains(w, "\n") {
				t.Errorf("panic warning must be one line: %q", w)
			}
			if !strings.Contains(w, "group 1") {
				t.Errorf("panic warning must name the group: %q", w)
			}
		}
	}
	if len(res.Findings) != 1 {
		t.Errorf("findings = %d, want 1 (from group A)", len(res.Findings))
	}
}

func TestConcurrencySmoke(t *testing.T) {
	files := make([]diff.FileDiff, 4)
	for i := range files {
		files[i] = gFile("f"+strconv.Itoa(i)+".txt", "+x")
	}
	groups := make([][]diff.FileDiff, 4)
	for i, f := range files {
		groups[i] = []diff.FileDiff{f}
	}
	cfg := testCfg()
	cfg.Concurrency = 2
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		return llm.Response{ToolCalls: []llm.ToolCall{call("c"+strconv.Itoa(n), "task_done", `{"state":"DONE"}`)}, Usage: usage(10, 1)}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), groups, gSet(files...))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	for i, st := range res.Stats {
		if st.Failed || st.Rounds != 1 || st.Findings != 0 {
			t.Errorf("group %d stats = %+v", i, st)
		}
	}
	if res.Usage.PromptTokens != 40 || res.Usage.CompletionTokens != 4 {
		t.Errorf("usage = %+v, want 40/4", res.Usage)
	}
	if res.ToolCalls != 4 {
		t.Errorf("toolCalls = %d, want 4", res.ToolCalls)
	}
	if res.BudgetGated != 0 || res.BudgetStopped {
		t.Errorf("BudgetGated=%d BudgetStopped=%v, want 0/false", res.BudgetGated, res.BudgetStopped)
	}
	if fc.peak > 2 {
		t.Errorf("peak concurrency = %d, want <= 2", fc.peak)
	}
}

func TestGroupOverTokenCapFails(t *testing.T) {
	huge := gFile("a.txt", strings.Repeat("x", 700000))
	fc := &fakeClient{respFor: func(_ int, _ llm.Request) (llm.Response, error) {
		return llm.Response{ToolCalls: []llm.ToolCall{call("c", "task_done", `{"state":"DONE"}`)}}, nil
	}}
	rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{huge}}, gSet(huge))
	if err == nil || err.Error() != "all review groups failed" {
		t.Fatalf("err = %v, want all review groups failed", err)
	}
	if fc.reqCount() != 0 {
		t.Errorf("no request must be made for oversized group, got %d", fc.reqCount())
	}
	if !res.Stats[0].Failed || !containsWarning(res.Warnings, "exceeds context cap") {
		t.Errorf("stats/warnings = %+v %v", res.Stats, res.Warnings)
	}
	// A4: cap failure không phải budget gate.
	if res.BudgetGated != 0 || res.BudgetStopped {
		t.Errorf("BudgetGated=%d BudgetStopped=%v, want 0/false", res.BudgetGated, res.BudgetStopped)
	}
}

func TestReviewNoGroups(t *testing.T) {
	rv := NewReviewer(testCfg(), fakeEngine{}, &fakeClient{respFor: func(int, llm.Request) (llm.Response, error) {
		return llm.Response{}, nil
	}}, newTestResolver(), newTestProgress(t))
	res, err := rv.ReviewGroups(context.Background(), nil, gSet())
	if err != nil || res.GroupsFailed != 0 || len(res.Stats) != 0 {
		t.Fatalf("empty input: res=%+v err=%v", res, err)
	}
}

func TestDeterministicMergeOrder(t *testing.T) {
	// Nhóm 0 chậm, nhóm 1 nhanh — hoàn thành theo thứ tự ngược chỉ số.
	// Findings phải ghép theo thứ tự nhóm (0 trước 1) bất kể hoãn giờ.
	release := make(chan struct{})
	comment := `{"comments":[{"path":"%s","content":"Found %s","existing_code":"+%s","severity":"high","category":"bug"}]}`
	fc := &fakeClient{respFor: func(_ int, req llm.Request) (llm.Response, error) {
		if strings.Contains(req.Messages[1].Content, "### a.txt") {
			<-release // nhóm 0 bị treo, hoàn thành sau nhóm 1
		}
		path := req.Messages[1].Content
		name := "a.txt"
		if strings.Contains(path, "### b.txt") {
			name = "b.txt"
		}
		return llm.Response{ToolCalls: []llm.ToolCall{
			call("c1", "code_comment", fmt.Sprintf(comment, name, name, name)),
			call("c2", "task_done", `{"state":"DONE"}`),
		}}, nil
	}}
	a := gFile("a.txt", "+a")
	b := gFile("b.txt", "+b")
	eng := fakeEngine{files: map[string][]string{"a.txt": {"line"}, "b.txt": {"line"}}}
	rv := NewReviewer(testCfg(), eng, fc, newTestResolver(), newTestProgress(t))

	go func() {
		time.Sleep(50 * time.Millisecond)
		close(release)
	}()
	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{a}, {b}}, gSet(a, b))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// Thứ tự findings phải là [a.txt, b.txt] theo chỉ số nhóm, không phải hoàn thành.
	if len(res.Findings) != 2 {
		t.Fatalf("findings = %d, want 2", len(res.Findings))
	}
	if res.Findings[0].Path != "a.txt" || res.Findings[1].Path != "b.txt" {
		t.Errorf("findings order = %v %v, want a.txt then b.txt", res.Findings[0].Path, res.Findings[1].Path)
	}
	if res.ToolCalls != 4 {
		t.Errorf("toolCalls = %d, want 4", res.ToolCalls)
	}
}

// ---------- helpers ----------

// usage dựng runmeta.Usage shorthand.
func usage(prompt, completion int64) runmeta.Usage {
	return runmeta.Usage{PromptTokens: prompt, CompletionTokens: completion}
}

func containsWarning(ws []string, substr string) bool {
	for _, w := range ws {
		if strings.Contains(w, substr) {
			return true
		}
	}
	return false
}

func tail(s string) string {
	if len(s) > 120 {
		return s[len(s)-120:]
	}
	return s
}
