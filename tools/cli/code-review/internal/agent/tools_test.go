package agent

import (
	"context"
	"os"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/llm"
)

func TestMain(m *testing.M) {
	testutils.ScrubGitEnv()
	os.Exit(m.Run())
}

// search chạy code_search trên reviewer với args JSON cho trước.
func search(t *testing.T, args string) string {
	t.Helper()
	rv := NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t)).(*reviewer)
	tr := rv.tools["code_search"](context.Background(), llm.ToolCall{ID: "c", Name: "code_search", Arguments: args}, nil)
	return tr.content
}

func TestCodeSearchRejectsBadPathspec(t *testing.T) {
	if c := search(t, `{"search_text":"x","file_patterns":["../etc/passwd"]}`); !strings.Contains(c, "rejected") {
		t.Errorf("parent path not rejected: %q", c)
	}
	if c := search(t, `{"search_text":"x","file_patterns":["/abs"]}`); !strings.Contains(c, "rejected") {
		t.Errorf("absolute path not rejected: %q", c)
	}
	pats := make([]string, 9)
	for i := range pats {
		pats[i] = "a"
	}
	args := `{"search_text":"x","file_patterns":["` + strings.Join(pats, `","`) + `"]}`
	if c := search(t, args); !strings.Contains(c, "too many file_patterns") {
		t.Errorf("pattern count not bounded: %q", c)
	}
}

func TestBuildGrepArgs(t *testing.T) {
	// Args cứng hóa: harden flag, -e chặn option injection, -- tách pathspec.
	got := buildGrepArgs("-n trick", []string{"a.txt"}, true, false)
	want := []string{"--no-optional-locks", "grep", "-I", "-n", "--color=never", "-F", "-e", "-n trick", "--", "a.txt"}
	if strings.Join(got, " ") != strings.Join(want, " ") {
		t.Errorf("args = %v, want %v", got, want)
	}
	got = buildGrepArgs("text", nil, false, false)
	if !strings.Contains(strings.Join(got, " "), "-i") {
		t.Errorf("case-insensitive missing -i: %v", got)
	}
	got = buildGrepArgs("t\\d+", nil, false, true)
	if !strings.Contains(strings.Join(got, " "), "-P") {
		t.Errorf("perl regexp missing -P: %v", got)
	}
}

func TestParseCommentsShapes(t *testing.T) {
	// Biến thể hỏng: comments null, thiếu comments, mảng sai shape.
	if _, err := parseComments(`{"comments":null}`); err == nil {
		t.Error("comments null must error")
	}
	if _, err := parseComments(`{}`); err == nil {
		t.Error("missing comments must error")
	}
	if _, err := parseComments(`{"comments":"not an array"}`); err == nil {
		t.Error("non-array comments must error")
	}
}

func TestTitleFromContent(t *testing.T) {
	if got := titleFromContent("  First line\nsecond"); got != "First line" {
		t.Errorf("title = %q", got)
	}
	long := strings.Repeat("a", 200)
	if got := titleFromContent(long); len([]rune(got)) != maxTitleRunes {
		t.Errorf("title len = %d, want %d", len([]rune(got)), maxTitleRunes)
	}
}

func TestFileReadByteCap(t *testing.T) {
	// Mỗi dòng vượt 2048 byte bị cắt rune-safe kèm ghi chú số byte đã bỏ;
	// "é" dài 2 byte nên cắt tại đúng 2048 (1024 rune).
	long := strings.Repeat("é", 1200) // 2400 bytes
	lines := []string{long, "plain"}
	eng := fakeEngine{files: map[string][]string{"a.txt": lines}}
	rv := NewReviewer(testCfg(), eng, nil, newTestResolver(), newTestProgress(t)).(*reviewer)
	tr := rv.tools["file_read"](context.Background(), llm.ToolCall{ID: "c", Name: "file_read", Arguments: `{"file_path":"a.txt"}`}, nil)
	if !strings.HasPrefix(tr.content, "File: a.txt (total lines: 2) truncated: false line range: 1-2\n") {
		t.Errorf("header wrong: %q", strings.SplitN(tr.content, "\n", 2)[0])
	}
	want := "1|" + strings.Repeat("é", 1024) + "…[line truncated, 352 more bytes omitted]"
	got := strings.Split(tr.content, "\n")
	if got[1] != want {
		t.Errorf("line 1 = %d bytes, want rune-safe cut with suffix", len(got[1]))
	}
	if got[2] != "2|plain" {
		t.Errorf("line 2 = %q, want \"2|plain\"", got[2])
	}
}

// diffRead chạy file_read_diff trên reviewer với Set cho trước.
func diffRead(t *testing.T, set diff.Set, args string) string {
	t.Helper()
	rv := NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t)).(*reviewer)
	rv.set = set
	tr := rv.tools["file_read_diff"](context.Background(), llm.ToolCall{ID: "c", Name: "file_read_diff", Arguments: args}, nil)
	return tr.content
}

func TestFileReadDiffRendersAcrossGroups(t *testing.T) {
	set := gSet(gFile("a.go", "x := 1"), gFile("b.go", "y := 2"))

	// File ngoài nhóm hiện tại vẫn render được diff từ Set.
	content := diffRead(t, set, `{"path_array":["b.go"]}`)
	if !strings.HasPrefix(content, "==== FILE: b.go ====\n") {
		t.Errorf("content = %q, want file header prefix", content)
	}
	if !strings.Contains(content, "+y := 2") {
		t.Errorf("content missing diff body: %q", content)
	}

	// Path không thuộc changeset không phải lỗi, chỉ ghi chú.
	content = diffRead(t, set, `{"path_array":["missing.go","a.go"]}`)
	if !strings.Contains(content, "==== FILE: missing.go ====\n(not in changeset)\n") {
		t.Errorf("unknown path note missing: %q", content)
	}
	if !strings.Contains(content, "==== FILE: a.go ====") || !strings.Contains(content, "+x := 1") {
		t.Errorf("known path diff missing: %q", content)
	}
}

func TestFileReadDiffValidation(t *testing.T) {
	set := gSet(gFile("a.go", "x := 1"))

	// Mảng rỗng bị chặn.
	if c := diffRead(t, set, `{"path_array":[]}`); !strings.Contains(c, "path_array must contain 1 to 20 paths") {
		t.Errorf("empty array result = %q", c)
	}
	// Quá 20 path bị chặn.
	pats := make([]string, 21)
	for i := range pats {
		pats[i] = "a.go"
	}
	args := `{"path_array":[` + `"` + strings.Join(pats, `","`) + `"` + `]}`
	if c := diffRead(t, set, args); !strings.Contains(c, "path_array must contain 1 to 20 paths") {
		t.Errorf("over-20 array result = %q", c)
	}
	// Phần tử non-string là lỗi arguments.
	if c := diffRead(t, set, `{"path_array":["a.go",42]}`); !strings.Contains(c, "invalid arguments") {
		t.Errorf("non-string entry result = %q", c)
	}
}

func TestFileReadDiffOutputCap(t *testing.T) {
	big := diff.FileDiff{
		Path:   "big.go",
		Status: "modified",
		Hunks:  []diff.Hunk{{OldStart: 1, OldCount: 0, NewStart: 1, NewCount: 1, Lines: []diff.Line{{Kind: '+', Text: strings.Repeat("a", 300000)}}}},
	}
	set := gSet(gFile("a.go", "x := 1"), big)

	content := diffRead(t, set, `{"path_array":["a.go","big.go"]}`)
	if !strings.Contains(content, "==== FILE: a.go ====") || !strings.Contains(content, "+x := 1") {
		t.Errorf("section before the cap missing: %q", tail(content))
	}
	if !strings.Contains(content, "(truncated at 256 KiB cap)") {
		t.Errorf("cap truncation note missing")
	}
	if strings.Contains(content, strings.Repeat("a", 1000)) {
		t.Errorf("section beyond the cap leaked into output")
	}
	if len(content) > maxDiffOutBytes+len(diffOutCapNote) {
		t.Errorf("content length = %d, want under the cap", len(content))
	}
}
