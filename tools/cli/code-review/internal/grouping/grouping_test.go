package grouping

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"sync"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/llm"
)

// fileDiff dựng FileDiff với added dòng '+' và deleted dòng '-'.
func fileDiff(path string, added, deleted int) diff.FileDiff {
	var lines []diff.Line
	for range added {
		lines = append(lines, diff.Line{Kind: '+', Text: "+line " + path})
	}
	for range deleted {
		lines = append(lines, diff.Line{Kind: '-', Text: "-line " + path})
	}
	return diff.FileDiff{Path: path, Hunks: []diff.Hunk{{Lines: lines}}}
}

// fileDiffText dựng FileDiff một dòng '+' với text tùy ý (làm diff khổng lồ).
func fileDiffText(path, text string) diff.FileDiff {
	return diff.FileDiff{Path: path, Hunks: []diff.Hunk{{Lines: []diff.Line{{Kind: '+', Text: text}}}}}
}

// heuristicFiles là 4 file churn ≥ 200 để buộc đi nhánh LLM.
func heuristicFiles() []diff.FileDiff {
	return []diff.FileDiff{
		fileDiff("auth.go", 60, 60),
		fileDiff("readme.md", 1, 0),
		fileDiff("login.go", 60, 60),
		fileDiff("api.go", 60, 60),
	}
}

// scriptedClient trả body theo thứ tự; nếu heuristic lỡ gọi LLM thì response
// rỗng sẽ làm parse lỗi và test đỏ ngay.
type scriptedClient struct {
	mu      sync.Mutex
	scripts []scriptedResponse
	index   int
}

type scriptedResponse struct {
	body string
	err  error
}

func (c *scriptedClient) Chat(_ context.Context, _ llm.Request) (llm.Response, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	s := c.scripts[c.index]
	c.index++
	if s.err != nil {
		return llm.Response{}, s.err
	}
	var wireBody struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	content := s.body
	if err := json.Unmarshal([]byte(s.body), &wireBody); err == nil && len(wireBody.Choices) > 0 {
		content = wireBody.Choices[0].Message.Content
	}
	return llm.Response{Content: content}, nil
}

func TestGroupSmallFilesSmallChurnSingleGroup(t *testing.T) {
	files := []diff.FileDiff{fileDiff("a.go", 10, 5), fileDiff("b.go", 5, 5)}
	groups, err := Group(context.Background(), &scriptedClient{}, "m", files)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 1 || len(groups[0]) != 2 {
		t.Fatalf("want single group of 2 files, got %d groups", len(groups))
	}
}

func TestGroupSmallFilesLargeChurnPerFile(t *testing.T) {
	files := []diff.FileDiff{fileDiff("a.go", 101, 101), fileDiff("b.go", 101, 101), fileDiff("c.go", 0, 10)}
	groups, err := Group(context.Background(), &scriptedClient{}, "m", files)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 3 {
		t.Fatalf("want per-file (3 groups), got %d", len(groups))
	}
}

func TestGroupManyFilesSmallChurnSingleGroup(t *testing.T) {
	files := []diff.FileDiff{fileDiff("a.go", 10, 10), fileDiff("b.go", 10, 10), fileDiff("c.go", 10, 10), fileDiff("d.go", 10, 10)}
	groups, err := Group(context.Background(), &scriptedClient{}, "m", files)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 1 || len(groups[0]) != 4 {
		t.Fatalf("want single group of 4 files, got %d groups", len(groups))
	}
}

func TestGroupLLMValidJSON(t *testing.T) {
	c := &scriptedClient{scripts: []scriptedResponse{{
		body: "{\"choices\":[{\"message\":{\"content\":\"[{\\\"label\\\":\\\"auth\\\",\\\"files\\\":[2,0]},{\\\"label\\\":\\\"docs\\\",\\\"files\\\":[1,3]}]\"}}]}",
	}}}
	groups, err := Group(context.Background(), c, "m", heuristicFiles())
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 2 {
		t.Fatalf("want 2 groups, got %d", len(groups))
	}
	// Sắp theo index file đầu: nhóm chứa index 0 đứng trước.
	if groups[0][0].Path != "auth.go" || groups[0][1].Path != "login.go" {
		t.Errorf("first group = %v", paths(groups[0]))
	}
	if groups[1][0].Path != "readme.md" || groups[1][1].Path != "api.go" {
		t.Errorf("second group = %v", paths(groups[1]))
	}
}

func TestGroupLLMFencedJSON(t *testing.T) {
	c := &scriptedClient{scripts: []scriptedResponse{{
		body: "{\"choices\":[{\"message\":{\"content\":\"```json\\n[{\\\"label\\\":\\\"x\\\",\\\"files\\\":[0,1,2,3]}]\\n```\"}}]}",
	}}}
	groups, err := Group(context.Background(), c, "m", heuristicFiles())
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 1 || len(groups[0]) != 4 {
		t.Fatalf("fenced JSON not tolerated: %d groups", len(groups))
	}
}

func TestGroupLLMValidationErrors(t *testing.T) {
	tests := []struct {
		name, body, errContains string
	}{
		{"dup", `[{"label":"x","files":[0,0,1,2,3]}]`, "appears in more than one group"},
		{"missing", `[{"label":"x","files":[0]}]`, "missing from the grouping response"},
		{"out-of-range", `[{"label":"x","files":[0,1,2,99]}]`, "out-of-range index"},
		{"empty group", `[{"label":"x","files":[]},{"label":"y","files":[0,1,2,3]}]`, "is empty"},
		{"non-array", `{"label":"x"}`, "not a JSON array"},
		{"garbage", `just not json`, "not a JSON array"},
	}
	for _, tt := range tests {
		c := &scriptedClient{scripts: []scriptedResponse{{body: tt.body}}}
		_, err := Group(context.Background(), c, "m", heuristicFiles())
		if err == nil || !strings.Contains(err.Error(), tt.errContains) {
			t.Errorf("%s: error = %v, want containing %q", tt.name, err, tt.errContains)
		}
	}
}

func TestGroupLLMSplitOverTenFiles(t *testing.T) {
	files := make([]diff.FileDiff, 11)
	for i := range files {
		files[i] = fileDiff("f.go", 10, 10)
	}
	c := &scriptedClient{scripts: []scriptedResponse{{
		body: `[{"label":"x","files":[0,1,2,3,4,5,6,7,8,9,10]}]`,
	}}}
	groups, err := Group(context.Background(), c, "m", files)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 2 || len(groups[0]) != 10 || len(groups[1]) != 1 {
		t.Fatalf("want split 10+1, got %d groups", len(groups))
	}
}

func TestGroupLLMSplitOverTokenCap(t *testing.T) {
	// Hai file diff khổng lồ (>160000 token ước lượng) phải tách per-file.
	big := strings.Repeat("x", 700000)
	files := []diff.FileDiff{
		fileDiffText("a.go", big),
		fileDiffText("b.go", big),
		fileDiff("c.go", 100, 100),
		fileDiff("d.go", 1, 0),
	}
	c := &scriptedClient{scripts: []scriptedResponse{{
		body: `[{"label":"big","files":[0,1]},{"label":"rest","files":[2,3]}]`,
	}}}
	groups, err := Group(context.Background(), c, "m", files)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(groups) != 3 || len(groups[0]) != 1 || len(groups[1]) != 1 || len(groups[2]) != 2 {
		t.Fatalf("want per-file split of oversized group (sizes 1,1,2), got %v", sizes(groups))
	}
}

func TestGroupLLMErrorPropagates(t *testing.T) {
	c := &scriptedClient{scripts: []scriptedResponse{{err: errors.New("network down")}}}
	_, err := Group(context.Background(), c, "m", heuristicFiles())
	if err == nil || !strings.Contains(err.Error(), "network down") {
		t.Errorf("error = %v, want grouping error wrapped", err)
	}
}

func TestGroupEmptyInput(t *testing.T) {
	groups, err := Group(context.Background(), &scriptedClient{}, "m", nil)
	if err != nil || len(groups) != 0 {
		t.Fatalf("got groups=%v err=%v", groups, err)
	}
}

func TestGroupDeterministic(t *testing.T) {
	files := heuristicFiles()
	c1 := &scriptedClient{scripts: []scriptedResponse{{
		body: `[{"label":"x","files":[0,2]},{"label":"y","files":[1,3]}]`,
	}}}
	c2 := &scriptedClient{scripts: []scriptedResponse{{
		body: `[{"label":"x","files":[0,2]},{"label":"y","files":[1,3]}]`,
	}}}
	g1, err := Group(context.Background(), c1, "m", files)
	if err != nil {
		t.Fatal(err)
	}
	g2, err := Group(context.Background(), c2, "m", files)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Join(pathsOf(g1), ",") != strings.Join(pathsOf(g2), ",") {
		t.Errorf("non-deterministic: %v vs %v", pathsOf(g1), pathsOf(g2))
	}
}

func paths(g []diff.FileDiff) []string {
	out := make([]string, len(g))
	for i, f := range g {
		out[i] = f.Path
	}
	return out
}

func pathsOf(groups [][]diff.FileDiff) []string {
	var out []string
	for _, g := range groups {
		for _, f := range g {
			out = append(out, f.Path)
		}
	}
	return out
}

func sizes(groups [][]diff.FileDiff) []int {
	out := make([]int, len(groups))
	for i, g := range groups {
		out[i] = len(g)
	}
	return out
}
