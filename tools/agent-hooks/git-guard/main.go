// git-guard là hook PreToolUse của agent (Claude Code, OpenCode) chặn lệnh
// git mutation không tuân thủ chính sách và gate body pull request khi agent
// chạy gh pr create/edit.
//
// Đọc payload JSON từ stdin, lấy `tool_input.command`, parse bằng
// mvdan.cc/sh và đánh giá policy. Exit code: 0 = cho phép; 2 = chặn (stderr
// mang lý do). Payload JSON hỏng hoặc rỗng coi như không có gì để kiểm tra
// và bị chặn fail-closed.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"slices"
	"strings"
	"time"

	"ecoma.io/tools/agent-hooks/git-guard/internal/guard"
	"ecoma.io/tools/agent-hooks/git-guard/internal/prgate"
	"ecoma.io/tools/agent-hooks/git-guard/internal/validator"
)

func main() {
	payload := readPayload(os.Stdin)
	projectDir := resolveProjectDir()
	options := guard.Options{
		ThisRepo:     currentRepoSlug(projectDir),
		AmbientRepo:  prgate.NormalizeTarget(os.Getenv("GH_REPO")),
		ValidateBody: func(request prgate.Request) error { return validator.Run(projectDir, request) },
	}
	decision := guard.Evaluate(payload, func(message string) {
		fmt.Fprintln(os.Stderr, message)
	}, options)

	if decision.Action == guard.Block {
		fmt.Fprintln(os.Stderr, decision.Reason)
		os.Exit(2)
	}
}

// readPayload đọc payload JSON từ stdin; JSON hỏng hoặc rỗng coi như payload
// trống (guard sẽ chặn fail-closed).
func readPayload(reader io.Reader) guard.Payload {
	text, err := io.ReadAll(reader)
	if err != nil {
		return guard.Payload{}
	}

	var payload guard.Payload
	if err := json.Unmarshal(text, &payload); err != nil {
		return guard.Payload{}
	}
	return payload
}

// resolveProjectDir lấy thư mục workspace từ môi trường hook, về cwd khi
// biến không được đặt.
func resolveProjectDir() string {
	if dir := os.Getenv("CLAUDE_PROJECT_DIR"); dir != "" {
		return dir
	}
	dir, _ := os.Getwd()
	return dir
}

// hostileGitEnv là các biến môi trường git đổi ngữ cảnh repo hoặc ép config
// từ quá trình gọi; chúng có thể trôi vào process env từ session của agent
// và làm resolve sai remote. Các biến GIT_CONFIG_KEY_<n>/VALUE_<n> dạng số
// học bị scrub qua prefix riêng ở call site.
var hostileGitEnv = []string{
	"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR",
	"GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES",
	"GIT_CONFIG_COUNT", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_GLOBAL",
	"GIT_CONFIG_NOSYSTEM",
}

// currentRepoSlug đọc remote origin của repo hiện tại, chuẩn hoá thành slug
// "owner/name"; trả về rỗng khi không resolve được (guard sẽ conservatively
// gate).
func currentRepoSlug(projectDir string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	// #nosec G204 -- Why: argv là git plumbing cố định tại call site, chỉ
	// projectDir là biến. Safety: exec trực tiếp, dir không ghép vào command
	// string, env GIT_* của agent đã được scrub trước khi gọi. Scope: một
	// call site duy nhất.
	cmd := exec.CommandContext(ctx, "git", "-C", projectDir, "remote", "get-url", "origin")
	cmd.Env = slices.DeleteFunc(os.Environ(), func(entry string) bool {
		name, _, _ := strings.Cut(entry, "=")
		return slices.Contains(hostileGitEnv, name) ||
			strings.HasPrefix(name, "GIT_CONFIG_KEY_") ||
			strings.HasPrefix(name, "GIT_CONFIG_VALUE_")
	})
	output, err := cmd.Output()
	if err != nil {
		return ""
	}
	return slugFromRemoteURL(strings.TrimSpace(string(output)))
}

// slugFromRemoteURL bóc scheme, user@, host khỏi một remote URL (HTTPS, SSH
// hay dạng scp-like git@host:owner/name) và trả về slug đã chuẩn hoá; rỗng
// khi phần còn lại không có hình owner/name.
func slugFromRemoteURL(url string) string {
	u := strings.TrimSuffix(url, ".git")
	if i := strings.Index(u, "://"); i != -1 {
		u = u[i+3:]
	}
	if i := strings.LastIndex(u, "@"); i != -1 {
		u = u[i+1:]
	}
	// scp-like có ":" phân tách host; URL-path thì không, host nằm trước
	// "/" đầu tiên. Hai dạng loại trừ nhau.
	if i := strings.Index(u, ":"); i != -1 {
		u = u[i+1:]
	} else if i := strings.Index(u, "/"); i != -1 {
		u = u[i+1:]
	}
	return prgate.NormalizeSlug(u)
}
