// Package ir định nghĩa cấu trúc trung gian giữa parser shell và policy
// engine, cùng các helper thao tác trên argv.
//
// Mỗi lệnh đơn sau khi parse được biểu diễn tối thiểu để policy đánh giá mà
// không phụ thuộc shell gốc. Parser trả về một trong ba trạng thái: ok (đã
// parse đầy đủ), opaque (có construct không phân tích được, ví dụ command
// substitution, heredoc), hoặc error (syntax hỏng).
package ir

import (
	"regexp"
	"strings"
)

// EnvAssignment là một cặp gán biến môi trường đứng trước lệnh
// (`FOO=bar git commit`).
type EnvAssignment struct {
	Name string
	// Value là giá trị thô; có thể chứa expansion chưa resolve.
	Value string
}

// SimpleCommand là một lệnh đơn sau khi parse.
type SimpleCommand struct {
	// Argv sau khi bóc quoting; Argv[0] là tên/đường dẫn lệnh.
	Argv []string
	// EnvAssignments là các gán biến env nằm trong cùng lệnh (chỉ đứng
	// trước Argv[0]).
	EnvAssignments []EnvAssignment
}

// OutcomeType phân loại kết quả parse.
type OutcomeType string

// Kết quả parse của toàn bộ input. OutcomeError là syntax hỏng (block trực
// tiếp); OutcomeCrash là lỗi hạ tầng parse (chạy fallback pre-filter).
const (
	OutcomeOK     OutcomeType = "ok"
	OutcomeOpaque OutcomeType = "opaque"
	OutcomeError  OutcomeType = "error"
	OutcomeCrash  OutcomeType = "crash"
)

// ParseOutcome là kết quả parse của toàn bộ input.
type ParseOutcome struct {
	Status   OutcomeType
	Commands []SimpleCommand
	Reason   string
}

// Verdict là kết quả đánh giá policy cho payload.
type Verdict struct {
	Verdict string // "allow" hoặc "block"
	Reason  string
}

// ProtectedConfigKeys là các key config git bị cấm ghi.
var ProtectedConfigKeys = map[string]bool{
	"core.hooksPath":  true,
	"commit.gpgsign":  true,
	"tag.gpgsign":     true,
	"gpg.format":      true,
	"user.signingkey": true,
}

// protectedConfigKeyPrefixes là prefix config bị bảo vệ: `alias.*` định nghĩa
// lại subcommand git (kể cả trỏ tới commit-tree/update-ref) nên ghi vào đó là
// cài cửa bypass.
var protectedConfigKeyPrefixes = []string{"alias."}

// IsProtectedConfigKey cho biết key config có thuộc diện bảo vệ (exact hoặc
// prefix), chấp nhận cả dạng `key=value` gộp trong một token.
func IsProtectedConfigKey(key string) bool {
	bareKey, _, _ := strings.Cut(key, "=")
	if ProtectedConfigKeys[bareKey] {
		return true
	}
	for _, prefix := range protectedConfigKeyPrefixes {
		if strings.HasPrefix(bareKey, prefix) {
			return true
		}
	}
	return false
}

// commandPrefixes là các lệnh prefix mà argv thật bắt đầu ngay sau nó (riêng
// timeout còn nuốt duration).
var commandPrefixes = map[string]bool{
	"env": true, "command": true, "exec": true, "nice": true, "sudo": true,
	"setsid": true, "stdbuf": true, "flock": true, "nohup": true, "time": true,
}

// TokenBasename so sánh token theo basename (`/usr/bin/env` là `env`): lệnh
// gọi qua đường dẫn tuyệt đối vẫn là cùng binary, không được lách policy bằng
// path. Trên Windows mọi shell resolve `git.exe`, `GIT.EXE` như tên trần,
// nên suffix `.exe` được bóc case-insensitive trước khi so sánh.
func TokenBasename(token string) string {
	if _, after, ok := strings.CutLast(token, "/"); ok {
		token = after
	}
	if len(token) > len(".exe") && strings.EqualFold(token[len(token)-len(".exe"):], ".exe") {
		token = token[:len(token)-len(".exe")]
	}
	return token
}

// IsGitBinary cho biết token có phải binary git hay không: basename sau khi
// bóc path và suffix `.exe`, so sánh không phân biệt hoa-thường (filesystem
// Windows resolve `GIT.EXE` = `git.exe`).
func IsGitBinary(token string) bool {
	return strings.EqualFold(TokenBasename(token), "git")
}

// ContainsControlChars cho biết input có ký tự điều khiển mà shell diễn giải
// khác với text parser không: CR dính token, NUL... đều fail-closed, trừ `\t`
// và `\n` — hợp lệ trong argv từ quoted message, bash giữ nguyên như parser.
func ContainsControlChars(input string) bool {
	for i := 0; i < len(input); i++ {
		c := input[i]
		if c == 0x7f || (c <= 0x1f && c != 0x09 && c != 0x0a) {
			return true
		}
	}
	return false
}

// NormalizeArgv0 bóc prefix wrapper và đường dẫn, trả tên binary cuối cùng.
//
// Backslash-escape trong word (`co\mm\it`) đã được parser bóc trước khi tới
// đây, nên so sánh token là an toàn.
func NormalizeArgv0(argv []string) (string, bool) {
	first, ok := unwrapCommandPrefix(argv)
	if !ok {
		return "", false
	}
	return TokenBasename(first), true
}

// UnwrapCommandPrefix trả về chỉ số bắt đầu của lệnh thật sau các prefix đã
// biết: `env` có quyền thay đổi môi trường (`env VAR=x cmd`, `env -u VAR cmd`)
// nên mọi wrapper quanh git mutation đều phải bị policy nhìn thấy toàn bộ
// argv.
func UnwrapCommandPrefix(argv []string) int {
	i := 0
	for i < len(argv) {
		base := TokenBasename(argv[i])
		if commandPrefixes[base] {
			i++
			continue
		}
		if base == "timeout" {
			// `timeout <duration> cmd`: bỏ cả duration.
			i += 2
			continue
		}
		break
	}
	return i
}

func unwrapCommandPrefix(argv []string) (string, bool) {
	i := UnwrapCommandPrefix(argv)
	if i >= len(argv) {
		return "", false
	}
	return argv[i], true
}

// GlobalFlagsWithValue là global option của git nhận giá trị tách riêng
// (`-C path`, `--git-dir .git`): khi quét subcommand phải nhảy qua cả giá trị
// để không nhầm nó thành subcommand.
var GlobalFlagsWithValue = map[string]bool{
	"-C": true, "--git-dir": true, "--work-tree": true, "--namespace": true,
	"--exec-path": true, "--super-prefix": true,
}

var envAssignmentPattern = regexp.MustCompile(`^([A-Za-z_][A-Za-z0-9_]*)=(.*)$`)

// SplitEnvAssignments tách các token KEY=VALUE đứng đầu argv.
func SplitEnvAssignments(argv []string) ([]EnvAssignment, []string) {
	var envAssignments []EnvAssignment
	index := 0
	for index < len(argv) {
		match := envAssignmentPattern.FindStringSubmatch(argv[index])
		if match == nil {
			break
		}
		envAssignments = append(envAssignments, EnvAssignment{Name: match[1], Value: match[2]})
		index++
	}
	return envAssignments, argv[index:]
}

// FindGitSubcommand trả về chỉ số subcommand git trong argv: vị trí `git`
// (normalized argv0) cộng số global option có tham số ngay sau nó. Chỉ mục
// đích duyệt, không tự whitelist global option; policy vẫn tự scan toàn bộ
// argv.
func FindGitSubcommand(argv []string) (int, string, bool) {
	normalized, ok := NormalizeArgv0(argv)
	if !ok || !IsGitBinary(normalized) {
		return 0, "", false
	}
	start := UnwrapCommandPrefix(argv)
	if !IsGitBinary(argv[start]) {
		return 0, "", false
	}
	i := start + 1
	for i < len(argv) {
		token := argv[i]
		if token == "--" {
			// Sau `--` không còn subcommand.
			return 0, "", false
		}
		if strings.HasPrefix(token, "-") {
			if GlobalFlagsWithValue[token] {
				i += 2
				continue
			}
			i++
			continue
		}
		return i, token, true
	}
	return 0, "", false
}
