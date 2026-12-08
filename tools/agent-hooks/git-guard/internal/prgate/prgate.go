// Package prgate nhận diện lệnh gh tạo/sửa pull request trong payload hook và
// lập kế hoạch kiểm tra body theo chính sách ngôn ngữ (body tiếng Việt).
//
// Thuần logic, không I/O: mọi nhu cầu đọc body được trả về cho caller qua
// Request (hook chạy CLI language-policy, test dùng fake). Quy tắc tổng quát:
// dạng không mô hình hoá được ⇒ chặn (fail-closed); target repo khác (qua -R
// hay GH_REPO) thì nằm ngoài phạm vi của workspace này.
package prgate

import (
	"regexp"
	"slices"
	"strings"

	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
)

// Request mô tả một lần kiểm tra body mà caller phải thực hiện qua CLI
// language-policy (--pr-body-file): File là đường dẫn body (dạng --body-file,
// "-" không bao giờ xuất hiện ở đây), Stdin là body inline (dạng --body).
// Hai trường loại trừ nhau và luôn có đúng một trường được đặt.
type Request struct {
	File  string
	Stdin string
}

// Action là kế hoạch cho một payload: chặn thẳng kèm lý do, hoặc cần caller
// kiểm tra body (Check khác nil).
type Action struct {
	Block string
	Check *Request
}

// scan là kết quả quét flag trên một lệnh gh pr.
type scan struct {
	sub       string // subcommand sau "pr": create/edit/...
	body      string
	hasBody   bool
	bodyFile  string
	hasFile   bool
	repo      string
	fill      bool
	web       bool
	malformed string // flag nhận giá trị mà không có giá trị kèm theo
}

// valueFlags là flag của gh pr nhận giá trị tách riêng hoặc dạng --flag=value;
// gồm cả flag không thuộc diện gate (title, label...) để giá trị của chúng
// không bị nhầm thành flag khác.
var valueFlags = map[string]bool{
	"--body": true, "-b": true, "--body-file": true, "-F": true,
	"--repo": true, "-R": true, "--title": true, "-t": true,
	"--base": true, "-B": true, "--head": true, "-H": true,
	"--project": true, "--milestone": true, "--label": true, "-l": true,
	"--assignee": true, "-a": true, "--reviewer": true, "--template": true,
}

var fillFlags = map[string]bool{
	"--fill": true, "--fill-first": true, "--fill-verbose": true,
}

var webFlags = map[string]bool{"--web": true, "-w": true}

var prMutationPattern = regexp.MustCompile(`\bpr\b[^;&|]*\b(create|edit)\b`)

// Plan duyệt các lệnh đơn đã parse và trả về hành động cho những lệnh thuộc
// diện gate. thisRepo là slug của repo hiện tại (rỗng khi không resolve được
// ⇒ conservatively vẫn gate), ambientRepo là slug từ biến môi trường GH_REPO
// của tiến trình hook.
func Plan(commands []ir.SimpleCommand, thisRepo, ambientRepo string) []Action {
	var actions []Action
	for _, command := range commands {
		if action, gated := planCommand(command, thisRepo, ambientRepo); gated {
			actions = append(actions, action)
		}
	}
	return actions
}

func planCommand(command ir.SimpleCommand, thisRepo, ambientRepo string) (Action, bool) {
	_, argv := ir.SplitEnvAssignments(command.Argv)
	envTarget := ""
	for _, assignment := range append(append([]ir.EnvAssignment{}, command.EnvAssignments...), envAssignmentsFromArgv(command.Argv)...) {
		if assignment.Name == "GH_REPO" {
			envTarget = assignment.Value
		}
	}

	start := ir.UnwrapCommandPrefix(argv)
	if start >= len(argv) {
		return Action{}, false
	}
	base0 := ir.TokenBasename(argv[start])
	if base0 != "gh" {
		if reason := blockHiddenGh(argv, base0); reason != "" {
			return Action{Block: reason}, true
		}
		return Action{}, false
	}

	scanned, isPr := scanGhPr(argv[start:])
	if !isPr {
		return Action{}, false
	}
	target := scanned.repo
	if target == "" {
		target = envTarget
	}
	if target == "" {
		target = ambientRepo
	}
	if thisRepo != "" && target != "" && NormalizeSlug(target) != thisRepo {
		// Ghi đè repo tường minh về workspace khác: nằm ngoài gate này.
		return Action{}, false
	}
	return decide(scanned)
}

// envAssignmentsFromArgv tách các gán KEY=VALUE đứng đầu argv (parser có thể
// trả chúng qua Argv thay vì EnvAssignments).
func envAssignmentsFromArgv(argv []string) []ir.EnvAssignment {
	assignments, _ := ir.SplitEnvAssignments(argv)
	return assignments
}

// blockHiddenGh chặn dạng gián tiếp mà UnwrapCommandPrefix không bóc được
// (xargs, bash -c) khi text che giấu một lệnh gh pr create/edit — cùng họ
// phòng thủ với policy của git.
func blockHiddenGh(argv []string, base0 string) string {
	text := strings.Join(argv, " ")
	if !prMutationPattern.MatchString(text) {
		return ""
	}
	ghVisible := slices.ContainsFunc(argv, func(token string) bool {
		return ir.TokenBasename(token) == "gh"
	})
	if ghVisible || isDynamicExecShell(base0) {
		return "gh pr create/edit is hidden behind " + base0 + "; run gh directly so the pull request body gate can inspect it"
	}
	return ""
}

func isDynamicExecShell(argv0 string) bool {
	switch argv0 {
	case "eval", "bash", "sh", "zsh", "pwsh", "powershell", "xargs":
		return true
	}
	return false
}

// scanGhPr quét token sau "gh": token thường đầu tiên phải là "pr", token
// thường kế tiếp là subcommand; flag được thu nhận ở bất kỳ vị trí nào (cobra
// cho đặt persistent flag xen kẽ). Trả về false khi không phải lệnh gh pr.
func scanGhPr(argv []string) (scan, bool) {
	var s scan
	sawPr := false
	for i := 1; i < len(argv); i++ {
		name, value, hasValue := splitEquals(argv[i])
		if !strings.HasPrefix(name, "-") {
			if !sawPr {
				if name != "pr" {
					return scan{}, false
				}
				sawPr = true
				continue
			}
			if s.sub == "" {
				s.sub = name
			}
			continue
		}
		if name == "--" {
			break
		}
		if valueFlags[name] && !hasValue {
			i++
			if i >= len(argv) {
				s.malformed = name
				break
			}
			value = argv[i]
		}
		switch name {
		case "--body", "-b":
			s.body, s.hasBody = value, true
		case "--body-file", "-F":
			s.bodyFile, s.hasFile = value, true
		case "--repo", "-R":
			s.repo = value
		default:
			if fillFlags[name] {
				s.fill = true
			}
			if webFlags[name] {
				s.web = true
			}
		}
	}
	return s, sawPr
}

// splitEquals tách dạng --flag=value và -f=value; token thường giữ nguyên.
func splitEquals(token string) (name, value string, hasValue bool) {
	if strings.HasPrefix(token, "-") {
		if i := strings.Index(token, "="); i > 1 {
			return token[:i], token[i+1:], true
		}
	}
	return token, "", false
}

// decide áp mandate cho từng subcommand: create luôn cần body (trừ --web do
// người hoàn tất trên trình duyệt), edit chỉ gate khi lệnh mang body. Không
// xác định được hình dạng hợp lệ ⇒ chặn kèm chỉ dẫn nghi thức --body-file.
func decide(s scan) (Action, bool) {
	if s.malformed != "" {
		return Action{Block: s.malformed + " requires a value; the gate must see the pull request body it would use"}, true
	}
	switch s.sub {
	case "create":
		if s.web {
			// Người hoàn tất form trên trình duyệt: lệnh không tạo body nào.
			return Action{}, false
		}
		if s.fill {
			return Action{Block: decideMessage("--fill derives the pull request body from commit messages, which are English-only by policy")}, true
		}
		if !s.hasBody && !s.hasFile {
			return Action{Block: decideMessage("gh pr create without a body source hangs on interactive prompts; the repository policy requires a Vietnamese pull request body")}, true
		}
	case "edit":
		if !s.hasBody && !s.hasFile {
			// Sửa title/label/metadata không đụng tới body.
			return Action{}, false
		}
	default:
		return Action{}, false
	}
	if s.hasBody && s.hasFile {
		return Action{Block: decideMessage("gh accepts only one of --body and --body-file; use --body-file with a Vietnamese body file")}, true
	}
	if s.hasFile {
		if s.bodyFile == "-" {
			return Action{Block: decideMessage("--body-file - reads stdin, which the gate cannot inspect in a flat command")}, true
		}
		return Action{Check: &Request{File: s.bodyFile}}, true
	}
	return Action{Check: &Request{Stdin: s.body}}, true
}

// decideMessage ghép lý do với owner của gate và nghi thức khắc phục.
func decideMessage(reason string) string {
	return reason + " (owner: language-policy --pr-body-file, enforced in CI by .github/workflows/_ci-validation.yaml); " +
		"write the body in Vietnamese to a file and pass it: gh pr create --title \"<title>\" --body-file /tmp/pr-body.md"
}

// NormalizeSlug chuẩn hoá "owner/name" về chữ thường, bỏ đuôi .git; trả về
// rỗng khi không có đúng một dấu "/" phân tách.
func NormalizeSlug(slug string) string {
	s := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(slug)), ".git")
	if strings.Count(s, "/") != 1 {
		return ""
	}
	owner, name, _ := strings.Cut(s, "/")
	if owner == "" || name == "" {
		return ""
	}
	return owner + "/" + name
}
