// Package ghcli gói phần gọi gh CLI dùng chung cho các subcommand cần dữ
// liệu GitHub: exec không qua shell, dò dấu hiệu chưa xác thực và slug repo.
package ghcli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os/exec"
	"strings"
)

// Result là kết quả thô của một lần gọi gh CLI.
type Result struct {
	OK     bool
	Stdout string
	Stderr string
}

// Error là lỗi từ tầng gh; AuthFailure true khi stderr khớp dấu hiệu chưa
// login để verdict ERROR trỏ sang flow device-login thay vì debug mù.
type Error struct {
	Message     string
	AuthFailure bool
}

func (e *Error) Error() string {
	return e.Message
}

// AuthFailureSignatures là các chuỗi stderr đặc trưng của phiên gh chưa login.
var AuthFailureSignatures = []string{
	"To get started with GitHub CLI",
	"gh auth login",
	"authentication required",
}

// Run chạy gh với argv cho sẵn; thất bại vẫn trả Result kèm stderr thay vì
// error để caller tự phân loại (auth, API, JSON).
func Run(args []string) Result {
	// #nosec G204 -- Why: tên binary "gh" là hằng số, argv do subcommand tự
	// dựng từ flag đã validate, không có input ngoài ghép vào câu lệnh.
	// Safety: exec không qua shell nên không có vector injection; argv chỉ
	// chứa query/slug/number đã kiểm tra format ở tầng command.
	// Scope: đã là mức nhỏ nhất — mỗi lần gọi gh một dòng.
	cmd := exec.CommandContext(context.Background(), "gh", args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		message := stderr.String()
		var exitErr *exec.ExitError
		if !errors.As(err, &exitErr) && message == "" {
			message = err.Error()
		}
		return Result{OK: false, Stdout: stdout.String(), Stderr: message}
	}
	return Result{OK: true, Stdout: stdout.String()}
}

// AuthOrError phân loại stderr của một lần gọi gh thất bại thành Error, set
// AuthFailure khi khớp chữ ký chưa login; stderr rỗng thì dùng fallback.
func AuthOrError(stderr, fallback string) *Error {
	authFailure := false
	for _, signature := range AuthFailureSignatures {
		if strings.Contains(stderr, signature) {
			authFailure = true
			break
		}
	}
	message := strings.TrimSpace(stderr)
	if message == "" {
		message = fallback
	}
	return &Error{Message: message, AuthFailure: authFailure}
}

// RepoSlug hỏi gh repo hiện tại (owner/name); lỗi trả *Error đã phân loại.
func RepoSlug() (string, error) {
	result := Run([]string{"repo", "view", "--json", "nameWithOwner"})
	if !result.OK {
		return "", AuthOrError(result.Stderr, "gh repo view failed")
	}
	var parsed struct {
		NameWithOwner string `json:"nameWithOwner"`
	}
	if err := json.Unmarshal([]byte(result.Stdout), &parsed); err != nil || parsed.NameWithOwner == "" {
		return "", &Error{Message: "gh repo view returned no nameWithOwner"}
	}
	return parsed.NameWithOwner, nil
}

// ResolveRepo ưu tiên slug truyền vào; rỗng thì hỏi repo hiện tại qua RepoSlug.
func ResolveRepo(repo string) (string, error) {
	if repo != "" {
		return repo, nil
	}
	return RepoSlug()
}
