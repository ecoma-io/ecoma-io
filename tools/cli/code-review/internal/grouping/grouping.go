// Package grouping chia file thành các nhóm review vừa context window:
// heuristic theo churn, hoặc một call LLM duy nhất, mọi thất bại trả
// error để caller fallback per-file.
package grouping

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/llm"
)

const (
	churnLimit      = 200 // tổng dòng thêm+bớt để một nhóm nhỏ gộp chung
	groupFilesLimit = 10
	groupTokenCap   = 160000
	groupMaxTokens  = 1024
)

// Group chia files thành các nhóm review. Heuristic chạy trước; chỉ khi từ 4
// file trở lên và churn lớn mới gọi LLM. Trả error khi LLM lỗi hoặc output
// không cover đúng input.
func Group(ctx context.Context, c llm.Client, model string, files []diff.FileDiff) ([][]diff.FileDiff, error) {
	switch {
	case len(files) == 0:
		return nil, nil
	case len(files) < 4:
		if churn(files) < churnLimit {
			return normalize([][]int{indices(len(files))}, files)
		}
	case churn(files) < churnLimit:
		return normalize([][]int{indices(len(files))}, files)
	default:
		idxGroups, err := groupByLLM(ctx, c, model, files)
		if err != nil {
			return nil, err
		}
		return normalize(idxGroups, files)
	}
	per := make([][]int, len(files))
	for i := range files {
		per[i] = []int{i}
	}
	return normalize(per, files)
}

// groupByLLM gọi LLM một lần (không tool) và validate output.
func groupByLLM(ctx context.Context, c llm.Client, model string, files []diff.FileDiff) ([][]int, error) {
	req := llm.Request{
		Model:     model,
		Messages:  []llm.Message{{Role: "user", Content: groupingPrompt(files)}},
		MaxTokens: groupMaxTokens,
	}
	resp, err := c.Chat(ctx, req)
	if err != nil {
		return nil, fmt.Errorf("grouping request failed: %w", err)
	}
	return parseGroupResponse(resp.Content, len(files))
}

// groupingPrompt sinh prompt user liệt kê file dạng [i] path +added/-deleted.
func groupingPrompt(files []diff.FileDiff) string {
	var b strings.Builder
	b.WriteString("You are grouping changed files for code review. Files:\n\n")
	for i, f := range files {
		added, deleted := churnCounts(f)
		fmt.Fprintf(&b, "[%d] %s +%d/-%d\n", i, f.Path, added, deleted)
	}
	b.WriteString(`
Return ONLY a JSON array of groups, for example:
[{"label": "auth refactor", "files": [0, 2]}, {"label": "docs", "files": [1]}]

Rules:
- Every file index must appear in exactly one group.
- Group files that must be reviewed together (same feature, module, or coupled changes).
- Prefer fewer, focused groups.
`)
	return b.String()
}

// parseGroupResponse parse output model (chấp nhận fence ```json) và validate
// độ phủ chính xác của các index.
func parseGroupResponse(content string, n int) ([][]int, error) {
	s := strings.TrimSpace(stripFences(content))
	var raw []struct {
		Label string `json:"label"`
		Files []int  `json:"files"`
	}
	if err := json.Unmarshal([]byte(s), &raw); err != nil {
		return nil, fmt.Errorf("grouping response is not a JSON array: %w", err)
	}
	seen := make([]bool, n)
	var out [][]int
	for gi, g := range raw {
		if len(g.Files) == 0 {
			return nil, fmt.Errorf("group %d %q is empty", gi, g.Label)
		}
		for _, idx := range g.Files {
			if idx < 0 || idx >= n {
				return nil, fmt.Errorf("group %d %q references out-of-range index %d", gi, g.Label, idx)
			}
			if seen[idx] {
				return nil, fmt.Errorf("file index %d appears in more than one group", idx)
			}
			seen[idx] = true
		}
		out = append(out, g.Files)
	}
	for i, ok := range seen {
		if !ok {
			return nil, fmt.Errorf("file index %d is missing from the grouping response", i)
		}
	}
	return out, nil
}

func stripFences(s string) string {
	s = strings.TrimSpace(s)
	if !strings.HasPrefix(s, "```") {
		return s
	}
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[i+1:]
	} else {
		return ""
	}
	s = strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(s), "```"))
	return strings.TrimSpace(s)
}

// normalize áp các giới hạn sau validate: index trong nhóm tăng dần, ≤10
// file/nhóm (cắt theo mốc 10), ước lượng token ≤160000 (tách per-file), rồi
// sắp nhóm theo index nhỏ nhất.
func normalize(idxGroups [][]int, files []diff.FileDiff) ([][]diff.FileDiff, error) {
	for _, g := range idxGroups {
		sort.Ints(g)
	}
	var capped [][]int
	for _, g := range idxGroups {
		for len(g) > groupFilesLimit {
			capped = append(capped, g[:groupFilesLimit])
			g = g[groupFilesLimit:]
		}
		capped = append(capped, g)
	}
	var out [][]diff.FileDiff
	for _, g := range capped {
		if estimateTokens(g, files) > groupTokenCap {
			for _, idx := range g {
				out = append(out, []diff.FileDiff{files[idx]})
			}
			continue
		}
		group := make([]diff.FileDiff, len(g))
		for i, idx := range g {
			group[i] = files[idx]
		}
		out = append(out, group)
	}
	// Sắp theo index nhỏ nhất của mỗi nhóm để output tất định.
	order := make([]int, len(out))
	for i, g := range out {
		order[i] = len(files)
		for _, f := range g {
			if idx := indexOf(files, f); idx < order[i] {
				order[i] = idx
			}
		}
	}
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && order[j-1] > order[j]; j-- {
			order[j-1], order[j] = order[j], order[j-1]
			out[j-1], out[j] = out[j], out[j-1]
		}
	}
	return out, nil
}

func indices(n int) []int {
	out := make([]int, n)
	for i := range out {
		out[i] = i
	}
	return out
}

// indexOf tìm vị trí path của file f trong files (path là duy nhất trong diff).
func indexOf(files []diff.FileDiff, f diff.FileDiff) int {
	for i, x := range files {
		if x.Path == f.Path {
			return i
		}
	}
	return len(files)
}

func churn(files []diff.FileDiff) int {
	total := 0
	for _, f := range files {
		added, deleted := churnCounts(f)
		total += added + deleted
	}
	return total
}

func churnCounts(f diff.FileDiff) (added, deleted int) {
	for _, h := range f.Hunks {
		for _, l := range h.Lines {
			switch l.Kind {
			case '+':
				added++
			case '-':
				deleted++
			}
		}
	}
	return
}

// estimateTokens ước lượng token của diff đã render (ký tự/4).
func estimateTokens(idxGroup []int, files []diff.FileDiff) int {
	chars := 0
	for _, idx := range idxGroup {
		chars += len(renderDiff(files[idx]))
	}
	return chars / 4
}

func renderDiff(f diff.FileDiff) string {
	var b strings.Builder
	old := f.OldPath
	if old == "" {
		old = f.Path
	}
	fmt.Fprintf(&b, "diff --git a/%s b/%s\n--- a/%s\n+++ b/%s\n", old, f.Path, old, f.Path)
	for _, h := range f.Hunks {
		fmt.Fprintf(&b, "@@ -%d,%d +%d,%d @@\n", h.OldStart, h.OldCount, h.NewStart, h.NewCount)
		for _, l := range h.Lines {
			b.WriteByte(l.Kind)
			b.WriteString(l.Text)
			b.WriteByte('\n')
		}
	}
	return b.String()
}
