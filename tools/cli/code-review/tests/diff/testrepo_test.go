package diff_test

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/diff"
)

func TestMain(m *testing.M) {
	testutils.ScrubGitEnv()
	os.Exit(m.Run())
}

// repoFixture dựng git repo tạm trong TempDir cho từng test.
type repoFixture struct {
	t   *testing.T
	dir string
}

func newRepo(t *testing.T) *repoFixture {
	t.Helper()
	g := &repoFixture{t: t, dir: t.TempDir()}
	g.git("init", "-q", "-b", "main", ".")
	g.git("config", "user.email", "test@example.com")
	g.git("config", "user.name", "Test")
	g.git("config", "commit.gpgsign", "false")
	return g
}

// git chạy lệnh git trong repo; fail test nếu lỗi.
func (g *repoFixture) git(args ...string) string {
	g.t.Helper()
	// #nosec G204 -- fixture git repo: args là chuỗi tĩnh trong test.
	cmd := exec.CommandContext(context.Background(), "git", args...)
	cmd.Dir = g.dir
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		g.t.Fatalf("git %v: %v: %s", args, err, errb.String())
	}
	return out.String()
}

func (g *repoFixture) write(rel, content string) {
	g.t.Helper()
	full := filepath.Join(g.dir, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		g.t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
		g.t.Fatal(err)
	}
}

func (g *repoFixture) commit(msg string) string {
	g.t.Helper()
	g.git("add", "-A")
	g.git("commit", "-q", "-m", msg)
	return strings.TrimSpace(g.git("rev-parse", "HEAD"))
}

// engine dựng engine với cwd trỏ vào repo (NewEngine tra root từ cwd).
func (g *repoFixture) engine(cfg config.Config) diff.Engine {
	g.t.Helper()
	g.t.Chdir(g.dir)
	eng, err := diff.NewEngine(cfg)
	if err != nil {
		g.t.Fatalf("NewEngine: %v", err)
	}
	return eng
}

func wsConfig() config.Config {
	return config.Config{Mode: "workspace", DiffContext: 3}
}

// findFile tìm FileDiff theo path, fail test nếu thiếu.
func findFile(t *testing.T, files []diff.FileDiff, path string) diff.FileDiff {
	t.Helper()
	for _, f := range files {
		if f.Path == path {
			return f
		}
	}
	var got []string
	for _, f := range files {
		got = append(got, f.Path)
	}
	t.Fatalf("file %q not found; got %v", path, got)
	return diff.FileDiff{}
}
