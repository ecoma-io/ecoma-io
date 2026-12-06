// Package report tổng hợp kết quả một lần chạy review và quyết định exit
// code của CLI.
package report

import (
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"

	"ecoma.io/tools/cli/code-review/internal/agent"
	"ecoma.io/tools/cli/code-review/internal/anchor"
	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/grouping"
	"ecoma.io/tools/cli/code-review/internal/llm"
	"ecoma.io/tools/cli/code-review/internal/rules"
	"ecoma.io/tools/cli/code-review/internal/runmeta"
	"ecoma.io/tools/cli/code-review/internal/selection"
)

// Status là trạng thái kết thúc của lần chạy.
type Status string

// Trạng thái kết thúc của một lần chạy review; ExitCode quyết định exit
// code tương ứng.
const (
	StatusComplete      Status = "complete"
	StatusPartialBudget Status = "partial-budget"
	StatusPartialFailed Status = "partial-failed"
	StatusFailed        Status = "failed"
	StatusNoFiles       Status = "no-files"
)

// Usage là alias của runmeta.Usage: llm/agent/report dùng chung một type
// qua package lá runmeta nên không ai import ai, tránh chu trình import.
type Usage = runmeta.Usage

// GroupStat là alias của runmeta.GroupStat, cùng lý do Usage.
type GroupStat = runmeta.GroupStat

// RunResult là kết quả đầy đủ của một lần chạy review.
//
// Bất biến về nội dung: Warnings không bao giờ chứa prompt, output của
// tool hay secret, chỉ các dòng trạng thái tiếng Anh do chính report
// sinh ra (file bị loại, finding bị drop) và warnings của agent (cũng
// là chuỗi tiếng Anh do ta kiểm soát).
type RunResult struct {
	Status    Status
	Findings  []finding.Finding
	Warnings  []string
	Usage     Usage
	ToolCalls int
	Groups    []GroupStat
}

// ExitCode ánh xạ RunResult sang exit code: chạy xong hoặc không còn file
// để review thì 0, có thất bại thì 1 (bao gồm cả status lạ, fail-safe).
func ExitCode(r RunResult) int {
	switch r.Status {
	case StatusComplete, StatusPartialBudget, StatusNoFiles:
		return 0
	case StatusPartialFailed, StatusFailed:
		return 1
	default:
		return 1
	}
}

// maxExcludedLines là trần số dòng "excluded" đưa vào warnings để không
// tràn output khi repo có hàng trăm file bị loại.
const maxExcludedLines = 20

// softBackgroundRunes là trần mềm của background: vượt ngưỡng chỉ cảnh
// báo, không lỗi (trần cứng 8000 rune do config chặn trước).
const softBackgroundRunes = 2000

// Run điều phối một lần review đầy đủ: kiểm tra cấu hình, tải diff, nạp
// rule.json (tường minh qua --rule, auto qua .code-review/rule.json ở repo
// root), chọn file, chia nhóm qua LLM (fallback per-file), phân giải ngữ
// cảnh nghiệp vụ (commit mode rỗng thì fallback message của commit đã
// seal), chạy vòng review agent với log tiến trình ra stderr, neo dòng
// từng finding, validate, dedup rồi phân loại trạng thái cuối. stdout không
// bao giờ được ghi: mọi output người dùng do renderer của internal/output
// đảm nhiệm; stderr chỉ nhận dòng tiến trình "[cr] ...".
func Run(ctx context.Context, cfg config.Config, _ io.Writer, stderr io.Writer) (RunResult, error) {
	started := time.Now()
	if cfg.BaseURL == "" || cfg.APIKey == "" {
		return RunResult{}, errors.New("usage: --base-url and --api-key (or CODE_REVIEW_BASE_URL / CODE_REVIEW_API_KEY env) are required")
	}
	eng, err := diff.NewEngine(cfg)
	if err != nil {
		return RunResult{}, fmt.Errorf("new diff engine: %w", err)
	}
	set, err := eng.Load(ctx)
	if err != nil {
		return RunResult{}, fmt.Errorf("load diff: %w", err)
	}
	// Progress dựng sớm để log cảnh báo rule toàn cục đúng định dạng
	// "[cr] ..."; dòng Startup vẫn được ghi sau khi chọn lọc và chia nhóm.
	progress := agent.NewProgress(stderr)
	// Rule config: --rule thắng rule.json auto ở repo root, rồi đến tier
	// toàn cục ~/.code-review/rule.json. File auto tồn tại nhưng hỏng là
	// usage error; global hỏng chỉ log warning và bỏ qua vì là ambient
	// config, user có thể không kiểm soát $HOME trong CI.
	var custom, project, global *rules.FileConfig
	if cfg.Rule != "" {
		fc, err := rules.LoadFile(cfg.Rule)
		if err != nil {
			//nolint:wrapcheck // lỗi đã mang ngữ cảnh đầy đủ và tiền tố
			// "usage:" là hợp đồng exit code 2; wrap thêm sẽ phá tiền tố.
			return RunResult{}, err
		}
		custom = &fc
	} else if p, ok := rules.AutoFile(); ok {
		fc, err := rules.LoadFile(p)
		if err != nil {
			//nolint:wrapcheck // lỗi đã mang ngữ cảnh đầy đủ và tiền tố
			// "usage:" là hợp đồng exit code 2; wrap thêm sẽ phá tiền tố.
			return RunResult{}, err
		}
		project = &fc
	}
	if p, ok := rules.GlobalFile(); ok {
		fc, err := rules.LoadFile(p)
		if err != nil {
			progress.Infof("warning: global rule file invalid: %v", err)
		} else {
			global = &fc
		}
	}
	resolver := rules.NewResolver(custom, project, global)
	var filter rules.Filter
	for _, fc := range []*rules.FileConfig{custom, project, global} {
		if fc == nil {
			continue
		}
		filter.Include = append(filter.Include, fc.Include...)
		filter.Exclude = append(filter.Exclude, fc.Exclude...)
	}
	reviewed, excludedSel := selection.Select(set.Files, filter)
	warnings := excludedWarnings(set.Excluded, excludedSel)
	if len(reviewed) == 0 {
		return RunResult{Status: StatusNoFiles, Warnings: warnings}, nil
	}
	// Ngữ cảnh nghiệp vụ: commit mode không có --background/--background-file
	// thì fallback message của commit đã seal. Tag của khung injection là
	// usage error vì phá khung prompt; trần mềm 2000 ký tự chỉ cảnh báo.
	if cfg.Background == "" && cfg.Mode == "commit" {
		cfg.Background = eng.CommitMessage(ctx)
	}
	for _, tag := range []string{"<requirement_background>", "</requirement_background>"} {
		if strings.Contains(cfg.Background, tag) {
			return RunResult{}, fmt.Errorf("usage: background must not contain %q", tag)
		}
	}
	if utf8.RuneCountInString(cfg.Background) > softBackgroundRunes {
		warnings = append(warnings, "background is long (over 2000 characters); review quality might be impacted")
	}
	client := llm.NewClient(cfg.BaseURL, cfg.APIKey, cfg.Timeout, cfg.MaxRetries)
	groups, gerr := grouping.Group(ctx, client, cfg.Model, reviewed)
	if gerr != nil {
		groups = perFileGroups(reviewed)
		warnings = append(warnings, fmt.Sprintf("semantic grouping failed: %v — falling back to per-file review", gerr))
	}
	progress.Startup(len(set.Files), len(reviewed), cfg.Mode, cfg.Effort, cfg.MaxTokensBudget)
	res, rerr := agent.NewReviewer(cfg, eng, client, resolver, progress).ReviewGroups(ctx, groups, set)
	if rerr != nil {
		warnings = append(warnings, fmt.Sprintf("review failed: %v", rerr))
	}
	warnings = append(warnings, res.Warnings...)
	findings, drops := anchorFindings(res.Findings, set.Files)
	warnings = append(warnings, drops...)
	status := classifyStatus(rerr, res)
	progress.Summary(string(status), len(findings), res.Usage.PromptTokens, res.Usage.CompletionTokens, time.Since(started))
	return RunResult{
		Status:    status,
		Findings:  findings,
		Warnings:  warnings,
		Usage:     res.Usage,
		ToolCalls: res.ToolCalls,
		Groups:    res.Stats,
	}, nil
}

// perFileGroups trả một nhóm cho mỗi file, fallback tất định khi
// grouping semantic thất bại.
func perFileGroups(files []diff.FileDiff) [][]diff.FileDiff {
	groups := make([][]diff.FileDiff, len(files))
	for i, f := range files {
		groups[i] = []diff.FileDiff{f}
	}
	return groups
}

// classifyStatus quyết định trạng thái cuối: agent lỗi →
// failed; còn nhóm thất bại thật (không tính nhóm bị budget gate) →
// partial-failed; có nhóm bị gate hoặc dừng vì budget → partial-budget;
// ngược lại complete.
func classifyStatus(rerr error, res agent.Result) Status {
	switch {
	case rerr != nil:
		return StatusFailed
	case res.GroupsFailed-res.BudgetGated > 0:
		return StatusPartialFailed
	case res.BudgetGated > 0 || res.BudgetStopped:
		return StatusPartialBudget
	}
	return StatusComplete
}

// excludedWarnings sinh các dòng "excluded <path>: <reason>", gộp danh
// sách của Load và của selection, tối đa 20 dòng kèm dòng "... and N more
// excluded files".
func excludedWarnings(lists ...[]diff.ExcludedFile) []string {
	var all []diff.ExcludedFile
	for _, l := range lists {
		all = append(all, l...)
	}
	n := len(all)
	if n == 0 {
		return nil
	}
	limit := min(n, maxExcludedLines)
	out := make([]string, 0, limit+1)
	for _, e := range all[:limit] {
		out = append(out, fmt.Sprintf("excluded %s: %s", e.Path, e.Reason))
	}
	if n > limit {
		out = append(out, fmt.Sprintf("... and %d more excluded files", n-limit))
	}
	return out
}

// anchorFindings neo từng finding về dòng thật của file đích, validate
// rồi dedup; trả về findings cuối cùng và các warning theo thứ tự finding
// gốc (renderers tự sắp xếp khi xuất).
func anchorFindings(findings []finding.Finding, all []diff.FileDiff) ([]finding.Finding, []string) {
	byPath := make(map[string]diff.FileDiff, len(all))
	for _, f := range all {
		byPath[f.Path] = f
	}
	var (
		out      []finding.Finding
		warnings []string
		seen     = map[dedupKey]bool{}
	)
	for _, f := range findings {
		fd, ok := byPath[f.Path]
		if !ok {
			warnings = append(warnings, fmt.Sprintf("finding dropped: unknown path %q", f.Path))
			continue
		}
		path, start, end, ok := anchor.Anchor(f.ExistingCode, fd, all)
		if !ok {
			warnings = append(warnings, "finding dropped: could not anchor quote in "+f.Path)
			continue
		}
		// Tái định vị cross-file: validate theo FileDiff của file đích.
		target, ok := byPath[path]
		if !ok {
			target = fd // không thể xảy ra: path luôn lấy từ all
		}
		f.Path, f.StartLine, f.EndLine = path, start, end
		if err := finding.Validate(f, len(target.NewContent), anchorLines(target)); err != nil {
			warnings = append(warnings, fmt.Sprintf("finding dropped: %s: %v", path, err))
			continue
		}
		key := dedupKey{path: path, ruleID: f.RuleID(), quote: strings.TrimSpace(f.ExistingCode), start: start}
		if seen[key] {
			warnings = append(warnings, fmt.Sprintf("duplicate finding dropped at %s:%d", path, start))
			continue
		}
		seen[key] = true
		out = append(out, f)
	}
	return out, warnings
}

// dedupKey định danh finding trùng lặp theo spec: (path, rule, quote đã
// trim, dòng bắt đầu).
type dedupKey struct {
	path, ruleID, quote string
	start               int
}

// anchorLines dựng LineSet mọi số dòng new-side của hunks fd (Kind ' '
// và '+', counter chạy như anchor); finding phải neo ít nhất một dòng
// vào diff thật thì annotation PR mới hiển thị được.
func anchorLines(fd diff.FileDiff) finding.LineSet {
	ls := finding.LineSet{}
	for _, h := range fd.Hunks {
		no := h.NewStart
		for _, l := range h.Lines {
			if l.Kind == ' ' || l.Kind == '+' {
				ls[no] = true
				no++
			}
		}
	}
	return ls
}
