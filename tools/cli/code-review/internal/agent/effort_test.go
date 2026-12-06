// effort_test.go kiểm tra các vòng review theo effort preset: số hội thoại
// mỗi nhóm, inject confirmed_findings, dừng sớm, giữ finding khi vòng lỗi,
// gate budget bỏ vòng còn lại và lookahead nhân số vòng.
package agent

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/llm"
)

// commentCall dựng tool call code_comment với một finding cho a.txt.
func commentCall() llm.ToolCall {
	args := `{"comments":[{"path":"a.txt","content":"Bug in a.txt","existing_code":"+x","severity":"high","category":"bug"}]}`
	return call("c1", "code_comment", args)
}

// doneCall là task_done state DONE.
func doneCall(id string) llm.ToolCall { return call(id, "task_done", `{"state":"DONE"}`) }

func TestEffortMediumRunsTwoConversations(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "medium"
	// Vòng 1: comment + task_done (2 request); vòng 2: hội thoại mới, chỉ
	// task_done (1 request) → không finding mới → dừng sớm.
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{commentCall()}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall(strconv.Itoa(n))}}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(io.Discard))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if n := fc.reqCount(); n != 3 {
		t.Fatalf("requests = %d, want 3 (round 1: 2 loop rounds, round 2: 1)", n)
	}
	// Vòng 2 là hội thoại MỚI: messages = [system, user], user chứa
	// confirmed_findings với title của vòng 1.
	r2 := fc.req(2)
	if len(r2.Messages) != 2 || r2.Messages[0].Role != "system" || r2.Messages[1].Role != "user" {
		t.Fatalf("round 2 messages = %+v, want fresh [system, user]", r2.Messages)
	}
	u := r2.Messages[1].Content
	if !strings.Contains(u, "<confirmed_findings>") || !strings.Contains(u, "</confirmed_findings>") {
		t.Errorf("confirmed_findings block missing:\n%s", u)
	}
	if !strings.Contains(u, "1. a.txt — high — Bug in a.txt") {
		t.Errorf("prior finding line missing:\n%s", u)
	}
	if !strings.Contains(u, "Do not repeat them") {
		t.Errorf("do-not-repeat instruction missing:\n%s", u)
	}
	// GroupStat.Rounds = tổng loop rounds mọi vòng: 2 + 1.
	if res.Stats[0].Rounds != 3 {
		t.Errorf("rounds = %d, want 3", res.Stats[0].Rounds)
	}
	if len(res.Findings) != 1 {
		t.Errorf("findings = %d, want 1 (round 2 repeats nothing)", len(res.Findings))
	}
}

func TestEffortHighStopsEarlyWhenRoundAddsNoFindings(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "high"
	var buf bytes.Buffer
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{commentCall()}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall(strconv.Itoa(n))}}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(&buf))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// Vòng 2 không thêm finding → bỏ vòng 3: 3 request thay vì 4.
	if n := fc.reqCount(); n != 3 {
		t.Fatalf("requests = %d, want 3 (early stop before round 3)", n)
	}
	if !strings.Contains(buf.String(), "[cr] round 2/3 added no new findings for group 1/1; stopping early") {
		t.Errorf("early-stop log missing:\n%s", buf.String())
	}
	if res.Stats[0].Rounds != 3 {
		t.Errorf("rounds = %d, want 3", res.Stats[0].Rounds)
	}
}

func TestEffortLowRunsSingleRound(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "low"
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{commentCall()}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall(strconv.Itoa(n))}}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(io.Discard))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if n := fc.reqCount(); n != 2 {
		t.Fatalf("requests = %d, want 2 (single conversation despite findings)", n)
	}
	if res.Stats[0].Rounds != 2 || len(res.Findings) != 1 {
		t.Errorf("stats/findings = %+v %d, want 2 rounds and 1 finding", res.Stats[0], len(res.Findings))
	}
}

func TestRoundFailureKeepsEarlierFindings(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "medium"
	var buf bytes.Buffer
	// Vòng 1 tìm được 1 finding; vòng 2 request đầu fail.
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{commentCall()}}, nil
		}
		if n == 1 {
			return llm.Response{ToolCalls: []llm.ToolCall{doneCall("d")}}, nil
		}
		return llm.Response{}, errors.New("model API error: status 500")
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(&buf))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err == nil || err.Error() != "all review groups failed" {
		t.Fatalf("err = %v, want all review groups failed", err)
	}
	if n := fc.reqCount(); n != 3 {
		t.Fatalf("requests = %d, want 3 (no doomed round 2 retry after failure)", n)
	}
	if len(res.Findings) != 1 || !res.Stats[0].Failed {
		t.Errorf("findings/failed = %d %v, want 1 kept and failed", len(res.Findings), res.Stats[0].Failed)
	}
	if !strings.Contains(buf.String(), "[cr] round 2 failed for group 1/1; keeping earlier findings") {
		t.Errorf("round-failure log missing:\n%s", buf.String())
	}
}

func TestBudgetGateSkipsRemainingRounds(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "medium"
	cfg.MaxTokensBudget = 6000
	var buf bytes.Buffer
	// Vòng 1 tốn 5000 token (file_read) rồi gate budget chặn vòng 2 của
	// hội thoại; grace round vẫn chạy vì stop == stopBudget; vòng review 2
	// bị bỏ ở gate đầu vòng.
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c", "file_read", `{"file_path":"a.txt"}`)}, Usage: usage(5000, 0)}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall("g")}}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(&buf))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if n := fc.reqCount(); n != 2 {
		t.Fatalf("requests = %d, want 2 (round 1 loop + grace, round 2 skipped)", n)
	}
	if !res.BudgetStopped {
		t.Error("BudgetStopped must be true")
	}
	if !strings.Contains(buf.String(), "[cr] aggregate budget exceeded, skipping round 2 for group 1/1") {
		t.Errorf("budget-skip log missing:\n%s", buf.String())
	}
}

func TestBudgetLookaheadMultipliedByRounds(t *testing.T) {
	// Ước lượng nhóm ~2000 token; budget 8000: low (R=1) lookahead 4000 →
	// dispatch được, high (R=3) lookahead 12000 → gate trước dispatch.
	pad := make([]string, 100)
	for i := range pad {
		pad[i] = strings.Repeat("p", 80)
	}
	group := []diff.FileDiff{{
		Path: "a.txt", Status: "modified",
		Hunks: []diff.Hunk{{OldStart: 1, NewStart: 1, NewCount: len(pad), Lines: plusLines(pad)}},
	}}

	run := func(effort string) (int, error) {
		cfg := testCfg()
		cfg.Effort = effort
		cfg.MaxTokensBudget = 8000
		cfg.Concurrency = 1
		fc := &fakeClient{respFor: func(_ int, _ llm.Request) (llm.Response, error) {
			return llm.Response{ToolCalls: []llm.ToolCall{doneCall("d")}}, nil
		}}
		rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(io.Discard))
		res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{group}, gSet(group...))
		if err != nil {
			return res.BudgetGated, fmt.Errorf("review groups: %w", err)
		}
		return res.BudgetGated, nil
	}
	if gated, err := run("low"); err != nil || gated != 0 {
		t.Fatalf("low: gated=%d err=%v, want dispatch (0)", gated, err)
	}
	gated, err := run("high")
	if err != nil {
		t.Fatalf("high: err = %v (budget gate must not error)", err)
	}
	if gated != 1 {
		t.Errorf("high: BudgetGated = %d, want 1 (lookahead est×3×2 exceeds budget)", gated)
	}
}

// plusLines chuyển các text thành diff.Line kind '+'.
func plusLines(texts []string) []diff.Line {
	out := make([]diff.Line, len(texts))
	for i, s := range texts {
		out[i] = diff.Line{Kind: '+', Text: s}
	}
	return out
}

func TestProgressLineFormats(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "low"
	var buf bytes.Buffer
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "file_read", `{"file_path":"a.txt","start_line":1}`)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall("d")}, Usage: usage(12, 3)}, nil
	}}
	eng := fakeEngine{files: map[string][]string{"a.txt": {"line"}}}
	rv := NewReviewer(cfg, eng, fc, newTestResolver(), NewProgress(&buf))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	lines := strings.Split(strings.TrimRight(buf.String(), "\n"), "\n")
	// Startup/Summary do report.Run log — ở mức agent chỉ có group/round/tool.
	want := []string{
		"[cr] group 1/1: 1 file(s), ~17 tokens",
		"[cr] group 1/1 round 1/1",
		`[cr] group 1/1 ▶ file_read {"file_path":"a.txt","start_line":1}`,
	}
	for i, w := range want {
		if i >= len(lines) {
			t.Fatalf("progress output too short:\n%s", buf.String())
		}
		if !strings.HasPrefix(lines[i], w) {
			t.Errorf("line %d = %q, want prefix %q", i, lines[i], w)
		}
	}
	// Dòng ToolDone có icon ✔ và duration trong ngoặc.
	if !strings.Contains(buf.String(), "[cr] group 1/1 ✔ file_read (") {
		t.Errorf("tool-done line missing:\n%s", buf.String())
	}
	// Đúng 6 dòng: GroupStart, RoundStart, ToolStart/ToolDone của file_read
	// và ToolStart/ToolDone của task_done.
	if len(lines) != 6 {
		t.Errorf("line count = %d, want 6:\n%s", len(lines), buf.String())
	}
	_ = res
}

func TestProgressLogsToolFailures(t *testing.T) {
	cfg := testCfg()
	cfg.Effort = "low"
	var buf bytes.Buffer
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{
				call("u", "nope", `{}`),
				call("f", "task_done", `{"state":"FAILED"}`),
			}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall("d")}}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(&buf))

	if _, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x"))); err == nil {
		t.Fatal("expected error: the single group failed")
	}
	for _, want := range []string{
		"[cr] group 1/1 ✘ nope failed: unknown tool",
		"[cr] group 1/1 ✘ task_done failed: task_done reported state FAILED",
	} {
		if !strings.Contains(buf.String(), want) {
			t.Errorf("tool-fail line %q missing:\n%s", want, buf.String())
		}
	}
}

func TestProgressCodeCommentSummaryHidesContent(t *testing.T) {
	// code_comment mang quote nội dung file trong args — log chỉ được đếm
	// comment, không được chứa nội dung.
	cfg := testCfg()
	cfg.Effort = "low"
	var buf bytes.Buffer
	secret := "password = \"hunter2\""
	args := fmt.Sprintf(`{"comments":[{"path":"a.txt","content":"x","existing_code":%q,"severity":"low","category":"style"}]}`, secret)
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		if n == 0 {
			return llm.Response{ToolCalls: []llm.ToolCall{call("c1", "code_comment", args)}}, nil
		}
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall("d")}}, nil
	}}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(&buf))

	if _, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x"))); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if strings.Contains(buf.String(), secret) {
		t.Errorf("progress log leaked finding content:\n%s", buf.String())
	}
	if !strings.Contains(buf.String(), "[cr] group 1/1 ▶ code_comment (1 comment(s))") {
		t.Errorf("comment count summary missing:\n%s", buf.String())
	}
}

func TestProgressConcurrentGroupsAreLineAtomic(t *testing.T) {
	// 8 nhóm chạy song song ghi chung buffer: -race phải sạch và không có
	// dòng chen ngang (mỗi dòng bắt đầu "[cr] ").
	cfg := testCfg()
	cfg.Effort = "low"
	cfg.Concurrency = 8
	var buf bytes.Buffer
	fc := &fakeClient{respFor: func(n int, _ llm.Request) (llm.Response, error) {
		return llm.Response{ToolCalls: []llm.ToolCall{doneCall(strconv.Itoa(n))}}, nil
	}}
	groups := make([][]diff.FileDiff, 8)
	files := make([]diff.FileDiff, 8)
	for i := range groups {
		files[i] = gFile(fmt.Sprintf("f%d.txt", i), "+x")
		groups[i] = []diff.FileDiff{files[i]}
	}
	rv := NewReviewer(cfg, fakeEngine{}, fc, newTestResolver(), NewProgress(&buf))

	res, err := rv.ReviewGroups(context.Background(), groups, gSet(files...))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	for i := range res.Stats {
		if res.Stats[i].Failed {
			t.Errorf("group %d failed", i)
		}
	}
	for line := range strings.SplitSeq(buf.String(), "\n") {
		if line != "" && !strings.HasPrefix(line, "[cr] ") {
			t.Errorf("interleaved line: %q", line)
		}
	}
	// Mỗi nhóm đúng một dòng GroupStart và một dòng RoundStart.
	if got := strings.Count(buf.String(), " round 1/1"); got != 8 {
		t.Errorf("round lines = %d, want 8", got)
	}
}
