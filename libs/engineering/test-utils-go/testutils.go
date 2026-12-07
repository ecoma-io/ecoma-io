// Package testutils chuẩn hoá fixture dùng chung cho unit test Go: scrub env
// GIT_* và dựng git repo tạm với identity/signing tắt, thay các bản chép
// fixture nội bộ từng module.
package testutils

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// ScrubGitEnv xoá mọi biến GIT_* khỏi env của tiến trình hiện hành: git hook
// export GIT_* vào env kế thừa (hook git → nx → go test), khiến lệnh git
// chạy trong fixture repo tạm bị trỏ về repo workspace thật thay vì fixture.
func ScrubGitEnv() {
	for _, kv := range os.Environ() {
		if key, _, ok := strings.Cut(kv, "="); ok && strings.HasPrefix(key, "GIT_") {
			_ = os.Unsetenv(key)
		}
	}
}

// GitRepo là git repo thật trong temp dir, tự dọn qua t.TempDir.
type GitRepo struct {
	t   *testing.T
	Dir string
}

// NewGitRepo init repo với branch main, identity local và signing tắt; env
// GIT_* của tiến trình bị scrub trước — giá trị stale từ hook cha sẽ trỏ git
// về repo workspace thay vì fixture. objectFormat nếu truyền thì nhận đúng
// một giá trị "sha1" hoặc "sha256".
func NewGitRepo(t *testing.T, objectFormat ...string) *GitRepo {
	t.Helper()
	ScrubGitEnv()
	if len(objectFormat) > 1 {
		t.Fatalf("NewGitRepo: at most one objectFormat value, got %d", len(objectFormat))
	}
	if len(objectFormat) == 1 && objectFormat[0] != "sha1" && objectFormat[0] != "sha256" {
		t.Fatalf("NewGitRepo: objectFormat must be \"sha1\" or \"sha256\", got %q", objectFormat[0])
	}
	g := &GitRepo{t: t, Dir: t.TempDir()}
	args := []string{"init", "-q", "-b", "main"}
	if len(objectFormat) == 1 {
		args = append(args, "--object-format", objectFormat[0])
	}
	g.Git(append(args, ".")...)
	g.Git("config", "user.email", "test@example.com")
	g.Git("config", "user.name", "Test")
	g.Git("config", "commit.gpgsign", "false")
	return g
}

// Git chạy lệnh git trong repo; fail test nếu lỗi, trả stdout utf8.
func (g *GitRepo) Git(args ...string) string {
	g.t.Helper()
	// #nosec G204 -- fixture chạy git với argv do test cung cấp, trong repo tạm
	cmd := exec.CommandContext(context.Background(), "git", args...)
	cmd.Dir = g.Dir
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		g.t.Fatalf("git %v: %v: %s", args, err, errb.String())
	}
	return out.String()
}

// Write ghi file theo slash-path tương đối trong repo, tạo thư mục lồng.
func (g *GitRepo) Write(rel, content string) {
	g.t.Helper()
	full := filepath.Join(g.Dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		g.t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
		g.t.Fatal(err)
	}
}

// Commit stage toàn bộ và commit, trả HEAD sha.
func (g *GitRepo) Commit(msg string) string {
	g.t.Helper()
	g.Git("add", "-A")
	g.Git("commit", "-q", "-m", msg)
	return strings.TrimSpace(g.Git("rev-parse", "HEAD"))
}
