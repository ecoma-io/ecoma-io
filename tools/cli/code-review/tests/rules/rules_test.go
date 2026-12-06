package rules_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/code-review/internal/rules"
)

func TestMain(m *testing.M) {
	testutils.ScrubGitEnv()
	os.Exit(m.Run())
}

// writeRuleFile ghi content vào rule.json trong temp dir của test.
func writeRuleFile(t *testing.T, content string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "rule.json")
	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	return p
}

func TestLoadFile(t *testing.T) {
	p := writeRuleFile(t, `{
		"rules": [{"path": "**/*.go", "rule": "go rules", "merge_system_rule": true}],
		"include": ["src/**"],
		"exclude": ["**/generated/**"]
	}`)
	fc, err := rules.LoadFile(p)
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if len(fc.Rules) != 1 || fc.Rules[0] != (rules.Entry{Path: "**/*.go", Rule: "go rules", MergeSystemRule: true}) {
		t.Errorf("Rules = %+v, want one parsed entry", fc.Rules)
	}
	if len(fc.Include) != 1 || fc.Include[0] != "src/**" || len(fc.Exclude) != 1 || fc.Exclude[0] != "**/generated/**" {
		t.Errorf("Include/Exclude = %v/%v", fc.Include, fc.Exclude)
	}
}

func TestLoadFileErrors(t *testing.T) {
	// Trần 256 KiB tính trước khi parse JSON.
	bigFile := writeRuleFile(t, strings.Repeat("x", 256<<10+1))
	_, err := rules.LoadFile(bigFile)
	if err == nil || err.Error() != "usage: rule file "+bigFile+" exceeds 256 KiB" {
		t.Errorf("LoadFile(oversized) error = %v, want exact 256 KiB cap error", err)
	}

	// Trần 64 KiB trên văn bản mỗi entry.
	bigRule := writeRuleFile(t, `{"rules": [{"path": "a", "rule": "`+strings.Repeat("x", 64<<10+1)+`"}]}`)
	_, err = rules.LoadFile(bigRule)
	if err == nil || err.Error() != `usage: rule text for pattern "a" exceeds 64 KiB` {
		t.Errorf("LoadFile(big rule) error = %v, want exact 64 KiB cap error", err)
	}

	// JSON hỏng và file không tồn tại cùng dạng "usage: invalid rule file".
	badJSON := writeRuleFile(t, "{not json")
	_, err = rules.LoadFile(badJSON)
	if err == nil || !strings.HasPrefix(err.Error(), "usage: invalid rule file ") {
		t.Errorf("LoadFile(bad json) error = %v, want usage: invalid rule file", err)
	}
	_, err = rules.LoadFile(filepath.Join(t.TempDir(), "missing.json"))
	if err == nil || !strings.HasPrefix(err.Error(), "usage: invalid rule file ") {
		t.Errorf("LoadFile(missing) error = %v, want usage: invalid rule file", err)
	}
}

func TestAutoFile(t *testing.T) {
	// Repo không có file → ok=false, không phải error.
	repo := t.TempDir()
	cmd := exec.CommandContext(context.Background(), "git", "init", "-q")
	cmd.Dir = repo
	if err := cmd.Run(); err != nil {
		t.Fatalf("git init() error = %v", err)
	}
	t.Chdir(repo)
	if p, ok := rules.AutoFile(); ok {
		t.Errorf("AutoFile() = %q, true; want false in repo without rule.json", p)
	}

	// File có mặt → trả đúng đường dẫn repo root.
	want := filepath.Join(repo, ".code-review", "rule.json")
	if err := os.MkdirAll(filepath.Dir(want), 0o700); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	if err := os.WriteFile(want, []byte(`{"rules":[]}`), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	if p, ok := rules.AutoFile(); !ok || p != want {
		t.Errorf("AutoFile() = %q, %v; want %q, true", p, ok, want)
	}

	// Ngoài repo → ok=false.
	t.Chdir(t.TempDir())
	if p, ok := rules.AutoFile(); ok {
		t.Errorf("AutoFile() = %q, true; want false outside a repo", p)
	}
}

func TestLoadFileEntryRequiresRuleOrRuleFile(t *testing.T) {
	// Entry không có rule lẫn rule_file — kể cả khi chỉ merge_system_rule —
	// là usage error.
	_, err := rules.LoadFile(writeRuleFile(t, `{"rules": [{"path": "**/*.go", "merge_system_rule": true}]}`))
	if err == nil || err.Error() != `usage: rule entry for pattern "**/*.go" must set rule or rule_file` {
		t.Errorf("LoadFile(merge-only) error = %v, want exact rule-or-rule_file error", err)
	}
	// rule là chuỗi rỗng đếm như không có nguồn văn bản.
	_, err = rules.LoadFile(writeRuleFile(t, `{"rules": [{"path": "a", "rule": ""}]}`))
	if err == nil || err.Error() != `usage: rule entry for pattern "a" must set rule or rule_file` {
		t.Errorf("LoadFile(empty rule) error = %v, want exact rule-or-rule_file error", err)
	}
}

// writeRuleDir tạo temp dir với rule.json và các file markdown sibling.
func writeRuleDir(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for name, content := range files {
		p := filepath.Join(dir, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
			t.Fatalf("MkdirAll() error = %v", err)
		}
		if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
			t.Fatalf("WriteFile(%s) error = %v", name, err)
		}
	}
	return dir
}

func TestLoadFileRuleFileOnly(t *testing.T) {
	dir := writeRuleDir(t, map[string]string{
		"rule.json":   `{"rules": [{"path": "**/*.go", "rule_file": "go-rules.md"}]}`,
		"go-rules.md": "file rule text",
	})
	fc, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if fc.Rules[0].Rule != "file rule text" {
		t.Errorf("Rule = %q, want file content", fc.Rules[0].Rule)
	}
	if fc.Rules[0].RuleFile != "go-rules.md" {
		t.Errorf("RuleFile = %q, want kept for reporting", fc.Rules[0].RuleFile)
	}
}

func TestLoadFileRuleAndRuleFileConcatOrder(t *testing.T) {
	dir := writeRuleDir(t, map[string]string{
		"rule.json": `{"rules": [{"path": "a", "rule": "inline part", "rule_file": "extra.md"}]}`,
		"extra.md":  "file part",
	})
	fc, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if fc.Rules[0].Rule != "inline part\n\nfile part" {
		t.Errorf("Rule = %q, want %q (inline first, file after)", fc.Rules[0].Rule, "inline part\n\nfile part")
	}
}

func TestLoadFileRuleFileMustBeMarkdown(t *testing.T) {
	_, err := rules.LoadFile(writeRuleFile(t, `{"rules": [{"path": "a", "rule_file": "rules.txt"}]}`))
	if err == nil || err.Error() != `usage: rule_file "rules.txt" must be a markdown (.md) file` {
		t.Errorf("LoadFile(non-md) error = %v, want exact markdown-only error", err)
	}
}

func TestLoadFileRuleFileMissing(t *testing.T) {
	p := writeRuleFile(t, `{"rules": [{"path": "a", "rule_file": "missing.md"}]}`)
	_, err := rules.LoadFile(p)
	want := "usage: cannot read rule file " + filepath.Join(filepath.Dir(p), "missing.md") + ": "
	if err == nil || !strings.HasPrefix(err.Error(), want) {
		t.Errorf("LoadFile(missing rule_file) error = %v, want prefix %q", err, want)
	}
}

func TestLoadFileRuleFileSizeCap(t *testing.T) {
	// Trần 64 KiB tính trên nội dung file rule_file.
	dir := writeRuleDir(t, map[string]string{
		"rule.json": `{"rules": [{"path": "a", "rule_file": "big.md"}]}`,
		"big.md":    strings.Repeat("x", 64<<10+1),
	})
	want := "usage: rule file " + filepath.Join(dir, "big.md") + " exceeds 64 KiB"
	_, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err == nil || err.Error() != want {
		t.Errorf("LoadFile(big rule_file) error = %v, want exact %q", err, want)
	}
}

func TestLoadFileRuleFileResolvesRelativeToRuleJSON(t *testing.T) {
	// Path tương đối phân giải theo thư mục rule.json (tier custom và mọi
	// tier dùng cùng code path), gồm cả thư mục con.
	dir := writeRuleDir(t, map[string]string{
		"rule.json": `{"rules": [{"path": "a", "rule_file": "docs/r.md"}]}`,
		"docs/r.md": "resolved",
	})
	fc, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if fc.Rules[0].Rule != "resolved" {
		t.Errorf("Rule = %q, want %q", fc.Rules[0].Rule, "resolved")
	}

	// Path tuyệt đối được dùng nguyên văn bất kể vị trí rule.json.
	other := writeRuleDir(t, map[string]string{"abs.md": "absolute"})
	ref := writeRuleFile(t, `{"rules": [{"path": "a", "rule_file": "`+filepath.Join(other, "abs.md")+`"}]}`)
	fc, err = rules.LoadFile(ref)
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if fc.Rules[0].Rule != "absolute" {
		t.Errorf("Rule = %q, want %q", fc.Rules[0].Rule, "absolute")
	}
}

func TestLoadFileCombinedTextCap(t *testing.T) {
	// rule và rule_file hợp lệ riêng lẻ nhưng GỘP lại vượt 64 KiB → lỗi
	// trần văn bản entry (theo pattern), không phải lỗi trần file.
	dir := writeRuleDir(t, map[string]string{
		"rule.json": `{"rules": [{"path": "a", "rule": "` + strings.Repeat("x", 33<<10) + `", "rule_file": "part.md"}]}`,
		"part.md":   strings.Repeat("y", 33<<10),
	})
	want := `usage: rule text for pattern "a" exceeds 64 KiB`
	_, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err == nil || err.Error() != want {
		t.Errorf("LoadFile(combined over cap) error = %v, want exact %q", err, want)
	}
}

func TestLoadFileMergeWithEmptyRuleFileKeepsBuiltIn(t *testing.T) {
	// rule_file là file 0 byte vẫn là entry hợp lệ: merge với văn bản user
	// rỗng trả built-in nguyên văn (mergeRule giữ nhánh một bên rỗng).
	dir := writeRuleDir(t, map[string]string{
		"rule.json": `{"rules": [{"path": "**/*.go", "rule_file": "empty.md", "merge_system_rule": true}]}`,
		"empty.md":  "",
	})
	fc, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	if got := rules.NewResolver(nil, &fc, nil).Resolve("x/a.go"); got != rules.NewResolver(nil, nil, nil).Resolve("x/a.go") {
		t.Errorf("Resolve(merge empty rule_file) = %q, want built-in verbatim", got)
	}
}

func TestLoadFileMergeUsesCombinedText(t *testing.T) {
	// merge_system_rule merge built-in với văn bản ĐÃ GỘP (rule + rule_file).
	dir := writeRuleDir(t, map[string]string{
		"rule.json": `{"rules": [{"path": "**/*.go", "rule": "inline rules", "rule_file": "go.md", "merge_system_rule": true}]}`,
		"go.md":     "file rules",
	})
	fc, err := rules.LoadFile(filepath.Join(dir, "rule.json"))
	if err != nil {
		t.Fatalf("LoadFile() error = %v", err)
	}
	want := "## System Rules (Mandatory)\n\n" + rules.NewResolver(nil, nil, nil).Resolve("x/a.go") +
		"\n\n---\n\n## User Rules (Mandatory)\n\n" + "inline rules\n\nfile rules"
	if got := rules.NewResolver(nil, &fc, nil).Resolve("x/a.go"); got != want {
		t.Errorf("Resolve(merged combined) = %q, want %q", got, want)
	}
}

func TestGlobalFile(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)

	// Chưa có file → ok=false, không phải error.
	if p, ok := rules.GlobalFile(); ok {
		t.Errorf("GlobalFile() = %q, true; want false without the file", p)
	}

	// File có mặt → trả đúng đường path ~/.code-review/rule.json.
	want := filepath.Join(home, ".code-review", "rule.json")
	if err := os.MkdirAll(filepath.Dir(want), 0o700); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	if err := os.WriteFile(want, []byte(`{"rules":[]}`), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	if p, ok := rules.GlobalFile(); !ok || p != want {
		t.Errorf("GlobalFile() = %q, %v; want %q, true", p, ok, want)
	}

	// Không xác định được home → ok=false.
	t.Setenv("HOME", "")
	if p, ok := rules.GlobalFile(); ok {
		t.Errorf("GlobalFile() with empty HOME = %q, true; want false", p)
	}
}
