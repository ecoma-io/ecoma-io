// Package manifest nạp và kiểm tra toolchain.yaml — nguồn sự thật duy nhất
// cho cả cài đặt toolchain (version, assets, schemas), routing file → tool
// của format và lint, lẫn bảng job của git hook. Nx plugin lint đọc trực tiếp
// file YAML này cho phần dữ liệu (extension, regex dialect, config glob);
// binary devtools là bộ diễn giải duy nhất của hành vi.
package manifest

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"gopkg.in/yaml.v3"
)

// FileName là tên file manifest tại workspace root; mọi consumer (Go và TS)
// cùng trỏ vào đây.
const FileName = "toolchain.yaml"

// SchemaVersion là phiên bản cấu trúc manifest mà engine này hiểu; file lệch
// phiên bản bị từ chối thay vì đoán.
const SchemaVersion = 3

// Tool mô tả cách resolve và gọi một binary, cộng thông tin cài đặt khi tool
// do devtools quản lý (có Version).
type Tool struct {
	// Path là đường dẫn tương đối workspace root, hoặc tên binary trên PATH
	// khi PathTool bật. Rỗng hợp lệ chỉ khi tool installable: lúc load được
	// suy ra `.toolchains/<name>`.
	Path string `yaml:"path"`
	// PathTool: binary toàn cục trên PATH, không resolve qua root.
	PathTool bool `yaml:"pathTool,omitempty"`
	// EnvPathPrepend: prepend thư mục chứa binary vào PATH của process con —
	// cần cho jactionlint, lặng lẽ bỏ qua shellcheck khi không tìm thấy trên
	// PATH.
	EnvPathPrepend bool `yaml:"envPathPrepend,omitempty"`
	// Configs là các config glob mức workspace mà tool đọc lúc chạy; consumer
	// TS dùng làm hash inputs của target lint để đổi config phải vô hiệu cache.
	// Engine không đọc trường này (tool tự tìm config của nó).
	Configs []string `yaml:"configs,omitempty"`

	// --- Phần cài đặt; rỗng với tool do pnpm/PATH sở hữu ---

	// Version pin phiên bản; rỗng nghĩa là devtools không cài tool này.
	Version string `yaml:"version,omitempty"`
	// Kind: "binary" (mặc định) là release binary GitHub với checksum là ranh
	// giới tin cậy; "venv" là app PyPI cài bằng python3 -m venv + pip, không
	// có checksum artifact (integrity do PyPI/pip đảm bảo).
	Kind string `yaml:"kind,omitempty"`
	// Package tên package PyPI; bắt buộc và chỉ có nghĩa khi Kind là venv.
	Package string `yaml:"package,omitempty"`
	// Repository URL nguồn của tool; bắt buộc với tool installable.
	Repository string `yaml:"repository,omitempty"`
	// VersionArgs là argv probe phiên bản (mặc định ["--version"]).
	VersionArgs []string `yaml:"version_args,omitempty"`
	// Assets map `<os>/<arch>` → artifact; bắt buộc với kind binary.
	Assets map[string]Asset `yaml:"assets,omitempty"`
	// Schemas pin JSON Schema theo phiên bản tool; sync về `.schemas/`.
	Schemas []SchemaPin `yaml:"schemas,omitempty"`
}

// Asset mô tả artifact của một nền tảng.
type Asset struct {
	// Archive: "raw" là binary trần; "tar.gz" là archive chứa binary theo
	// Executable.
	Archive string `yaml:"archive"`
	// Executable là đường dẫn binary bên trong archive (bắt buộc với tar.gz).
	Executable string `yaml:"executable,omitempty"`
	// SHA256 hex của artifact, ranh giới tin cậy trước khi byte nào được ghi.
	SHA256 string `yaml:"sha256"`
	// URL tải artifact; http(s) bắt buộc.
	URL string `yaml:"url"`
}

// SchemaPin gắn một URL JSON Schema vào tên file trong `.schemas/`; template
// {{version}} trong URL được thay bằng Version của tool lúc sync.
type SchemaPin struct {
	File string `yaml:"file"`
	URL  string `yaml:"url"`
}

// Installable trả true khi devtools quản lý việc cài tool (có Version).
func (t Tool) Installable() bool {
	return t.Version != ""
}

// IsVenv trả true khi tool là app PyPI kind venv.
func (t Tool) IsVenv() bool {
	return t.Kind == "venv"
}

// ProbeArgs trả argv probe phiên bản với mặc định ["--version"].
func (t Tool) ProbeArgs() []string {
	if len(t.VersionArgs) > 0 {
		return t.VersionArgs
	}
	return []string{"--version"}
}

// Capability là một cách chạy của tool trong một lớp file: argv theo mode.
// File list được engine nối vào cuối argv.
type Capability struct {
	Tool string `yaml:"tool"`
	// Write/Check/Fix là argv cho mode tương ứng; Check/Fix rỗng hợp lệ
	// (tool không có mode đó — ví dụ hadolint không tự sửa).
	Write []string `yaml:"write,omitempty"`
	Check []string `yaml:"check,omitempty"`
	Fix   []string `yaml:"fix,omitempty"`
	// DialectArg: flag nhận tên dialect (sqlfluff); engine truyền
	// DialectArg <dialect> trước file list, mỗi dialect một run.
	DialectArg string `yaml:"dialectArg,omitempty"`
	// LintScope ghi đè LintScope của class cho riêng capability này — cần
	// khi class scope theo project (golangci/cargo) nhưng một tool khác
	// trong class muốn chạy batched tại workspace root (opengrep đọc config
	// tương đối workspace root).
	LintScope *Scope `yaml:"lintScope,omitempty"`
}

// Scope mô tả phạm vi chạy của một tool lint. Mode "project": chỉ chạy khi
// class có file trong project chứa marker, cwd = thư mục gần nhất có marker
// (golangci, cargo). Mode "workspace": batched mọi file ở cwd workspace root
// (tool đọc config tương đối workspace root, ví dụ opengrep). Mode "file":
// một run riêng cho mỗi file — cho tool chỉ nhận đúng một target (trivy fs).
type Scope struct {
	Mode   string `yaml:"mode"`
	Marker string `yaml:"marker,omitempty"`
}

// Class là một nhóm file cùng sở hữu: glob/extension match, formatter và
// danh sách linter. Thứ tự trong mảng là thứ tự precedence khi routing.
type Class struct {
	Name string `yaml:"name"`
	// Extensions: match theo đuôi file, case-sensitive. Rỗng khi class match
	// bằng FileGlobs.
	Extensions []string `yaml:"extensions,omitempty"`
	// FileGlobs: match theo đường dẫn, pattern kiểu gitignore với `**`.
	// Class dùng FileGlobs được xét trước class dùng Extensions.
	FileGlobs []string `yaml:"fileGlobs,omitempty"`
	// DialectSuffixRegex: regex trên basename bắt dialect vào group 1
	// (quy ước `name.<dialect>.sql`). File khớp class nhưng không bắt được
	// dialect bị chặn ở mode lint thay vì fallback dialect mặc định.
	DialectSuffixRegex string `yaml:"dialectSuffixRegex,omitempty"`
	// Format: formatter sở hữu class; nil khi class không có formatter
	// (actions).
	Format *Capability `yaml:"format,omitempty"`
	// Lint: danh sách linter; một file có thể bị nhiều tool lint cùng lúc
	// (workflow yml: zizmor + jactionlint).
	Lint []Capability `yaml:"lint,omitempty"`
	// LintScope áp cho mọi capability trong Lint, trừ capability nào khai
	// báo LintScope riêng thì ghi đè.
	LintScope *Scope `yaml:"lintScope,omitempty"`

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

// HookJob là một lệnh của git hook: `run` là argv không qua shell, với
// placeholder `{staged_files}` (file staged, loại file xoá) và `{1}`..`{9}`
// (tham số vị trí git truyền cho hook).
type HookJob struct {
	Name string `yaml:"name"`
	Run  string `yaml:"run"`
	// StageFixed: sau khi job pass, re-stage các file staged đã truyền —
	// formatter sửa tại chỗ phải vào commit.
	StageFixed bool `yaml:"stage_fixed,omitempty"`
}

// GitHook là định nghĩa một git hook: danh sách job, chạy song song khi
// Parallel bật (mọi job đều chạy bất chấp fail); tuần tự thì dừng ở fail đầu
// tiên.
type GitHook struct {
	Parallel bool      `yaml:"parallel,omitempty"`
	Jobs     []HookJob `yaml:"jobs"`
}

// Manifest là toàn bộ cấu hình devtools: bảng tool (cài + dùng), routing và
// bảng git hook.
type Manifest struct {
	SchemaVersion int                `yaml:"schema_version"`
	Tools         map[string]Tool    `yaml:"tools"`
	Classes       []Class            `yaml:"classes"`
	GitHooks      map[string]GitHook `yaml:"githooks,omitempty"`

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

// Load đọc, parse và kiểm tra manifest tại <root>/toolchain.yaml.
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
	// KnownFields: key lạ trong YAML là lỗi cấu hình, không phải trường bị bỏ
	// quên im lặng — tương đương additionalProperties: false của schema cũ.
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	var m Manifest
	if err := decoder.Decode(&m); err != nil {
		return nil, fmt.Errorf("parse %s: %w", FileName, err)
	}
	if err := m.validate(); err != nil {
		return nil, fmt.Errorf("invalid %s: %w", FileName, err)
	}
	return &m, nil
}

func (m *Manifest) validate() error {
	if m.SchemaVersion != SchemaVersion {
		return fmt.Errorf("unsupported schema_version %d (want %d)", m.SchemaVersion, SchemaVersion)
	}
	if len(m.Tools) == 0 {
		return errors.New("no tools defined")
	}
	for name, tool := range m.Tools {
		if err := validateInstall(name, tool); err != nil {
			return err
		}
		if !tool.Installable() && tool.Path == "" && !tool.PathTool {
			return fmt.Errorf("tool %q: non-installable tool needs a path", name)
		}
		// Tool installable không khai path: binary luôn nằm tại
		// `.toolchains/<name>` sau khi install — suy ra một lần lúc load để
		// engine không nhánh logic.
		if tool.Installable() && tool.Path == "" && !tool.PathTool {
			tool.Path = filepath.ToSlash(filepath.Join(".toolchains", name))
			m.Tools[name] = tool
		}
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
	return m.validateGithooks()
}

// gitHookNames là tên hook thật của git (git help hooks): khai tên lạ thì
// shim vẫn được ghi nhưng git không bao giờ gọi nó — chặn lúc load thay vì
// để shim chết im lặng.
var gitHookNames = []string{
	"applypatch-msg",
	"commit-msg",
	"fsmonitor-watchman",
	"p4-changelist",
	"p4-post-changelist",
	"p4-prepare-changelist",
	"p4-pre-submit",
	"post-applypatch",
	"post-checkout",
	"post-commit",
	"post-index-change",
	"post-merge",
	"post-receive",
	"post-rewrite",
	"post-update",
	"pre-applypatch",
	"pre-auto-gc",
	"pre-merge-commit",
	"pre-push",
	"pre-commit",
	"pre-rebase",
	"pre-receive",
	"prepare-commit-msg",
	"proc-receive",
	"push-to-checkout",
	"reference-transaction",
	"sendemail-validate",
	"update",
}

// HookNames trả tên git hook mà khóa githooks của manifest chấp nhận;
// toolchain.schema.json ghim cùng danh sách qua enum propertyNames.
func HookNames() []string {
	return slices.Clone(gitHookNames)
}

func (m *Manifest) validateGithooks() error {
	for name, hook := range m.GitHooks {
		if !slices.Contains(gitHookNames, name) {
			return fmt.Errorf("githook %q: unknown git hook name (see git help hooks)", name)
		}
		if len(hook.Jobs) == 0 {
			return fmt.Errorf("githook %q: needs at least one job", name)
		}
		seen := make(map[string]int, len(hook.Jobs))
		for i, job := range hook.Jobs {
			if job.Name == "" {
				return fmt.Errorf("githook %q: jobs[%d] has no name", name, i)
			}
			if strings.TrimSpace(job.Run) == "" {
				return fmt.Errorf("githook %q job %q: run is required", name, job.Name)
			}
			if err := ValidateRunGrammar(job.Run); err != nil {
				return fmt.Errorf("githook %q job %q: %w", name, job.Name, err)
			}
			if prev, dup := seen[job.Name]; dup {
				return fmt.Errorf("githook %q: duplicate job name %q (jobs %d and %d)", name, job.Name, prev, i)
			}
			seen[job.Name] = i
		}
	}
	return nil
}

// StagedFilesArg là placeholder của dòng run nở thành một argv element mỗi
// file staged.
const StagedFilesArg = "{staged_files}"

// hookArgRe nhận placeholder tham số vị trí {1}..{9} của git hook.
var hookArgRe = regexp.MustCompile(`^\{([1-9])\}$`)

// HookArgIndex trả tham số vị trí mà placeholder `field` tham chiếu; ok=false
// khi field không phải placeholder {N}.
func HookArgIndex(field string) (int, bool) {
	match := hookArgRe.FindStringSubmatch(field)
	if match == nil {
		return 0, false
	}
	n, _ := strconv.Atoi(match[1])
	return n, true
}

// ValidateRunGrammar kiểm placeholder của một dòng run: chỉ chấp nhận
// `{staged_files}` và `{1}`..`{9}` nguyên một field; mọi field khác chứa dấu
// ngoặc là lỗi cấu hình. Luật này là nguồn duy nhất, executor nở đúng theo nó
// nên config hỏng bị chặn lúc load thay vì lúc hook chạy.
func ValidateRunGrammar(run string) error {
	for field := range strings.FieldsSeq(run) {
		switch {
		case field == StagedFilesArg, hookArgRe.MatchString(field):
		case strings.ContainsAny(field, "{}"):
			return fmt.Errorf("unknown placeholder %q (only %s and {1}..{9} are supported)", field, StagedFilesArg)
		}
	}
	return nil
}

// ExpandRun biến một dòng `run` của manifest thành argv: tách theo khoảng
// trắng, `{staged_files}` nở thành một argv element mỗi file staged (rỗng thì
// biến mất), `{N}` lấy tham số vị trí của hook; mọi field khác chứa dấu
// ngoặc là lỗi cấu hình — fail closed thay vì truyền nguyên văn. Cùng luật
// grammar với ValidateRunGrammar trong một package nên hai bên không thể
// lệch nhau.
func ExpandRun(run string, staged, hookArgs []string) ([]string, error) {
	var argv []string
	for field := range strings.FieldsSeq(run) {
		if field == StagedFilesArg {
			argv = append(argv, staged...)
			continue
		}
		if n, ok := HookArgIndex(field); ok {
			if n > len(hookArgs) {
				return nil, fmt.Errorf("placeholder {%d} has no argument (the hook received %d)", n, len(hookArgs))
			}
			argv = append(argv, hookArgs[n-1])
			continue
		}
		if strings.ContainsAny(field, "{}") {
			return nil, fmt.Errorf("unknown placeholder %q (only %s and {1}..{9} are supported)", field, StagedFilesArg)
		}
		argv = append(argv, field)
	}
	return argv, nil
}

var (
	assetKeyRe   = regexp.MustCompile(`^(linux|darwin|windows)/(x64|arm64|x86)$`)
	sha256Re     = regexp.MustCompile(`^[0-9a-f]{64}$`)
	schemaFileRe = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*\.json$`)
	toolNameRe   = regexp.MustCompile(`^[a-z][a-z0-9._-]*$`)
	httpPrefixRe = regexp.MustCompile(`^https?://`)
)

// validateInstall kiểm tra phần cài đặt của một tool entry: semantics mà
// struct tags không diễn đạt được (kind venv cần package và cấm assets, kind
// binary cần assets, checksum hex 64, URL http(s), tar.gz cần executable).
func validateInstall(name string, tool Tool) error {
	if !toolNameRe.MatchString(name) {
		return fmt.Errorf("tool %q: name must match %s", name, toolNameRe.String())
	}
	if !tool.Installable() {
		return validateNoInstallFields(name, tool)
	}
	switch tool.Kind {
	case "", "binary", "venv":
	default:
		return fmt.Errorf("tool %q: kind must be \"binary\" or \"venv\"", name)
	}
	if !httpPrefixRe.MatchString(tool.Repository) {
		return fmt.Errorf("tool %q: repository must be an http(s) URL", name)
	}
	if err := validateKindShape(name, tool); err != nil {
		return err
	}
	for key, asset := range tool.Assets {
		if err := validateAsset(name, key, asset); err != nil {
			return err
		}
	}
	for i, pin := range tool.Schemas {
		if err := validateSchemaPin(name, i, pin); err != nil {
			return err
		}
	}
	return nil
}

// validateNoInstallFields từ chối tool không version nhưng vẫn set một trong
// các field cài đặt.
func validateNoInstallFields(name string, tool Tool) error {
	if tool.Kind != "" || tool.Package != "" || tool.Repository != "" || len(tool.Assets) > 0 || len(tool.VersionArgs) > 0 || len(tool.Schemas) > 0 {
		return fmt.Errorf("tool %q: install fields set without version", name)
	}
	return nil
}

// validateKindShape kiểm ràng buộc theo kind: venv cần package và cấm assets,
// binary cần assets.
func validateKindShape(name string, tool Tool) error {
	if tool.IsVenv() {
		if tool.Package == "" {
			return fmt.Errorf("tool %q: kind 'venv' requires 'package'", name)
		}
		if len(tool.Assets) > 0 {
			return fmt.Errorf("tool %q: kind 'venv' takes no 'assets'", name)
		}
		return nil
	}
	if len(tool.Assets) == 0 {
		return fmt.Errorf("tool %q: missing 'assets'", name)
	}
	return nil
}

// validateAsset kiểm một entry assets: key os/arch, checksum hex 64, URL
// http(s), tar.gz cần executable.
func validateAsset(name, key string, asset Asset) error {
	if !assetKeyRe.MatchString(key) {
		return fmt.Errorf("tool %q: asset key %q must match <os>/<arch> (linux|darwin|windows)/(x64|arm64|x86)", name, key)
	}
	if !sha256Re.MatchString(asset.SHA256) {
		return fmt.Errorf("tool %q asset %s: sha256 must be 64 hex chars", name, key)
	}
	if !httpPrefixRe.MatchString(asset.URL) {
		return fmt.Errorf("tool %q asset %s: url must be an http(s) URL", name, key)
	}
	if asset.Archive == "tar.gz" && asset.Executable == "" {
		return fmt.Errorf("tool %q asset %s: tar.gz asset requires 'executable' path inside archive", name, key)
	}
	if asset.Archive != "raw" && asset.Archive != "tar.gz" {
		return fmt.Errorf("tool %q asset %s: archive must be \"raw\" or \"tar.gz\"", name, key)
	}
	return nil
}

// validateSchemaPin kiểm một schema pin: file là tên .json an toàn, URL
// http(s).
func validateSchemaPin(name string, index int, pin SchemaPin) error {
	if !schemaFileRe.MatchString(pin.File) || strings.Contains(pin.File, "..") {
		return fmt.Errorf("tool %q schemas[%d]: file must be a safe .json name", name, index)
	}
	if !httpPrefixRe.MatchString(pin.URL) {
		return fmt.Errorf("tool %q schemas[%d]: url must be an http(s) URL", name, index)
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
