// tools.go khai báo toolset read-only và handler của từng tool.
// toolHandler là seam tiêm cho test; signature cố ý phẳng.

package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"time"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/llm"
)

// toolResult là kết quả thực thi một tool call.
type toolResult struct {
	content  string
	findings []finding.Finding
	warnings []string
	stop     bool // task_done
	failed   bool // task_done với state FAILED
}

// toolHandler thực thi một tool call; changed là tập path đã đổi của Set.
type toolHandler func(ctx context.Context, call llm.ToolCall, changed map[string]bool) toolResult

// Khai báo tool gửi cho model (OpenAI function schema).
var (
	toolTaskDoneDef = llm.Tool{
		Name:        "task_done",
		Description: "Signal that you finished reviewing this group. Call exactly once at the end.",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"state": map[string]any{
					"type":        "string",
					"enum":        []string{"DONE", "FAILED"},
					"description": "DONE when the review completed, FAILED when you cannot complete it",
				},
			},
			"required": []string{"state"},
		},
	}
	toolCodeCommentDef = llm.Tool{
		Name:        "code_comment",
		Description: "Submit review findings. Call with all comments you have gathered.",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"comments": map[string]any{
					"type": "array",
					"items": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"path":            map[string]any{"type": "string", "description": "changed file path, exactly as listed in <review_files>"},
							"content":         map[string]any{"type": "string", "description": "review comment; the first line is the title"},
							"suggestion_code": map[string]any{"type": "string", "description": "optional suggested replacement code"},
							"existing_code":   map[string]any{"type": "string", "description": "verbatim quote from ADDED lines of the changed file"},
							"severity":        map[string]any{"type": "string", "enum": []string{"critical", "high", "medium", "low"}},
							"category":        map[string]any{"type": "string", "enum": []string{"bug", "security", "performance", "maintainability", "style", "test", "documentation", "other"}},
						},
						"required": []string{"path", "content", "existing_code", "severity", "category"},
					},
				},
			},
			"required": []string{"comments"},
		},
	}
	toolFileReadDef = llm.Tool{
		Name:        "file_read",
		Description: "Read lines of a repository file at the reviewed revision. Returns up to 500 numbered lines (\"N|content\"), each capped at 2048 bytes.",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"file_path":  map[string]any{"type": "string", "description": "repository-relative file path"},
				"start_line": map[string]any{"type": "integer", "description": "1-based first line; 0 means the first line of the file"},
				"end_line":   map[string]any{"type": "integer", "description": "1-based last line, inclusive; 0 means start_line+499 (500-line window)"},
			},
			"required": []string{"file_path"},
		},
	}
	toolFileReadDiffDef = llm.Tool{
		Name:        "file_read_diff",
		Description: "Read the unified diff of any changed file, including files outside your current group.",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"path_array": map[string]any{
					"type":        "array",
					"items":       map[string]any{"type": "string"},
					"description": "changed file paths to read the diff of (1 to 20 entries)",
				},
			},
			"required": []string{"path_array"},
		},
	}
	toolCodeSearchDef = llm.Tool{
		Name:        "code_search",
		Description: "Search tracked repository files for a text pattern with git grep. Returns up to 100 matched lines. Set use_perl_regexp to interpret search_text as a Perl regexp; default is a literal substring match.",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"search_text":     map[string]any{"type": "string", "description": "text to search for (literal, or Perl regexp when use_perl_regexp is true)"},
				"file_patterns":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "description": "optional git pathspecs limiting the search (max 8)"},
				"case_sensitive":  map[string]any{"type": "boolean", "description": "default false"},
				"use_perl_regexp": map[string]any{"type": "boolean", "description": "interpret search_text as a Perl regular expression (git grep -P); default false"},
			},
			"required": []string{"search_text"},
		},
	}
	toolFileFindDef = llm.Tool{
		Name:        "file_find",
		Description: "Find tracked repository files by name substring. Matches case-insensitively against the file basename first, then the full path. Returns up to 100 paths, one per line.",
		Parameters: map[string]any{
			"type": "object",
			"properties": map[string]any{
				"query_name":     map[string]any{"type": "string", "description": "name substring to search for in file paths"},
				"case_sensitive": map[string]any{"type": "boolean", "description": "default false"},
			},
			"required": []string{"query_name"},
		},
	}
)

// allTools là toolset đầy đủ của vòng review.
func allTools() []llm.Tool {
	return []llm.Tool{toolTaskDoneDef, toolCodeCommentDef, toolFileReadDef, toolFileReadDiffDef, toolCodeSearchDef, toolFileFindDef}
}

// graceTools chỉ cho code_comment + task_done ở vòng cuối.
func graceTools() []llm.Tool {
	return []llm.Tool{toolCodeCommentDef, toolTaskDoneDef}
}

// ---------- task_done ----------

// toolTaskDone xử lý tín hiệu kết thúc của model.
// RunTool thực thi handler của tool name với arguments JSON và trả nội
// dung phản hồi cho model.
func (r *reviewer) RunTool(ctx context.Context, name, arguments string) string {
	tr := r.tools[name](ctx, llm.ToolCall{ID: "runtool", Name: name, Arguments: arguments}, map[string]bool{})
	return tr.content
}

func (r *reviewer) toolTaskDone(_ context.Context, call llm.ToolCall, _ map[string]bool) toolResult {
	var args struct {
		State string `json:"state"`
	}
	if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
		return toolResult{content: "invalid arguments: " + err.Error()}
	}
	switch args.State {
	case "DONE":
		return toolResult{content: "review complete", stop: true}
	case "FAILED":
		return toolResult{content: "review marked as failed", stop: true, failed: true,
			warnings: []string{"model reported task_done with state FAILED"}}
	default:
		return toolResult{content: fmt.Sprintf("invalid state %q (want DONE or FAILED)", args.State)}
	}
}

// ---------- code_comment ----------

// rawComment là shape comment model gửi.
type rawComment struct {
	Path           string `json:"path"`
	Content        string `json:"content"`
	SuggestionCode string `json:"suggestion_code"`
	ExistingCode   string `json:"existing_code"`
	Severity       string `json:"severity"`
	Category       string `json:"category"`
}

// maxTitleRunes là trần độ dài Title lấy từ dòng đầu content.
const maxTitleRunes = 120

// toolCodeComment parse comments, validate từng comment, build Finding chưa
// neo dòng (StartLine/EndLine = 0; report anchor về sau).
func (r *reviewer) toolCodeComment(_ context.Context, call llm.ToolCall, changed map[string]bool) toolResult {
	comments, err := parseComments(call.Arguments)
	if err != nil {
		return toolResult{content: "invalid arguments: " + err.Error()}
	}
	var (
		findings []finding.Finding
		warnings []string
	)
	for _, c := range comments {
		switch {
		case !changed[c.Path]:
			warnings = append(warnings, fmt.Sprintf("comment for unchanged path %q dropped", c.Path))
		case !validSeverity(c.Severity) || !validCategory(c.Category):
			warnings = append(warnings, fmt.Sprintf("comment for %q dropped: invalid severity %q or category %q", c.Path, c.Severity, c.Category))
		case c.ExistingCode == "":
			warnings = append(warnings, fmt.Sprintf("comment for %q dropped: existing_code is empty", c.Path))
		default:
			findings = append(findings, finding.Finding{
				Path:         c.Path,
				StartLine:    0,
				EndLine:      0,
				Severity:     finding.Severity(c.Severity),
				Category:     finding.Category(c.Category),
				Title:        titleFromContent(c.Content),
				Message:      c.Content,
				Suggestion:   c.SuggestionCode,
				ExistingCode: c.ExistingCode,
			})
		}
	}
	return toolResult{
		content:  fmt.Sprintf("accepted %d finding(s), dropped %d", len(findings), len(comments)-len(findings)),
		findings: findings,
		warnings: warnings,
	}
}

// parseComments parse arguments của code_comment, dung lỗi double-encoded
// (cả object bọc trong chuỗi JSON) và comments là chuỗi chứa mảng.
func parseComments(args string) ([]rawComment, error) {
	body := unwrapJSONString(args)
	var outer struct {
		Comments json.RawMessage `json:"comments"`
	}
	if err := json.Unmarshal([]byte(body), &outer); err != nil {
		return nil, fmt.Errorf("cannot parse comments object: %w", err)
	}
	raw := bytes.TrimSpace(outer.Comments)
	if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
		return nil, errors.New("comments field is missing")
	}
	raw = []byte(unwrapJSONString(string(raw)))
	var out []rawComment
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, fmt.Errorf("comments is not an array: %w", err)
	}
	return out, nil
}

// unwrapJSONString unwrap s nếu s là chuỗi JSON (bọc ngoài).
func unwrapJSONString(s string) string {
	s = strings.TrimSpace(s)
	var str string
	if err := json.Unmarshal([]byte(s), &str); err == nil {
		return str
	}
	return s
}

// validSeverity kiểm tra severity thuộc enum của finding.
func validSeverity(s string) bool {
	switch finding.Severity(s) {
	case finding.SeverityCritical, finding.SeverityHigh, finding.SeverityMedium, finding.SeverityLow:
		return true
	}
	return false
}

// validCategory kiểm tra category thuộc enum của finding.
func validCategory(s string) bool {
	switch finding.Category(s) {
	case finding.CategoryBug, finding.CategorySecurity, finding.CategoryPerformance,
		finding.CategoryMaintainability, finding.CategoryStyle, finding.CategoryTest,
		finding.CategoryDocumentation, finding.CategoryOther:
		return true
	}
	return false
}

// titleFromContent lấy dòng đầu của content làm Title, cắt 120 rune.
func titleFromContent(content string) string {
	line := strings.TrimSpace(strings.SplitN(content, "\n", 2)[0])
	runes := []rune(line)
	if len(runes) > maxTitleRunes {
		return string(runes[:maxTitleRunes])
	}
	return line
}

// ---------- file_read ----------

const (
	maxReadLines  = 500
	maxReadBytes  = 256 * 1024
	maxLineBytes  = 2048 // trần byte mỗi dòng; vượt thì cắt rune-safe kèm ghi chú
	truncNote     = "(truncated, %d total lines — re-read a narrower range)"
	lineCutSuffix = "…[line truncated, %d more bytes omitted]"
)

// toolFileRead đọc file qua engine rồi kẹp 500 dòng / 256KiB, đánh số dòng
// và cắt từng dòng ở 2048 byte (rune-safe).
func (r *reviewer) toolFileRead(ctx context.Context, call llm.ToolCall, _ map[string]bool) toolResult {
	var args struct {
		FilePath  string `json:"file_path"`
		StartLine int    `json:"start_line"`
		EndLine   int    `json:"end_line"`
	}
	if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
		return toolResult{content: "invalid arguments: " + err.Error()}
	}
	if args.FilePath == "" {
		return toolResult{content: "file_path is required"}
	}
	// Dịch 0 về phạm vi hợp lệ trước khi gọi engine (engine chối <1).
	start := args.StartLine
	if start == 0 {
		start = 1
	}
	end := args.EndLine
	if end == 0 {
		end = start + maxReadLines - 1
	}
	lines, err := r.eng.ReadFile(ctx, args.FilePath, start, end)
	if err != nil {
		return toolResult{content: fmt.Sprintf("file read failed: %v", err)}
	}
	total := len(lines)
	truncated := false
	if total > maxReadLines {
		lines = lines[:maxReadLines]
		truncated = true
	}
	if cut := byteCut(lines, maxReadBytes); cut < len(lines) {
		lines = lines[:cut]
		truncated = true
	}
	out := make([]string, 0, len(lines)+2)
	for i, l := range lines {
		out = append(out, fmt.Sprintf("%d|%s", start+i, capLine(l)))
	}
	if truncated {
		out = append(out, fmt.Sprintf(truncNote, total))
	}
	return toolResult{content: fmt.Sprintf("File: %s (total lines: %d) truncated: %t line range: %d-%d\n%s",
		args.FilePath, total, truncated, start, start+len(lines)-1, strings.Join(out, "\n"))}
}

// capLine cắt dòng vượt maxLineBytes: giữ nguyên rune đầu, nối suffix ghi
// số byte đã bỏ (đếm theo byte).
func capLine(l string) string {
	if len(l) <= maxLineBytes {
		return l
	}
	cut := 0
	for i := range l {
		if i > maxLineBytes {
			break
		}
		cut = i
	}
	return l[:cut] + fmt.Sprintf(lineCutSuffix, len(l)-cut)
}

// byteCut trả số dòng giữ được để tổng byte (kèm \n) ≤ limit.
func byteCut(lines []string, limit int) int {
	n := 0
	for i, l := range lines {
		if n+len(l)+1 > limit {
			return i
		}
		n += len(l) + 1
	}
	return len(lines)
}

// ---------- file_read_diff ----------

const (
	maxDiffPaths     = 20
	maxDiffOutBytes  = 256 * 1024
	diffPathSep      = "==== FILE: "
	diffNotInChanges = "(not in changeset)\n"
	diffOutCapNote   = "(truncated at 256 KiB cap)\n"
)

// toolFileReadDiff render diff tối giản của các path được yêu cầu từ
// Set trong bộ nhớ (không gọi git) để cho model ngữ cảnh cross-group.
// Path không thuộc changeset không phải lỗi; tổng output bị trần 256 KiB.
func (r *reviewer) toolFileReadDiff(_ context.Context, call llm.ToolCall, _ map[string]bool) toolResult {
	var args struct {
		PathArray []string `json:"path_array"`
	}
	if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
		return toolResult{content: "invalid arguments: " + err.Error()}
	}
	if len(args.PathArray) == 0 || len(args.PathArray) > maxDiffPaths {
		return toolResult{content: fmt.Sprintf("path_array must contain 1 to %d paths", maxDiffPaths)}
	}
	byPath := make(map[string]diff.FileDiff, len(r.set.Files))
	for _, f := range r.set.Files {
		byPath[f.Path] = f
	}
	var b strings.Builder
	truncated := false
	for _, p := range args.PathArray {
		section := diffPathSep + p + " ====\n"
		if f, ok := byPath[p]; ok {
			section += renderFileDiff(f)
		} else {
			// Chỉ path của Set được render nên section không thể mang
			// nội dung ngoài changeset — containment tự nhiên theo path.
			section += diffNotInChanges
		}
		if b.Len()+len(section) > maxDiffOutBytes {
			truncated = true
			break
		}
		b.WriteString(section)
	}
	if truncated {
		b.WriteString(diffOutCapNote)
	}
	return toolResult{content: b.String()}
}

// ---------- code_search ----------

const (
	maxSearchMatches = 100
	maxSearchBytes   = 256 * 1024
	maxPathPatterns  = 8
	searchTimeout    = 10 * time.Second
	maxFindMatches   = 100 // trần kết quả của file_find
)

// capWriter ghi vào bộ đệm có trần; vượt trần thì trả io.ErrClosedPipe để
// khiến tiến trình ghi (git grep) nhận EPIPE và chết, thay vì buffer toàn bộ.
type capWriter struct {
	buf bytes.Buffer
	cap int64
	hit bool
	mu  sync.Mutex
}

func (cw *capWriter) Write(p []byte) (int, error) {
	cw.mu.Lock()
	defer cw.mu.Unlock()
	if cw.hit {
		return 0, io.ErrClosedPipe
	}
	room := cw.cap - int64(cw.buf.Len())
	if room <= 0 {
		cw.hit = true
		return 0, io.ErrClosedPipe
	}
	if int64(len(p)) > room {
		cw.buf.Write(p[:room])
		cw.hit = true
		return len(p), io.ErrClosedPipe
	}
	n, err := cw.buf.Write(p)
	if err != nil {
		return 0, fmt.Errorf("cap buffer write: %w", err)
	}
	return n, nil
}

// toolCodeSearch chạy git grep tại repoRoot, đọc stdout bị trần ~256KiB.
func (r *reviewer) toolCodeSearch(ctx context.Context, call llm.ToolCall, _ map[string]bool) toolResult {
	var args struct {
		SearchText    string   `json:"search_text"`
		FilePatterns  []string `json:"file_patterns"`
		CaseSensitive bool     `json:"case_sensitive"`
		UsePerlRegexp bool     `json:"use_perl_regexp"`
	}
	if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
		return toolResult{content: "invalid arguments: " + err.Error()}
	}
	if args.SearchText == "" {
		return toolResult{content: "search_text is required"}
	}
	if len(args.FilePatterns) > maxPathPatterns {
		return toolResult{content: fmt.Sprintf("too many file_patterns (max %d)", maxPathPatterns)}
	}
	for _, p := range args.FilePatterns {
		if strings.Contains(p, "..") || strings.HasPrefix(p, "/") {
			return toolResult{content: fmt.Sprintf("file pattern %q rejected: must stay inside the repository", p)}
		}
	}
	sctx, cancel := context.WithTimeout(ctx, searchTimeout)
	defer cancel()
	// shortcut: luôn grep working tree thay vì SHA đã seal — Set không
	// mang SHA và Engine không có method grep; đây là tool khám phá ngữ
	// cảnh, không phải nguồn chân lý. Nâng cấp khi Engine exposing ref.
	// #nosec G204 -- binary "git" cố định; search_text luôn qua -e (chặn
	// option injection), pathspec đã bị chặn ".." và "/" tuyệt đối phía trên.
	cmd := exec.CommandContext(sctx, "git", buildGrepArgs(args.SearchText, args.FilePatterns, args.CaseSensitive, args.UsePerlRegexp)...)
	if r.repoRoot != "" {
		cmd.Dir = r.repoRoot
	}
	cw := &capWriter{cap: maxSearchBytes}
	cmd.Stdout = cw
	cmd.Stderr = cw // stderr cùng trần, không lộ endpoint văn bản lớn
	if err := cmd.Run(); err != nil {
		if cw.hit {
			// Đạt trần: git bị EPIPE/chết — coi là truncated, không phải lỗi.
			text := strings.TrimSpace(cw.buf.String())
			if text == "" {
				return toolResult{content: "(truncated to 0 matches)"}
			}
			matches := strings.Split(text, "\n")
			note := fmt.Sprintf("(truncated at %d KiB cap)", maxSearchBytes/1024)
			return toolResult{content: strings.Join(append(slices.Clip(matches), note), "\n")}
		}
		var ee *exec.ExitError
		if errors.As(err, &ee) && ee.ExitCode() == 1 {
			// git grep exit 1 = không có match, không phải lỗi.
			return toolResult{content: "no matches"}
		}
		return toolResult{content: fmt.Sprintf("code search failed: %v", err)}
	}
	text := strings.TrimSpace(cw.buf.String())
	if text == "" {
		return toolResult{content: "no matches"}
	}
	matches := strings.Split(text, "\n")
	if len(matches) > maxSearchMatches {
		note := fmt.Sprintf("(truncated to %d of %d matches)", maxSearchMatches, len(matches))
		matches = append(matches[:maxSearchMatches:maxSearchMatches], note)
	}
	return toolResult{content: strings.Join(matches, "\n")}
}

// buildGrepArgs dựng tham số git grep cứng hóa: không color, bỏ binary, có
// số dòng; pattern luôn qua -e để chặn option injection.
func buildGrepArgs(searchText string, patterns []string, caseSensitive, perlRegexp bool) []string {
	gitArgs := []string{"--no-optional-locks", "grep", "-I", "-n", "--color=never"}
	if !caseSensitive {
		gitArgs = append(gitArgs, "-i")
	}
	if perlRegexp {
		gitArgs = append(gitArgs, "-P")
	} else {
		gitArgs = append(gitArgs, "-F")
	}
	gitArgs = append(gitArgs, "-e", searchText)
	if len(patterns) > 0 {
		gitArgs = append(gitArgs, "--")
		gitArgs = append(gitArgs, patterns...)
	}
	return gitArgs
}

// ---------- file_find ----------

// toolFileFind liệt kê file tracked (git ls-files ở repo root, cùng
// shortcut working-tree với code_search) rồi lọc substring theo basename
// trước, full path sau, tối đa 100 kết quả, timeout 10s.
func (r *reviewer) toolFileFind(ctx context.Context, call llm.ToolCall, _ map[string]bool) toolResult {
	var args struct {
		QueryName     string `json:"query_name"`
		CaseSensitive bool   `json:"case_sensitive"`
	}
	if err := json.Unmarshal([]byte(call.Arguments), &args); err != nil {
		return toolResult{content: "invalid arguments: " + err.Error()}
	}
	if args.QueryName == "" {
		return toolResult{content: "query_name is required"}
	}
	sctx, cancel := context.WithTimeout(ctx, searchTimeout)
	defer cancel()
	cmd := exec.CommandContext(sctx, "git", "--no-optional-locks", "ls-files")
	if r.repoRoot != "" {
		cmd.Dir = r.repoRoot
	}
	var out bytes.Buffer
	cmd.Stdout = &out
	if err := cmd.Run(); err != nil {
		return toolResult{content: fmt.Sprintf("file find failed: %v", err)}
	}
	query := args.QueryName
	if !args.CaseSensitive {
		query = strings.ToLower(query)
	}
	var matches []string
	for p := range strings.SplitSeq(out.String(), "\n") {
		if p == "" {
			continue
		}
		if !containsName(p, query, args.CaseSensitive) {
			continue
		}
		if len(matches) == maxFindMatches {
			return toolResult{content: strings.Join(append(matches[:maxFindMatches:maxFindMatches],
				"Note: showing the first 100 matches."), "\n")}
		}
		matches = append(matches, p)
	}
	if len(matches) == 0 {
		return toolResult{content: "no matches"}
	}
	return toolResult{content: strings.Join(matches, "\n")}
}

// containsName áp thứ tự so khớp file_find: basename chứa query trước, full
// path chứa query làm phương án dự phòng; lower không phân biệt hoa/thường.
func containsName(p, query string, caseSensitive bool) bool {
	base := p
	if i := strings.LastIndexByte(p, '/'); i >= 0 {
		base = p[i+1:]
	}
	if !caseSensitive {
		base, p = strings.ToLower(base), strings.ToLower(p)
	}
	return strings.Contains(base, query) || strings.Contains(p, query)
}
