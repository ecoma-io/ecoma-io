package agent_test

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/code-review/internal/agent"
	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/rules"
)

func TestMain(m *testing.M) {
	testutils.ScrubGitEnv()
	os.Exit(m.Run())
}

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
func newTestProgress(*testing.T) *agent.Progress { return agent.NewProgress(io.Discard) }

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

func tail(s string) string {
	if len(s) > 120 {
		return s[len(s)-120:]
	}
	return s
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
		// #nosec G204 -- fixture git repo: args là chuỗi tĩnh trong test.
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
	if err := os.WriteFile(dir+"/"+path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	git := func(args ...string) {
		// #nosec G204 -- fixture git repo: args là chuỗi tĩnh trong test.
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
	rv := agent.NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t))
	return rv.RunTool(context.Background(), "code_search", args)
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
	if err := os.MkdirAll(sub, 0o750); err != nil {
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
	rv := agent.NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t))
	return rv.RunTool(context.Background(), "file_find", args)
}

func TestFileFindMatchesByName(t *testing.T) {
	dir := initRepo(t)
	for _, sub := range []string{"cmd", "docs"} {
		if err := os.MkdirAll(dir+"/"+sub, 0o750); err != nil {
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
		if err := os.WriteFile(fmt.Sprintf(dir+"/match_%03d.txt", i), []byte("x\n"), 0o600); err != nil {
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
	rv := agent.NewReviewer(testCfg(), fakeEngine{}, nil, newTestResolver(), newTestProgress(t))
	content := rv.RunTool(ctx, "file_find", `{"query_name":"a"}`)
	if !strings.Contains(content, "file find failed") {
		t.Errorf("cancelled context result = %q", content)
	}
}
