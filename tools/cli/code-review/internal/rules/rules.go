// Package rules nạp và phân giải rule review từ file rule.json của dự án,
// kèm bộ so khớp glob và tài liệu rule dựng sẵn.
package rules

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// Trần kích thước: file rule.json tối đa 256 KiB, văn bản mỗi entry tối đa
// 64 KiB để chặn prompt LLM phình vô hạn do cấu hình sai.
const (
	maxFileBytes = 256 << 10
	maxRuleBytes = 64 << 10
)

// Entry là một rule trong file rule.json: pattern glob áp dụng cho path
// file đã thay đổi và văn bản rule markdown, nội dòng qua Rule và/hoặc
// qua file markdown ngoài tham chiếu bởi RuleFile. LoadFile gộp nội dung
// RuleFile vào Rule (rule trước, rule_file sau); RuleFile giữ nguyên để
// báo lỗi/reporting.
type Entry struct {
	Path            string // glob pattern
	Rule            string // văn bản rule đã gộp (inline + rule_file)
	RuleFile        string `json:"rule_file,omitempty"` // path file markdown tham chiếu
	MergeSystemRule bool   `json:"merge_system_rule,omitempty"`
}

// FileConfig là nội dung file rule.json đã parse.
type FileConfig struct {
	Rules   []Entry  `json:"rules"`
	Include []string `json:"include,omitempty"`
	Exclude []string `json:"exclude,omitempty"`
}

// LoadFile parse path thành FileConfig; mọi lỗi có tiền tố "usage:"
// (caller quy đổi thành exit 2).
func LoadFile(path string) (FileConfig, error) {
	info, err := os.Stat(path)
	if err != nil {
		return FileConfig{}, fmt.Errorf("usage: invalid rule file %s: %w", path, err)
	}
	if info.Size() > maxFileBytes {
		return FileConfig{}, fmt.Errorf("usage: rule file %s exceeds 256 KiB", path)
	}
	// #nosec G304 -- path đến từ cờ --rule / rule.json auto-discovery, đã
	// được Stat kiểm tra tồn tại ngay phía trên; đọc file là mục đích của hàm.
	data, err := os.ReadFile(path)
	if err != nil {
		return FileConfig{}, fmt.Errorf("usage: invalid rule file %s: %w", path, err)
	}
	var fc FileConfig
	if err := json.Unmarshal(data, &fc); err != nil {
		return FileConfig{}, fmt.Errorf("usage: invalid rule file %s: %w", path, err)
	}
	// Gộp văn bản rule_file (nếu có) vào từng entry; đường dẫn tương đối
	// phân giải theo thư mục chứa rule.json tham chiếu.
	dir := filepath.Dir(path)
	for i := range fc.Rules {
		if err := resolveEntryRule(&fc.Rules[i], dir); err != nil {
			return FileConfig{}, err
		}
	}
	for _, e := range fc.Rules {
		if len(e.Rule) > maxRuleBytes {
			return FileConfig{}, fmt.Errorf("usage: rule text for pattern %q exceeds 64 KiB", e.Path)
		}
	}
	return fc, nil
}

// resolveEntryRule kiểm tra entry có ít nhất một nguồn văn bản (rule hoặc
// rule_file; entry không có cả hai là usage error, không còn entry
// "chỉ merge" rỗng hợp lệ), rồi đọc và gộp nội dung rule_file vào
// entry.Rule theo thứ tự rule trước, rule_file sau. Path tuyệt đối được
// dùng nguyên văn; path tương đối phân giải theo dir của rule.json tham
// chiếu (project → repo root, global → ~/.code-review/, --rule → thư mục
// chứa file được trỏ tới).
func resolveEntryRule(e *Entry, dir string) error {
	if e.Rule == "" && e.RuleFile == "" {
		return fmt.Errorf("usage: rule entry for pattern %q must set rule or rule_file", e.Path)
	}
	if e.RuleFile == "" {
		return nil
	}
	if !strings.EqualFold(filepath.Ext(e.RuleFile), ".md") {
		return fmt.Errorf("usage: rule_file %q must be a markdown (.md) file", e.RuleFile)
	}
	p := e.RuleFile
	if !filepath.IsAbs(p) {
		p = filepath.Join(dir, p)
	}
	// #nosec G304 -- path rule_file đến từ rule.json đã validate (.md) và
	// được phân giải theo thư mục chứa; đọc file là mục đích của hàm.
	data, err := os.ReadFile(p)
	if err != nil {
		return fmt.Errorf("usage: cannot read rule file %s: %w", p, err)
	}
	if len(data) > maxRuleBytes {
		return fmt.Errorf("usage: rule file %s exceeds 64 KiB", p)
	}
	if e.Rule != "" {
		e.Rule += "\n\n" + string(data)
	} else {
		e.Rule = string(data)
	}
	return nil
}

// AutoFile trả đường dẫn rule.json mặc định ở repo root
// (<repo root>/.code-review/rule.json), xác định repo root qua
// "git rev-parse --show-toplevel" chạy ở thư mục hiện tại; ok=false khi
// không xác định được repo root hoặc file không tồn tại, không bao giờ
// trả error vì sự vắng mặt.
func AutoFile() (string, bool) {
	out, err := exec.CommandContext(context.Background(), "git", "rev-parse", "--show-toplevel").Output() // shortcut: AutoFile has no ctx param
	if err != nil {
		return "", false
	}
	p := filepath.Join(strings.TrimSpace(string(out)), ".code-review", "rule.json")
	if _, err := os.Stat(p); err != nil {
		return "", false
	}
	return p, true
}

// GlobalFile trả đường dẫn rule.json toàn cục của người dùng
// (~/.code-review/rule.json); ok=false khi không xác định được home hoặc
// file không tồn tại, không bao giờ trả error vì sự vắng mặt.
func GlobalFile() (string, bool) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", false
	}
	p := filepath.Join(home, ".code-review", "rule.json")
	if _, err := os.Stat(p); err != nil {
		return "", false
	}
	return p, true
}

// Resolver phân giải văn bản rule cho một path file đã thay đổi.
type Resolver interface {
	Resolve(path string) string
}

// NewResolver dựng Resolver theo thứ tự ưu tiên custom > project > global
// > built-in: entry khớp đầu tiên của lớp cao hơn thắng, văn bản là
// entry.Rule (hoặc bản merge với built-in khi MergeSystemRule); không lớp
// nào khớp thì dùng doc built-in theo ngôn ngữ của path.
func NewResolver(custom, project, global *FileConfig) Resolver {
	return resolver{custom: custom, project: project, global: global}
}

type resolver struct {
	custom, project, global *FileConfig
}

// Resolve trả văn bản rule cho path theo thứ tự ưu tiên của NewResolver;
// trong một lớp, entry khớp đầu tiên (giữ thứ tự khai báo) thắng.
func (r resolver) Resolve(p string) string {
	for _, fc := range []*FileConfig{r.custom, r.project, r.global} {
		if fc == nil {
			continue
		}
		for _, e := range fc.Rules {
			if !MatchGlob(e.Path, p) {
				continue
			}
			if e.MergeSystemRule {
				return mergeRule(builtinDoc(p), e.Rule)
			}
			return e.Rule
		}
	}
	return builtinDoc(p)
}

// mergeRule ghép văn bản built-in (system) và văn bản user theo định dạng
// prompt chuẩn; một bên rỗng thì trả bên kia nguyên văn.
func mergeRule(system, user string) string {
	switch {
	case system == "":
		return user
	case user == "":
		return system
	default:
		return "## System Rules (Mandatory)\n\n" + system +
			"\n\n---\n\n## User Rules (Mandatory)\n\n" + user
	}
}

// Filter là bộ lọc include/exclude file từ một FileConfig.
type Filter struct {
	Include, Exclude []string
}

// Included báo path có đi qua bộ lọc include: đúng khi không có pattern
// include nào, hoặc path khớp ít nhất một pattern (không phân biệt
// hoa/thường).
func (f Filter) Included(p string) bool {
	if len(f.Include) == 0 {
		return true
	}
	for _, pat := range f.Include {
		if MatchGlob(pat, p) {
			return true
		}
	}
	return false
}

// Excluded báo path có bị cấm bởi pattern exclude nào không (không phân
// biệt hoa/thường).
func (f Filter) Excluded(p string) bool {
	for _, pat := range f.Exclude {
		if MatchGlob(pat, p) {
			return true
		}
	}
	return false
}
