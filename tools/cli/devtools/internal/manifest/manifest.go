// Package manifest nạp và kiểm tra lint-format.json — nguồn sự thật duy nhất
// cho routing file → tool của format và lint. Nx plugin lint đọc trực tiếp
// file JSON này cho phần dữ liệu (extension, regex dialect); binary devtools
// là bộ diễn giải duy nhất của hành vi.
package manifest

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"regexp"
)

// FileName là tên file manifest tại workspace root; mọi consumer (Go và TS)
// cùng trỏ vào đây.
const FileName = "lint-format.json"

// Tool mô tả cách resolve và gọi một binary.
type Tool struct {
	// Path là đường dẫn tương đối workspace root, hoặc tên binary trên PATH
	// khi PathTool bật.
	Path string `json:"path"`
	// PathTool: binary toàn cục trên PATH, không resolve qua root.
	PathTool bool `json:"pathTool,omitempty"`
	// EnvPathPrepend: prepend thư mục chứa binary vào PATH của process con —
	// cần cho jactionlint, lặng lẽ bỏ qua shellcheck khi không tìm thấy trên
	// PATH.
	EnvPathPrepend bool `json:"envPathPrepend,omitempty"`
	// Configs là các config glob mức workspace mà tool đọc lúc chạy; consumer
	// TS dùng làm hash inputs của target lint để đổi config phải vô hiệu cache.
	// Engine không đọc trường này (tool tự tìm config của nó).
	Configs []string `json:"configs,omitempty"`
}

// Capability là một cách chạy của tool trong một lớp file: argv theo mode.
// File list được engine nối vào cuối argv.
type Capability struct {
	Tool string `json:"tool"`
	// Write/Check/Fix là argv cho mode tương ứng; Check/Fix rỗng hợp lệ
	// (tool không có mode đó — ví dụ hadolint không tự sửa).
	Write []string `json:"write,omitempty"`
	Check []string `json:"check,omitempty"`
	Fix   []string `json:"fix,omitempty"`
	// DialectArg: flag nhận tên dialect (sqlfluff); engine truyền
	// DialectArg <dialect> trước file list, mỗi dialect một run.
	DialectArg string `json:"dialectArg,omitempty"`
	// LintScope ghi đè LintScope của class cho riêng capability này — cần
	// khi class scope theo project (golangci/cargo) nhưng một tool khác
	// trong class muốn chạy batched tại workspace root (opengrep đọc config
	// tương đối workspace root).
	LintScope *Scope `json:"lintScope,omitempty"`
}

// Scope mô tả phạm vi chạy của một tool lint. Mode "project": chỉ chạy khi
// class có file trong project chứa marker, cwd = thư mục gần nhất có marker
// (golangci, cargo). Mode "workspace": batched mọi file ở cwd workspace root
// (tool đọc config tương đối workspace root, ví dụ opengrep). Mode "file":
// một run riêng cho mỗi file — cho tool chỉ nhận đúng một target (trivy fs).
type Scope struct {
	Mode   string `json:"mode"`
	Marker string `json:"marker,omitempty"`
}

// Class là một nhóm file cùng sở hữu: glob/extension match, formatter và
// danh sách linter. Thứ tự trong mảng là thứ tự precedence khi routing.
type Class struct {
	Name string `json:"name"`
	// Extensions: match theo đuôi file, case-sensitive. Rỗng khi class match
	// bằng FileGlobs.
	Extensions []string `json:"extensions,omitempty"`
	// FileGlobs: match theo đường dẫn, pattern kiểu gitignore với `**`.
	// Class dùng FileGlobs được xét trước class dùng Extensions.
	FileGlobs []string `json:"fileGlobs,omitempty"`
	// DialectSuffixRegex: regex trên basename bắt dialect vào group 1
	// (quy ước `name.<dialect>.sql`). File khớp class nhưng không bắt được
	// dialect bị chặn ở mode lint thay vì fallback dialect mặc định.
	DialectSuffixRegex string `json:"dialectSuffixRegex,omitempty"`
	// Format: formatter sở hữu class; nil khi class không có formatter
	// (actions).
	Format *Capability `json:"format,omitempty"`
	// Lint: danh sách linter; một file có thể bị nhiều tool lint cùng lúc
	// (workflow yml: zizmor + jactionlint).
	Lint []Capability `json:"lint,omitempty"`
	// LintScope áp cho mọi capability trong Lint, trừ capability nào khai
	// báo LintScope riêng thì ghi đè.
	LintScope *Scope `json:"lintScope,omitempty"`

	dialectRe *regexp.Regexp
}

// Dialect trả tên dialect khai báo ở suffix tên file, hoặc rỗng.
func (c *Class) Dialect(base string) string {
	if c.dialectRe == nil {
		return ""
	}
	m := c.dialectRe.FindStringSubmatch(base)
	if len(m) < 2 {
		return ""
	}
	return m[1]
}

// Manifest là toàn bộ routing table.
type Manifest struct {
	Version int             `json:"version"`
	Tools   map[string]Tool `json:"tools"`
	Classes []Class         `json:"classes"`

	byName map[string]*Class
}

// ByName trả class theo tên, nil khi không có.
func (m *Manifest) ByName(name string) *Class {
	return m.byName[name]
}

// ToolSpec trả cấu hình resolve của tool, lỗi khi tool không khai báo.
func (m *Manifest) ToolSpec(name string) (Tool, error) {
	t, ok := m.Tools[name]
	if !ok {
		return Tool{}, fmt.Errorf("tool %q used by a class but missing from tools map", name)
	}
	return t, nil
}

// ESLintLintableExtensions trả hợp extension của các class có eslint trong
// lint list — phần dữ liệu nx-plugin-lint derive để dựng glob lintable.
func (m *Manifest) ESLintLintableExtensions() []string {
	seen := make(map[string]bool)
	var out []string
	for i := range m.Classes {
		c := &m.Classes[i]
		if !lintsWithEslint(c) {
			continue
		}
		for _, ext := range c.Extensions {
			if !seen[ext] {
				seen[ext] = true
				out = append(out, ext)
			}
		}
	}
	return out
}

func lintsWithEslint(c *Class) bool {
	for _, capability := range c.Lint {
		if capability.Tool == "eslint" {
			return true
		}
	}
	return false
}

// Load đọc, parse và kiểm tra manifest tại <root>/lint-format.json.
func Load(root string) (*Manifest, error) {
	dir, err := os.OpenRoot(root)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", root, err)
	}
	defer func() { _ = dir.Close() }()
	data, err := dir.ReadFile(FileName)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", FileName, err)
	}
	var m Manifest
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, fmt.Errorf("parse %s: %w", FileName, err)
	}
	if err := m.validate(); err != nil {
		return nil, fmt.Errorf("invalid %s: %w", FileName, err)
	}
	return &m, nil
}

func (m *Manifest) validate() error {
	if m.Version != 1 {
		return fmt.Errorf("unsupported version %d", m.Version)
	}
	if len(m.Classes) == 0 {
		return errors.New("no classes defined")
	}
	m.byName = make(map[string]*Class, len(m.Classes))
	for i := range m.Classes {
		c := &m.Classes[i]
		if err := m.validateClass(c, i); err != nil {
			return err
		}
		m.byName[c.Name] = c
	}
	return nil
}

func (m *Manifest) validateClass(c *Class, index int) error {
	if c.Name == "" {
		return fmt.Errorf("class #%d has no name", index)
	}
	if _, dup := m.byName[c.Name]; dup {
		return fmt.Errorf("duplicate class %q", c.Name)
	}
	if len(c.Extensions) == 0 && len(c.FileGlobs) == 0 {
		return fmt.Errorf("class %q: needs extensions or fileGlobs", c.Name)
	}
	if len(c.Extensions) > 0 && len(c.FileGlobs) > 0 {
		return fmt.Errorf("class %q: extensions and fileGlobs are mutually exclusive", c.Name)
	}
	if err := m.validateDialect(c); err != nil {
		return err
	}
	if c.DialectSuffixRegex != "" {
		// Class dialect đã chia run theo dialect/bare ở engine; scope "file" ghép
		// vào là mơ hồ và sẽ bị nhánh dialect nuốt im lặng — chặn lúc load.
		if c.LintScope != nil && c.LintScope.Mode == "file" {
			return fmt.Errorf("class %q: lintScope mode \"file\" is incompatible with dialectSuffixRegex", c.Name)
		}
		for _, capability := range c.Lint {
			if capability.LintScope != nil && capability.LintScope.Mode == "file" {
				return fmt.Errorf("class %q: capability %q: lintScope mode \"file\" is incompatible with dialectSuffixRegex", c.Name, capability.Tool)
			}
		}
	}
	if c.Format == nil && len(c.Lint) == 0 {
		return fmt.Errorf("class %q: needs a format or lint capability", c.Name)
	}
	for _, capability := range c.allCapabilities() {
		if _, ok := m.Tools[capability.Tool]; !ok {
			return fmt.Errorf("class %q: tool %q missing from tools map", c.Name, capability.Tool)
		}
		if capability.LintScope != nil {
			if err := validateScopeFields("class "+c.Name+" capability "+capability.Tool, capability.LintScope); err != nil {
				return err
			}
		}
	}
	return validateScope(c)
}

func (m *Manifest) validateDialect(c *Class) error {
	if c.DialectSuffixRegex == "" {
		return nil
	}
	re, err := regexp.Compile(c.DialectSuffixRegex)
	if err != nil {
		return fmt.Errorf("class %q: dialectSuffixRegex: %w", c.Name, err)
	}
	if re.NumSubexp() < 1 {
		return fmt.Errorf("class %q: dialectSuffixRegex needs a capture group", c.Name)
	}
	c.dialectRe = re
	return nil
}

func validateScope(c *Class) error {
	if c.LintScope == nil {
		return nil
	}
	return validateScopeFields("class "+c.Name, c.LintScope)
}

// validateScopeFields kiểm tra một scope của class hoặc capability:
// "project" cần marker, "workspace" và "file" phải không có marker.
func validateScopeFields(what string, scope *Scope) error {
	switch scope.Mode {
	case "project":
		if scope.Marker == "" {
			return fmt.Errorf("%s: lintScope.marker is required in project mode", what)
		}
	case "workspace", "file":
		if scope.Marker != "" {
			return fmt.Errorf("%s: lintScope.marker must be empty in %s mode", what, scope.Mode)
		}
	default:
		return fmt.Errorf("%s: lintScope.mode must be \"project\", \"workspace\" or \"file\"", what)
	}
	return nil
}

func (c *Class) allCapabilities() []Capability {
	out := make([]Capability, 0, 1+len(c.Lint))
	if c.Format != nil {
		out = append(out, *c.Format)
	}
	return append(out, c.Lint...)
}
