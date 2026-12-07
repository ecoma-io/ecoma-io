package agentconfig

import (
	"bytes"
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

// AgentMode là giá trị `mode` mà OpenCode chấp nhận cho một agent.
type AgentMode string

// Ba mode OpenCode hiểu.
const (
	ModePrimary  AgentMode = "primary"
	ModeSubagent AgentMode = "subagent"
	ModeAll      AgentMode = "all"
)

// agentModes là danh sách đóng giá trị mode hợp lệ.
var agentModes = []AgentMode{ModePrimary, ModeSubagent, ModeAll}

// AgentSource là frontmatter của một định nghĩa agent trong `.agents/agents/`.
// Shape là của Claude Code (`name`, `description`, `tools`, `model`), cộng
// thêm `mode`, key chỉ OpenCode hiểu. Mỗi đích sinh ra một biến thể riêng.
type AgentSource struct {
	Name        string
	Description string
	Tools       []string
	Model       string
	Mode        AgentMode
	// Body là phần sau frontmatter, giữ nguyên văn vì đây là system prompt.
	Body string
}

// SkillSource là hai field mà loader của Claude Code đọc từ SKILL.md; skill
// được mirror nguyên văn nên body không đi qua đây.
type SkillSource struct {
	Name        string
	Description string
}

// skillNamePattern là ràng buộc đặt tên của Agent Skills spec: các đoạn
// chữ-số-thường nối bằng dấu gạch ngang.
var skillNamePattern = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// Giới hạn độ dài của Agent Skills spec.
const (
	skillNameMaxLength        = 64
	skillDescriptionMaxLength = 1024
)

// frontmatterPattern tách frontmatter và body; frontmatter phải mở đầu file
// và có dòng đóng riêng.
var frontmatterPattern = regexp.MustCompile(`(?s)^---\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|$)`)

// allowedAgentKeys là key duy nhất được phép trong frontmatter nguồn.
var allowedAgentKeys = map[string]bool{"name": true, "description": true, "tools": true, "model": true, "mode": true}

// toolActions: tool của Claude Code ánh xạ sang `action` trong `permissions`
// của OpenCode. Bảng là danh sách đóng có chủ đích: một tên tool không có ở
// đây là lỗi, không phải thứ bị bỏ qua im lặng. Bỏ qua sẽ khiến một tool gõ
// sai tên trông như đã được cấp quyền trong khi thực tế bị catch-all `deny`
// chặn, nên sai lệch chỉ lộ ra lúc chạy agent.
var toolActions = map[string]string{
	"Agent":           "subagent",
	"AskUserQuestion": "question",
	"Bash":            "shell",
	"BashOutput":      "shell",
	"Edit":            "edit",
	"Glob":            "glob",
	"Grep":            "grep",
	"KillShell":       "shell",
	"MultiEdit":       "edit",
	"NotebookEdit":    "edit",
	"Read":            "read",
	"Skill":           "skill",
	"Task":            "subagent",
	"WebFetch":        "webfetch",
	"WebSearch":       "websearch",
	"Write":           "edit",
}

// ParseSkillSource parse và validate frontmatter của một file SKILL.md nguồn.
// Skill được mirror nguyên văn nên lỗi metadata không thể sửa lúc sinh như
// với agent: một `name` sai hoặc `description` rỗng sẽ thành một skill mà
// loader bỏ qua im lặng. Vì vậy mọi vi phạm là lỗi, và thông báo phải nêu đủ
// file và field để sửa mà không cần đọc lại code sinh. Các key ngoài
// name/description được chấp nhận nguyên trạng: spec Agent Skills cho phép
// key tuỳ chọn (`allowed-tools`, `license`, `metadata`...) và cây skill
// vendored bên ngoài dùng những key đó.
func ParseSkillSource(contents, label string) (SkillSource, error) {
	frontmatter, _, err := parseFrontmatter(contents, label, nil)
	if err != nil {
		return SkillSource{}, err
	}
	name, err := nonEmptyString(frontmatter, "name", label)
	if err != nil {
		return SkillSource{}, err
	}
	if len(name) > skillNameMaxLength {
		return SkillSource{}, fmt.Errorf("%s: \"name\" must be at most %d characters, got %d", label, skillNameMaxLength, len(name))
	}
	if !skillNamePattern.MatchString(name) {
		return SkillSource{}, fmt.Errorf("%s: \"name\" must match %s (lowercase alphanumeric segments separated by hyphens), got %q", label, skillNamePattern.String(), name)
	}
	description, err := nonEmptyString(frontmatter, "description", label)
	if err != nil {
		return SkillSource{}, err
	}
	if len(description) > skillDescriptionMaxLength {
		return SkillSource{}, fmt.Errorf("%s: \"description\" must be at most %d characters, got %d", label, skillDescriptionMaxLength, len(description))
	}
	return SkillSource{Name: name, Description: description}, nil
}

// ParseAgentSource parse và validate một file agent nguồn. Mọi lỗi nêu rõ
// file và key sai: file nguồn do người viết tạo, nên thông báo phải đủ để sửa
// mà không cần đọc lại code sinh.
func ParseAgentSource(contents, label string) (AgentSource, error) {
	frontmatter, offset, err := parseFrontmatter(contents, label, allowedAgentKeys)
	if err != nil {
		return AgentSource{}, err
	}
	name, err := nonEmptyString(frontmatter, "name", label)
	if err != nil {
		return AgentSource{}, err
	}
	description, err := nonEmptyString(frontmatter, "description", label)
	if err != nil {
		return AgentSource{}, err
	}
	model := ""
	switch value := frontmatter["model"].(type) {
	case nil:
	case string:
		if strings.TrimSpace(value) == "" {
			return AgentSource{}, fmt.Errorf("%s: \"model\" must be a non-empty string", label)
		}
		model = strings.TrimSpace(value)
	case stringer:
		return AgentSource{}, fmt.Errorf("%s: \"model\" must be a non-empty string", label)
	default:
		if frontmatter["model"] != nil {
			return AgentSource{}, fmt.Errorf("%s: \"model\" must be a non-empty string", label)
		}
	}

	mode := AgentMode("")
	switch value := frontmatter["mode"].(type) {
	case nil:
	case string:
		trimmed := strings.TrimSpace(value)
		if trimmed == "" || !validMode(trimmed) {
			return AgentSource{}, fmt.Errorf("%s: \"mode\" must be one of %s", label, strings.Join(modeNames(), ", "))
		}
		mode = AgentMode(trimmed)
	default:
		return AgentSource{}, fmt.Errorf("%s: \"mode\" must be one of %s", label, strings.Join(modeNames(), ", "))
	}

	tools, err := parseTools(frontmatter["tools"], label)
	if err != nil {
		return AgentSource{}, err
	}
	for _, tool := range tools {
		if _, known := toolActions[tool]; !known {
			return AgentSource{}, fmt.Errorf("%s: unknown tool %q (known: %s)", label, tool, strings.Join(toolNames(), ", "))
		}
	}
	return AgentSource{
		Name:        name,
		Description: description,
		Tools:       tools,
		Model:       model,
		Mode:        mode,
		Body:        contents[offset:],
	}, nil
}

// stringer nhận diện scalar YAML không phải string (số, bool) để báo lỗi kiểu.
type stringer = interface{ String() string }

func validMode(mode string) bool {
	for _, candidate := range agentModes {
		if string(candidate) == mode {
			return true
		}
	}
	return false
}

func modeNames() []string {
	names := make([]string, len(agentModes))
	for i, mode := range agentModes {
		names[i] = string(mode)
	}
	return names
}

func toolNames() []string {
	names := make([]string, 0, len(toolActions))
	for name := range toolActions {
		names = append(names, name)
	}
	for i := 1; i < len(names); i++ {
		for j := i; j > 0 && names[j] < names[j-1]; j-- {
			names[j], names[j-1] = names[j-1], names[j]
		}
	}
	return names
}

// parseFrontmatter tách và parse YAML frontmatter; allowedKeys nil nghĩa là
// không lọc key (skill chấp nhận key tuỳ chọn). Trả offset bắt đầu phần body.
func parseFrontmatter(contents, label string, allowedKeys map[string]bool) (map[string]any, int, error) {
	match := frontmatterPattern.FindStringSubmatchIndex(contents)
	if match == nil {
		return nil, 0, fmt.Errorf("%s: missing YAML frontmatter", label)
	}
	raw := contents[match[2]:match[3]]
	var frontmatter map[string]any
	if err := yaml.Unmarshal([]byte(raw), &frontmatter); err != nil {
		return nil, 0, fmt.Errorf("%s: invalid YAML frontmatter: %w", label, err)
	}
	if frontmatter == nil {
		return nil, 0, fmt.Errorf("%s: frontmatter must be a YAML mapping", label)
	}
	if allowedKeys != nil {
		for key := range frontmatter {
			if !allowedKeys[key] {
				return nil, 0, fmt.Errorf("%s: unsupported frontmatter key %q", label, key)
			}
		}
	}
	return frontmatter, match[1], nil
}

func nonEmptyString(frontmatter map[string]any, field, label string) (string, error) {
	value, ok := frontmatter[field]
	if !ok {
		return "", fmt.Errorf("%s: frontmatter requires a non-empty %q", label, field)
	}
	text, isString := value.(string)
	if !isString {
		return "", fmt.Errorf("%s: frontmatter %q must be a string", label, field)
	}
	if strings.TrimSpace(text) == "" {
		return "", fmt.Errorf("%s: frontmatter requires a non-empty %q", label, field)
	}
	return text, nil
}

// parseTools đọc `tools` ở cả hai dạng mà Claude Code chấp nhận: chuỗi phân
// tách bằng dấu phẩy, hoặc một YAML list. Danh sách rỗng bị từ chối thay vì
// được hiểu là "không có tool nào": OpenCode không phân biệt được ý định đó
// với một lỗi gõ, còn Claude thì nhận `tools: ""` như một giá trị rác. Agent
// không cần giới hạn tool phải bỏ hẳn key.
func parseTools(value any, label string) ([]string, error) {
	if value == nil {
		return nil, nil
	}
	var raw []any
	switch typed := value.(type) {
	case []any:
		raw = typed
	case string:
		for part := range strings.SplitSeq(typed, ",") {
			raw = append(raw, part)
		}
	default:
		raw = []any{typed}
	}
	var tools []string
	for _, item := range raw {
		text, isString := item.(string)
		if !isString {
			return nil, fmt.Errorf("%s: tools must be a comma-separated string or a list of strings", label)
		}
		if tool := strings.TrimSpace(text); tool != "" {
			tools = append(tools, tool)
		}
	}
	if len(tools) == 0 {
		return nil, fmt.Errorf("%s: \"tools\" names no tool; omit the key to keep the default tool set", label)
	}
	return tools, nil
}

// RenderClaudeAgent sinh file agent cho Claude Code. Giữ nguyên các key của
// nguồn, chỉ chuẩn hoá `tools` về dạng chuỗi phân tách bằng dấu phẩy để hai
// lần chạy cho ra cùng byte. `mode` không được ghi ra: Claude Code không có
// field này trong frontmatter agent.
func RenderClaudeAgent(agent AgentSource) string {
	var lines []string
	lines = append(lines,
		"---",
		"name: "+quote(agent.Name),
		"description: "+quote(agent.Description),
	)
	if agent.Tools != nil {
		lines = append(lines, "tools: "+quote(strings.Join(agent.Tools, ", ")))
	}
	if agent.Model != "" {
		lines = append(lines, "model: "+quote(agent.Model))
	}
	lines = append(lines, "---")
	return strings.Join(lines, "\n") + "\n" + agent.Body
}

// OpencodeRendered là nội dung file OpenCode cùng các cảnh báo phát sinh lúc
// render.
type OpencodeRendered struct {
	Contents string
	Warnings []string
}

// RenderOpencodeAgent sinh file agent cho OpenCode. OpenCode khai báo tool
// access bằng `permissions` chứ không có field `tools`, và mặc định
// `mode: primary` cho agent tuỳ custom, nên thiếu `mode: subagent` thì một
// subagent sẽ chiếm chỗ của agent chính. Vì vậy `mode` của nguồn được ghi ra,
// và nguồn không khai báo thì mặc định là `subagent`. Rule khai báo sau thắng
// rule khai báo trước, nên catch-all `deny` phải đứng đầu để các `allow` phía
// sau mới có tác dụng giới hạn. `model` chỉ được truyền khi có dạng
// `provider/model`: Claude chấp nhận alias như `sonnet`, OpenCode thì không.
// Bỏ alias kèm cảnh báo trung thực hơn là sinh một file OpenCode từ chối hoặc
// âm thầm trỏ sai model.
func RenderOpencodeAgent(agent AgentSource) (OpencodeRendered, error) {
	var warnings []string
	lines := []string{
		"---",
		"description: " + quote(agent.Description),
		"mode: " + func() string {
			if agent.Mode == "" {
				return string(ModeSubagent)
			}
			return string(agent.Mode)
		}(),
	}
	if agent.Model != "" {
		if strings.Contains(agent.Model, "/") {
			lines = append(lines, "model: "+quote(agent.Model))
		} else {
			warnings = append(warnings, fmt.Sprintf("model %q is not in OpenCode's provider/model form; omitting it so OpenCode uses its default model", agent.Model))
		}
	}
	if agent.Tools != nil {
		var actions []string
		for _, tool := range agent.Tools {
			action, known := toolActions[tool]
			if !known {
				return OpencodeRendered{}, fmt.Errorf("unknown tool in agent frontmatter: %s", tool)
			}
			if !containsString(actions, action) {
				actions = append(actions, action)
			}
		}
		lines = append(lines, "permissions:", `  - action: "*"`, `    resource: "*"`, "    effect: deny")
		for _, action := range actions {
			lines = append(lines, "  - action: "+quote(action), `    resource: "*"`, "    effect: allow")
		}
	}
	lines = append(lines, "---")
	return OpencodeRendered{Contents: strings.Join(lines, "\n") + "\n" + agent.Body, Warnings: warnings}, nil
}

// quote: chuỗi JSON là một YAML double-quoted scalar hợp lệ, nên dùng luôn
// để escape. Escape HTML phải tắt để byte-identical với JSON.stringify của
// TS (dấu <,>,& không bị mã hóa <).
func quote(value string) string {
	var buf bytes.Buffer
	encoder := json.NewEncoder(&buf)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return `"` + `"`
	}
	return strings.TrimSuffix(buf.String(), "\n")
}

func containsString(values []string, target string) bool {
	return slices.Contains(values, target)
}
