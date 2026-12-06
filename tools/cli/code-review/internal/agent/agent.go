// Package agent chạy vòng review bounded, read-only cho từng nhóm file:
// vòng hội thoại với LLM, tool chỉ đọc, gate token budget, cô lập panic
// theo nhóm, và semaphore concurrency.
package agent

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"runtime/debug"
	"strconv"
	"strings"
	"sync"
	"time"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/llm"
	"ecoma.io/tools/cli/code-review/internal/rules"
	"ecoma.io/tools/cli/code-review/internal/runmeta"
)

// Result tổng hợp kết quả review của mọi nhóm.
type Result struct {
	Findings     []finding.Finding
	Stats        []runmeta.GroupStat
	Usage        runmeta.Usage
	ToolCalls    int
	Warnings     []string
	GroupsFailed int
	// BudgetGated đếm nhóm không bao giờ được dispatch vì lookahead budget
	// trip; report.Run phân biệt partial-budget qua trường này thay vì match
	// chuỗi warning.
	BudgetGated int
	// BudgetStopped là true nếu vòng của ít nhất một nhóm dừng vì gate
	// budget trước request (không phải task_done hay hết round).
	BudgetStopped bool
}

// Reviewer là contract review các nhóm file đã chia.
type Reviewer interface {
	ReviewGroups(ctx context.Context, groups [][]diff.FileDiff, set diff.Set) (Result, error)
	// RunTool thực thi tool name với arguments JSON và trả nội dung phản
	// hồi cho model; seam cho integration test chạy tool thật ngoài hội
	// thoại LLM.
	RunTool(ctx context.Context, name, arguments string) string
}

const (
	perRequestMaxTokens = 4096
	budgetMargin        = 4096   // trù thêm khi gate budget trước mỗi request
	groupTokenCap       = 160000 // trần token ước lượng của một nhóm
	maxEmptyRounds      = 3      // số vòng liên tiếp không tool call được chấp nhận
)

// Lý do vòng review dừng, quyết định grace round có chạy không.
const (
	stopTaskDone = "task_done"
	stopBudget   = "budget"
	stopEmpty    = "empty"
	stopError    = "error" // lỗi request Chat: nhóm đã fail, không grace round
)

// reviewer hiện thực Reviewer; các trường immutable sau khi dựng nên an
// toàn khi dùng đồng thời.
type reviewer struct {
	cfg      config.Config
	eng      diff.Engine
	client   llm.Client
	repoRoot string // thư mục gốc của repo (git rev-parse --show-toplevel), chạy git ở đây
	// resolver phân giải văn bản rule cho prompt checklist; progress ghi
	// log tiến trình ra stderr (nil-safe chỉ qua NewProgress của caller).
	resolver rules.Resolver
	progress *Progress
	// set là Set của lần chạy, gán khi ReviewGroups bắt đầu; chỉ đọc
	// sau khi Load nên mọi goroutine đọc đồng thời là an toàn. file_read_diff
	// render diff từ đây thay vì gọi git lại.
	set diff.Set
	// tools là seam tiêm handler cho test (panic isolation, fake tool).
	tools map[string]toolHandler
}

// NewReviewer dựng Reviewer từ config, engine diff, client LLM, resolver
// rule và progress log. Khám phá repo root một lần để code_search chạy git
// ở đúng nơi bất kể CWD của process.
func NewReviewer(cfg config.Config, eng diff.Engine, client llm.Client, resolver rules.Resolver, progress *Progress) Reviewer {
	r := &reviewer{cfg: cfg, eng: eng, client: client, resolver: resolver, progress: progress}
	r.tools = map[string]toolHandler{
		"task_done":      r.toolTaskDone,
		"code_comment":   r.toolCodeComment,
		"file_read":      r.toolFileRead,
		"file_read_diff": r.toolFileReadDiff,
		"code_search":    r.toolCodeSearch,
		"file_find":      r.toolFileFind,
	}
	if out, err := exec.CommandContext(context.Background(), "git", "rev-parse", "--show-toplevel").Output(); err == nil { // shortcut: constructor has no ctx, upgrade if a ctx can be threaded into NewReviewer
		r.repoRoot = strings.TrimSpace(string(out))
	}
	// shortcut: nếu không thuộc repo nào, repoRoot để trống và code_search chạy
	// tại CWD (hành vi cũ, chỉ xảy ra ngoài bối cảnh CLI chạy từ repo root).
	return r
}

// effortRounds ánh xạ effort preset sang số vòng review (hội thoại agent
// mới) mỗi nhóm; giá trị lạ (chỉ xảy ra khi Config dựng tay ngoài Parse)
// coi như một vòng — bảo thủ.
func effortRounds(effort string) int {
	switch effort {
	case "high":
		return 3
	case "medium":
		return 2
	default:
		return 1
	}
}

// ReviewGroups review các nhóm song song với semaphore cfg.Concurrency.
// err khác nil chỉ khi mọi nhóm đã dispatch đều fail hoặc lỗi setup; thất bại
// từng phần hiện qua Stats[i].Failed và GroupsFailed.
func (r *reviewer) ReviewGroups(ctx context.Context, groups [][]diff.FileDiff, set diff.Set) (Result, error) {
	var res Result
	if len(groups) == 0 {
		return res, nil
	}
	r.set = set
	changed := map[string]bool{}
	for _, f := range set.Files {
		changed[f.Path] = true
	}
	res.Stats = make([]runmeta.GroupStat, len(groups))
	for i, g := range groups {
		for _, f := range g {
			res.Stats[i].Files = append(res.Stats[i].Files, f.Path)
		}
	}

	var (
		mu         sync.Mutex
		sem        = make(chan struct{}, r.cfg.Concurrency)
		wg         sync.WaitGroup
		dispatched = make([]bool, len(groups))
		results    = make([]groupRun, len(groups)) // chỉ nhóm idx ghi vào slot của nó
		rounds     = effortRounds(r.cfg.Effort)
	)
	fail := func(i int, gated bool, format string, args ...any) {
		mu.Lock()
		defer mu.Unlock()
		results[i].failed = true
		res.Stats[i].Failed = true
		if gated {
			res.BudgetGated++
		}
		res.Warnings = append(res.Warnings, fmt.Sprintf(format, args...))
	}

	for i := range groups {
		select {
		case sem <- struct{}{}:
		case <-ctx.Done():
			// Hủy giữa lúc dispatch: nhóm chưa chạy đánh dấu fail.
			fail(i, false, "group %d not dispatched: %v", i, ctx.Err())
			continue
		}
		// Lookahead: usage hiện tại + ước lượng nhóm nhân số vòng review
		// (chars/4 × 2 cho prompt+completion, × R vòng).
		mu.Lock()
		used := res.Usage.PromptTokens + res.Usage.CompletionTokens
		mu.Unlock()
		est := EstimateGroupTokens(groups[i])
		lookahead := used + est*int64(rounds)*2
		if lookahead > r.cfg.MaxTokensBudget {
			fail(i, true, "token budget exhausted before dispatch of group %d", i)
			<-sem
			continue
		}
		r.progress.GroupStart(i+1, len(groups), len(groups[i]), est)
		dispatched[i] = true
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			defer func() { <-sem }()
			defer func() {
				if rec := recover(); rec != nil {
					mu.Lock()
					results[i].failed = true
					results[i].warnings = append(results[i].warnings, fmt.Sprintf("group %d panicked: %v at %s", i, rec, topFrame(debug.Stack())))
					mu.Unlock()
				}
			}()
			results[i] = r.runGroup(ctx, i, len(groups), groups[i], set, changed, &res, &mu)
		}(i)
	}
	wg.Wait()

	// Ghép theo thứ tự nhóm để output tác động không phụ thuộc hoãn giờ
	// hoàn thành goroutine (tác động: thứ tự findings trong SARIF).
	for i := range groups {
		run := results[i]
		res.Stats[i].Rounds = run.rounds
		res.Stats[i].Findings = len(run.findings)
		res.Stats[i].Failed = run.failed
		if run.failed {
			res.GroupsFailed++
		}
		if run.budgetStopped {
			res.BudgetStopped = true
		}
		res.Findings = append(res.Findings, run.findings...)
		res.Warnings = append(res.Warnings, run.warnings...)
	}

	disp, failed := 0, 0
	for i := range groups {
		if dispatched[i] {
			disp++
			if results[i].failed {
				failed++
			}
		}
	}
	if disp > 0 && disp == failed {
		return res, errors.New("all review groups failed")
	}
	return res, nil
}

// groupRun giữ trạng thái cục bộ của một nhóm đang chạy; findings/warnings
// gộp vào Result khi nhóm kết thúc (bị panic thì phần chạy dở bị bỏ).
type groupRun struct {
	findings      []finding.Finding
	warnings      []string
	rounds        int
	failed        bool
	budgetStopped bool
}

// runGroup chạy R vòng review tuần tự cho một nhóm (R theo effort): mỗi
// vòng là một hội thoại agent mới với cùng cơ chế bounded loop cũ; finding
// các vòng trước được inject vào prompt vòng sau (confirmed_findings) và
// gộp theo thứ tự vòng. Dừng sớm khi một vòng hoàn chỉnh không thêm finding
// nào, khi vòng fail (lỗi request) hoặc khi gate budget; grace round giữ
// nguyên ngữ nghĩa trong phạm vi từng vòng.
func (r *reviewer) runGroup(ctx context.Context, idx, total int, group []diff.FileDiff, set diff.Set, changed map[string]bool, res *Result, mu *sync.Mutex) groupRun {
	run := groupRun{}
	est := EstimateGroupTokens(group)
	if est >= groupTokenCap {
		// Bảo vệ thủ công: grouping đảm bảo trần này, sai thì fail nhóm.
		run.failed = true
		run.warnings = append(run.warnings, fmt.Sprintf("group %d exceeds context cap: %d estimated tokens", idx, est))
		return run
	}
	// Nhãn nhóm trong log tiến trình đánh số từ 1 cho dễ đọc; warning output
	// vẫn dùng idx gốc.
	label := fmt.Sprintf("%d/%d", idx+1, total)
	rctx := context.WithValue(ctx, groupLabelKey{}, label)
	maxReviewRounds := effortRounds(r.cfg.Effort)

	var prior []finding.Finding
	for reviewRound := 1; reviewRound <= maxReviewRounds; reviewRound++ {
		if r.overBudget(res, mu) {
			// Gate budget trước khi mở vòng mới: giữ finding các vòng trước,
			// bỏ qua vòng còn lại nhưng nhóm không fail.
			r.progress.Infof("aggregate budget exceeded, skipping round %d for group %s", reviewRound, label)
			break
		}
		r.progress.RoundStart(idx+1, total, reviewRound, maxReviewRounds)
		before := len(run.findings)
		r.runConversation(rctx, idx, group, set, changed, res, mu, &run, prior)

		if run.failed {
			// Vòng fail (lỗi request hoặc model khai FAILED): giữ finding
			// các vòng trước, bỏ các vòng còn lại.
			r.progress.Infof("round %d failed for group %s; keeping earlier findings", reviewRound, label)
			break
		}
		prior = append(prior, run.findings[before:]...)
		if run.budgetStopped {
			// Gate budget đã trip trong hội thoại: các vòng review còn lại
			// bị bỏ, nhóm không fail (giữ nguyên BudgetStopped để phân loại).
			if reviewRound < maxReviewRounds {
				r.progress.Infof("aggregate budget exceeded, skipping round %d for group %s", reviewRound+1, label)
			}
			break
		}
		// Dừng sớm: vòng vừa hoàn thành không thêm finding mới nào (ở vòng
		// cuối thì dừng tự nhiên, không log "stopping early").
		if len(run.findings) == before {
			if reviewRound < maxReviewRounds {
				r.progress.Infof("round %d/%d added no new findings for group %s; stopping early",
					reviewRound, maxReviewRounds, label)
			}
			break
		}
	}
	return run
}

// runConversation chạy một hội thoại agent bounded (cơ chế cũ) cho một vòng
// review: đến khi task_done, hết round, hết budget, 3 vòng rỗng liên tiếp,
// hoặc lỗi request; kèm grace round cuối.
func (r *reviewer) runConversation(ctx context.Context, idx int, group []diff.FileDiff, set diff.Set, changed map[string]bool, res *Result, mu *sync.Mutex, run *groupRun, prior []finding.Finding) {
	msgs := []llm.Message{
		{Role: "system", Content: systemPrompt()},
		{Role: "user", Content: userPrompt(r.cfg, group, otherFiles(set, group), prior, r.resolver)},
	}
	stop := ""
	consecutiveEmpty := 0
	for round := 1; round <= r.cfg.MaxRounds; round++ {
		if r.overBudget(res, mu) {
			stop = stopBudget
			run.budgetStopped = true
			break
		}
		resp, err := r.client.Chat(ctx, llm.Request{
			Model: r.cfg.Model, Messages: msgs, Tools: allTools(), MaxTokens: perRequestMaxTokens,
		})
		if err != nil {
			// Grace round chỉ dành cho hết round hoặc budget; lỗi request
			// fail cả nhóm luôn, không gửi thêm request không có hy vọng.
			run.failed = true
			run.warnings = append(run.warnings, fmt.Sprintf("group %d request failed: %v", idx, err))
			stop = stopError
			break
		}
		r.mergeUsage(resp, res, mu)
		run.rounds++
		if len(resp.ToolCalls) == 0 {
			msgs = append(msgs,
				llm.Message{Role: "assistant", Content: resp.Content},
				llm.Message{Role: "user", Content: nudgeMessage})
			consecutiveEmpty++
			if consecutiveEmpty >= maxEmptyRounds {
				stop = stopEmpty
				break
			}
			continue
		}
		consecutiveEmpty = 0
		msgs = append(msgs, llm.Message{Role: "assistant", Content: resp.Content, ToolCalls: resp.ToolCalls})
		if r.processCalls(ctx, resp.ToolCalls, changed, &msgs, run, idx) {
			stop = stopTaskDone
			break
		}
	}

	// Grace round khi vòng dừng vì hết round hoặc gate budget (không phải
	// task_done): một request cuối chỉ còn code_comment + task_done.
	if stop == "" || stop == stopBudget {
		mu.Lock()
		used := res.Usage.PromptTokens + res.Usage.CompletionTokens
		mu.Unlock()
		if used < r.cfg.MaxTokensBudget {
			msgs = append(msgs, llm.Message{Role: "user", Content: graceMessage})
			resp, err := r.client.Chat(ctx, llm.Request{
				Model: r.cfg.Model, Messages: msgs, Tools: graceTools(), MaxTokens: perRequestMaxTokens,
			})
			if err != nil {
				run.failed = true
				run.warnings = append(run.warnings, fmt.Sprintf("group %d grace round failed: %v", idx, err))
			} else {
				r.mergeUsage(resp, res, mu)
				run.rounds++
				msgs = append(msgs, llm.Message{Role: "assistant", Content: resp.Content, ToolCalls: resp.ToolCalls})
				r.processCalls(ctx, resp.ToolCalls, changed, &msgs, run, idx)
			}
		}
	}
}

// processCalls thực thi mọi tool call trong một response, nối tool message
// vào hội thoại; trả true khi model gọi task_done.
func (r *reviewer) processCalls(ctx context.Context, calls []llm.ToolCall, changed map[string]bool, msgs *[]llm.Message, run *groupRun, idx int) bool {
	done := false
	for _, call := range calls {
		tr := r.execTool(ctx, call, changed)
		*msgs = append(*msgs, llm.Message{Role: "tool", ToolCallID: call.ID, Content: tr.content})
		run.findings = append(run.findings, tr.findings...)
		for _, w := range tr.warnings {
			run.warnings = append(run.warnings, fmt.Sprintf("group %d: %s", idx, w))
		}
		if tr.stop {
			done = true
			run.failed = run.failed || tr.failed
		}
	}
	return done
}

// execTool điều phối một tool call kèm log tiến trình (start/done/fail,
// nhãn nhóm lấy từ context); tool lạ trả lỗi trong tool result.
func (r *reviewer) execTool(ctx context.Context, call llm.ToolCall, changed map[string]bool) toolResult {
	label := groupLabel(ctx)
	h, ok := r.tools[call.Name]
	if !ok {
		err := errors.New("unknown tool")
		r.progress.ToolFail(label, call.Name, err)
		return toolResult{content: fmt.Sprintf("unknown tool %q", call.Name)}
	}
	start := time.Now()
	r.progress.ToolStart(label, call.Name, toolCallSummary(call))
	tr := h(ctx, call, changed)
	if tr.failed {
		r.progress.ToolFail(label, call.Name, errors.New("task_done reported state FAILED"))
	} else {
		r.progress.ToolDone(label, call.Name, time.Since(start))
	}
	return tr
}

// toolCallSummary tóm tắt arguments tool cho log: code_comment chỉ hiện
// số comment (nội dung finding không được vào log); tool khác hiện tối đa
// 120 rune arguments (path/range thôi, không nội dung file).
func toolCallSummary(call llm.ToolCall) string {
	if call.Name == "code_comment" {
		return "(" + strconv.Itoa(strings.Count(call.Arguments, `"path":`)) + " comment(s))"
	}
	s := strings.Join(strings.Fields(strings.TrimSpace(call.Arguments)), " ")
	if len(s) > 120 {
		return s[:120]
	}
	return s
}

// mergeUsage cộng dồn usage và tool calls vào Result (ngay sau mỗi response
// để gate budget của nhóm khác thấy số mới).
func (r *reviewer) mergeUsage(resp llm.Response, res *Result, mu *sync.Mutex) {
	mu.Lock()
	defer mu.Unlock()
	res.Usage.PromptTokens += resp.Usage.PromptTokens
	res.Usage.CompletionTokens += resp.Usage.CompletionTokens
	res.ToolCalls += len(resp.ToolCalls)
}

// overBudget là gate trước mỗi request: usage hiện tại + margin > budget.
func (r *reviewer) overBudget(res *Result, mu *sync.Mutex) bool {
	mu.Lock()
	defer mu.Unlock()
	used := res.Usage.PromptTokens + res.Usage.CompletionTokens
	return used+budgetMargin > r.cfg.MaxTokensBudget
}

// topFrame lấy frame đầu tiên của stack (bỏ dòng "goroutine N [running]:").
func topFrame(stack []byte) string {
	lines := strings.Split(string(stack), "\n")
	if len(lines) > 1 {
		return strings.TrimSpace(lines[1])
	}
	return "unknown"
}
