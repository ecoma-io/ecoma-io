package agent

import (
	"context"
	"fmt"
	"os"
	"os/exec"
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

// chdir đổi CWD của process (code_search chạy git tại CWD) và trả về sau test.
func chdir(t *testing.T, dir string) {
	t.Helper()
	old, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Chdir(dir); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = os.Chdir(old) })
}

// initRepo tạo git repo rỗng trong temp dir và trả path.
func initRepo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	git := func(args ...string) {
		cmd := exec.CommandContext(context.Background(), "git", args...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	git("init", "-q")
	git("config", "user.email", "test@example.com")
	git("config", "user.name", "Test")
	return dir
}

// gitAdd ghi file rồi add + commit.
func gitCommit(t *testing.T, dir, path, content string) {
	t.Helper()
	if err := os.WriteFile(dir+"/"+path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	git := func(args ...string) {
		cmd := exec.CommandContext(context.Background(), "git", args...)
		cmd.Dir = dir
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	git("add", path)
	git("commit", "-q", "-m", "add "+path)
}

// search chạy code_search trên reviewer với args JSON cho trước.
func search(t *testing.T, args string) string {
	t.Helper()
	rv := NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t)).(*reviewer)
	tr := rv.tools["code_search"](context.Background(), llm.ToolCall{ID: "c", Name: "code_search", Arguments: args}, nil)
	return tr.content
}

func TestCodeSearchGrepsWorkingTree(t *testing.T) {
	dir := initRepo(t)
	gitCommit(t, dir, "haystack.txt", "needle in haystack\nnothing here\n")
	chdir(t, dir)

	content := search(t, `{"search_text":"needle"}`)
	if !strings.Contains(content, "haystack.txt:1:needle in haystack") {
		t.Errorf("grep result = %q", content)
	}
	// Giới hạn pathspec.
	content = search(t, `{"search_text":"needle","file_patterns":["*.md"]}`)
	if content != "no matches" {
		t.Errorf("pathspec filter = %q, want no matches", content)
	}
	// Không match → "no matches", không phải lỗi.
	if content := search(t, `{"search_text":"absentterm"}`); content != "no matches" {
		t.Errorf("no-match result = %q", content)
	}
	// Case-insensitive mặc định.
	if content := search(t, `{"search_text":"NEEDLE"}`); !strings.Contains(content, "needle in haystack") {
		t.Errorf("case-insensitive default broken: %q", content)
	}
	if content := search(t, `{"search_text":"NEEDLE","case_sensitive":true}`); content != "no matches" {
		t.Errorf("case_sensitive flag broken: %q", content)
	}
}

func TestCodeSearchFromSubdirectory(t *testing.T) {
	// F3: code_search chạy git tại repo root (khác CWD của process).
	dir := initRepo(t)
	sub := dir + "/sub"
	if err := os.MkdirAll(sub, 0o755); err != nil {
		t.Fatal(err)
	}
	gitCommit(t, dir, "rootfile.txt", "needle in root file\n")
	chdir(t, sub) // CWD là subdirectory, khác repo root

	if content := search(t, `{"search_text":"needle"}`); !strings.Contains(content, "rootfile.txt:1:needle in root file") {
		t.Errorf("from subdir, grep result = %q", content)
	}
	// Không match ở subdir (chỉ root file có) vẫn tìm được vì chạy repo root.
	if content := search(t, `{"search_text":"zigzag"}`); content != "no matches" {
		t.Errorf("no-match from subdir = %q", content)
	}
}

func TestCodeSearchOutputCap(t *testing.T) {
	// F3: stdout bị trần ~256KiB, git chết EPIPE, coi là truncated không phải lỗi.
	dir := initRepo(t)
	var b strings.Builder
	// Mỗi dòng ~20 byte, hơn 13000 dòng > 256KiB, đều khớp "needle".
	for range 20000 {
		b.WriteString("needle line with padding here\n")
	}
	gitCommit(t, dir, "huge.txt", b.String())
	chdir(t, dir)

	content := search(t, `{"search_text":"needle"}`)
	if !strings.Contains(content, "(truncated at 256 KiB cap)") {
		t.Errorf("cap truncation note missing: len=%d tail=%q", len(content), tail(content))
	}
	if got := strings.Count(content, "needle"); got == 0 {
		t.Errorf("no matches returned despite cap hit")
	}
	// Không được lỗi "code search failed".
	if strings.Contains(content, "code search failed") {
		t.Errorf("cap must not be reported as failure: %q", tail(content))
	}
}

func TestCodeSearchTruncatesMatches(t *testing.T) {
	dir := initRepo(t)
	var b strings.Builder
	for range 150 {
		b.WriteString("needle line\n")
	}
	gitCommit(t, dir, "many.txt", b.String())
	chdir(t, dir)

	content := search(t, `{"search_text":"needle"}`)
	if !strings.Contains(content, "(truncated to 100 of 150 matches)") {
		t.Errorf("truncation note missing")
	}
	if got := strings.Count(content, "needle"); got != 100 {
		t.Errorf("matched lines = %d, want 100", got)
	}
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

// TestCodeSearchPerlRegexp kiểm tra use_perl_regexp dùng git grep -P thay -F.
func TestCodeSearchPerlRegexp(t *testing.T) {
	dir := initRepo(t)
	gitCommit(t, dir, "nums.txt", "count 123 items\nplain line\n")
	chdir(t, dir)

	if content := search(t, `{"search_text":"\\d+","use_perl_regexp":true}`); !strings.Contains(content, "nums.txt:1:count 123 items") {
		t.Errorf("perl regexp result = %q", content)
	}
	// Literal mode (mặc định): "\d+" không khớp gì vì là chuỗi thuần.
	if content := search(t, `{"search_text":"\\d+"}`); content != "no matches" {
		t.Errorf("literal mode result = %q, want no matches", content)
	}
}

// find chạy file_find trên reviewer với args JSON cho trước.
func find(t *testing.T, args string) string {
	t.Helper()
	rv := NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t)).(*reviewer)
	tr := rv.tools["file_find"](context.Background(), llm.ToolCall{ID: "c", Name: "file_find", Arguments: args}, nil)
	return tr.content
}

func TestFileFindMatchesByName(t *testing.T) {
	dir := initRepo(t)
	for _, sub := range []string{"cmd", "docs"} {
		if err := os.MkdirAll(dir+"/"+sub, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	gitCommit(t, dir, "cmd/needle_gun.go", "package main\n")
	gitCommit(t, dir, "docs/needle.md", "# needle\n")
	chdir(t, dir)

	// Khớp basename, một path mỗi dòng, giữ thứ tự ls-files.
	content := find(t, `{"query_name":"needle"}`)
	lines := strings.Split(content, "\n")
	if len(lines) != 2 || !strings.Contains(content, "cmd/needle_gun.go") || !strings.Contains(content, "docs/needle.md") {
		t.Errorf("result = %q, want 2 paths", content)
	}
	// Query khớp cả thư mục trên full path dù basename không chứa.
	if content := find(t, `{"query_name":"docs"}`); content != "docs/needle.md" {
		t.Errorf("full-path fallback = %q", content)
	}
	// Không match → "no matches", không phải lỗi.
	if content := find(t, `{"query_name":"absentterm"}`); content != "no matches" {
		t.Errorf("no-match result = %q", content)
	}
}

func TestFileFindCaseSensitivity(t *testing.T) {
	dir := initRepo(t)
	gitCommit(t, dir, "CamelCase.txt", "x\n")
	chdir(t, dir)

	if content := find(t, `{"query_name":"camelcase"}`); !strings.Contains(content, "CamelCase.txt") {
		t.Errorf("case-insensitive default broken: %q", content)
	}
	if content := find(t, `{"query_name":"camelcase","case_sensitive":true}`); content != "no matches" {
		t.Errorf("case_sensitive flag broken: %q", content)
	}
}

func TestFileFindCapsAt100(t *testing.T) {
	dir := initRepo(t)
	for i := range 120 {
		if err := os.WriteFile(fmt.Sprintf(dir+"/match_%03d.txt", i), []byte("x\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git := exec.CommandContext(context.Background(), "git", "add", "-A")
	git.Dir = dir
	if out, err := git.CombinedOutput(); err != nil {
		t.Fatalf("git add: %v\n%s", err, out)
	}
	git = exec.CommandContext(context.Background(), "git", "commit", "-q", "-m", "many")
	git.Dir = dir
	if out, err := git.CombinedOutput(); err != nil {
		t.Fatalf("git commit: %v\n%s", err, out)
	}
	chdir(t, dir)

	content := find(t, `{"query_name":"match_"}`)
	lines := strings.Split(content, "\n")
	if len(lines) != 101 || lines[100] != "Note: showing the first 100 matches." {
		t.Errorf("cap note wrong, last line = %q, total lines = %d", lines[len(lines)-1], len(lines))
	}
}

func TestFileFindTimesOutOnCancelledContext(t *testing.T) {
	dir := initRepo(t)
	gitCommit(t, dir, "a.txt", "x\n")
	chdir(t, dir)
	ctx, cancel := context.WithCancel(context.Background())
	cancel() // timeout path: CommandContext với ctx đã hủy fail ngay
	rv := NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t)).(*reviewer)
	tr := rv.tools["file_find"](ctx, llm.ToolCall{ID: "c", Name: "file_find", Arguments: `{"query_name":"a"}`}, nil)
	if !strings.Contains(tr.content, "file find failed") {
		t.Errorf("cancelled context result = %q", tr.content)
	}
}
