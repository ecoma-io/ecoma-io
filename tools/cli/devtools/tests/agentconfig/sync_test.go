package agentconfig_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/agentconfig"
)

// skillSource ghi một skill directory hợp lệ vào `.agents/skills` và trả nội
// dung SKILL.md.
func skillSource(name, description string) string {
	return "---\nname: " + name + "\ndescription: " + description + "\n---\nBody of " + name + ".\n"
}

// agentSource ghi một định nghĩa agent đầy đủ trường.
const agentSource = "---\nname: reviewer\ndescription: Reviews diffs.\ntools: Read, Grep\nmode: subagent\n---\nPrompt body.\n"

// setup tạo repo git thật với một skill và một agent, commit, rồi chạy Sync
// lần đầu. Trả repo dir.
func setup(t *testing.T) *testutils.GitRepo {
	t.Helper()
	testutils.ScrubGitEnv()
	g := testutils.NewGitRepo(t)
	g.Write(".agents/skills/deploy-docs/SKILL.md", skillSource("deploy-docs", "Deploy the docs site."))
	g.Write(".agents/agents/reviewer.md", agentSource)
	g.Commit("seed .agents")
	if err := agentconfig.Sync(g.Dir); err != nil {
		t.Fatalf("Sync: %v", err)
	}
	return g
}

func read(t *testing.T, path string) string {
	t.Helper()
	contents, err := os.ReadFile(path) // #nosec G304 -- Why: đường path fixture trong t.TempDir. Safety: đọc-only. Scope: helper test.
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return string(contents)
}

func exists(t *testing.T, path string) bool {
	t.Helper()
	_, err := os.Lstat(path)
	if err == nil {
		return true
	}
	if os.IsNotExist(err) {
		return false
	}
	t.Fatalf("lstat %s: %v", path, err)
	return false
}

func TestSyncMirrorsSkillsAndAgentsToBothTargets(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	for _, target := range []string{".claude", ".opencode"} {
		skill := read(t, filepath.Join(root, target, "skills", "deploy-docs", "SKILL.md"))
		if skill != skillSource("deploy-docs", "Deploy the docs site.") {
			t.Fatalf("%s skill = %q", target, skill)
		}
	}
	claude := read(t, filepath.Join(root, ".claude", "agents", "reviewer.md"))
	if !strings.HasPrefix(claude, "---\nname: \"reviewer\"\ndescription: \"Reviews diffs.\"\ntools: \"Read, Grep\"\n---\n") {
		t.Fatalf("claude agent:\n%s", claude)
	}
	if strings.Contains(claude, "mode:") {
		t.Fatalf("claude agent must drop mode:\n%s", claude)
	}
	opencode := read(t, filepath.Join(root, ".opencode", "agents", "reviewer.md"))
	if !strings.Contains(opencode, "action: \"*\"") || !strings.Contains(opencode, "effect: deny") {
		t.Fatalf("opencode agent must deny all then allow:\n%s", opencode)
	}
	if !strings.Contains(opencode, "action: \"read\"") || !strings.Contains(opencode, "action: \"grep\"") {
		t.Fatalf("opencode agent must allow read+grep from tools:\n%s", opencode)
	}
	if !strings.Contains(opencode, "mode: subagent") {
		t.Fatalf("opencode agent must default mode subagent:\n%s", opencode)
	}
}

func TestSyncIsIdempotent(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	skill := filepath.Join(root, ".claude", "skills", "deploy-docs", "SKILL.md")
	before, err := os.Stat(skill)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	if err := agentconfig.Sync(root); err != nil {
		t.Fatalf("second Sync: %v", err)
	}
	after, err := os.Stat(skill)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	if !after.ModTime().Equal(before.ModTime()) {
		t.Fatalf("idempotent Sync must not rewrite unchanged files")
	}
}

func TestSyncRemovesStaleTargetEntries(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	g := repo
	if err := os.RemoveAll(filepath.Join(root, ".agents", "skills", "deploy-docs")); err != nil {
		t.Fatalf("RemoveAll: %v", err)
	}
	if err := os.Remove(filepath.Join(root, ".agents", "agents", "reviewer.md")); err != nil {
		t.Fatalf("Remove: %v", err)
	}
	g.Git("add", "-A")
	g.Git("commit", "-m", "remove sources")
	if err := agentconfig.Sync(root); err != nil {
		t.Fatalf("Sync: %v", err)
	}
	for _, target := range []string{".claude", ".opencode"} {
		if exists(t, filepath.Join(root, target, "skills", "deploy-docs")) {
			t.Fatalf("%s stale skill must be removed", target)
		}
		if exists(t, filepath.Join(root, target, "agents", "reviewer.md")) {
			t.Fatalf("%s stale agent must be removed", target)
		}
	}
}

func TestSyncRemovesCopiesOfGitignoredSources(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	g := repo
	g.Write(".agents/skills/deploy-docs/scratch.md", "scratch\n")
	g.Write(".gitignore", ".agents/skills/deploy-docs/scratch.md\n")
	g.Git("add", "-A")
	g.Git("commit", "-m", "ignore scratch")
	if err := agentconfig.Sync(root); err != nil {
		t.Fatalf("Sync: %v", err)
	}
	if exists(t, filepath.Join(root, ".claude", "skills", "deploy-docs", "scratch.md")) {
		t.Fatalf("copy of gitignored source must be removed")
	}
}

func TestSyncKeepsTargetsWhenValidationFails(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	g := repo
	g.Write(".agents/skills/broken/SKILL.md", "---\nname: other-name\ndescription: d\n---\n")
	g.Git("add", "-A")
	g.Git("commit", "-m", "add broken skill")
	err := agentconfig.Sync(root)
	if err == nil || !strings.Contains(err.Error(), "must match the directory name") {
		t.Fatalf("Sync err = %v, want name mismatch", err)
	}
	if !exists(t, filepath.Join(root, ".claude", "skills", "deploy-docs")) {
		t.Fatalf("existing target must stay untouched on validation failure")
	}
	if exists(t, filepath.Join(root, ".claude", "skills", "broken")) {
		t.Fatalf("broken skill must not be mirrored")
	}
}

func TestSyncSkipsSymlinkSourcesAndRejectsSymlinkTargets(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	g := repo
	if err := os.Symlink("/etc", filepath.Join(root, ".agents", "skills", "evil")); err != nil {
		t.Fatalf("symlink: %v", err)
	}
	g.Git("add", "-A")
	g.Git("commit", "-m", "add symlink skill")
	if err := agentconfig.Sync(root); err != nil {
		t.Fatalf("Sync with symlink source: %v", err)
	}
	if exists(t, filepath.Join(root, ".claude", "skills", "evil")) {
		t.Fatalf("symlink source must be skipped")
	}

	if err := os.RemoveAll(filepath.Join(root, ".claude")); err != nil {
		t.Fatalf("RemoveAll: %v", err)
	}
	if err := os.Symlink(filepath.Join(root, "elsewhere"), filepath.Join(root, ".claude")); err != nil {
		t.Fatalf("symlink: %v", err)
	}
	err := agentconfig.Sync(root)
	if err == nil || !strings.Contains(err.Error(), "symbolic link") {
		t.Fatalf("Sync err = %v, want symlink target refusal", err)
	}
}

func TestSyncMissingSourceKeepsTargets(t *testing.T) {
	repo := setup(t)
	root := repo.Dir
	g := repo
	if err := os.RemoveAll(filepath.Join(root, ".agents")); err != nil {
		t.Fatalf("RemoveAll: %v", err)
	}
	g.Git("add", "-A")
	g.Git("commit", "-m", "remove .agents")
	if err := agentconfig.Sync(root); err != nil {
		t.Fatalf("Sync: %v", err)
	}
	if !exists(t, filepath.Join(root, ".claude", "skills", "deploy-docs")) {
		t.Fatalf("targets must stay when .agents is missing entirely")
	}
}
