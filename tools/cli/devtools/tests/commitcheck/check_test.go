package commitcheck_test

import (
	"context"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/commitcheck"
)

// setupRepo dựng repo với root project tên workspace và một app project,
// đủ để ownership map diff file ra tên project.
func setupRepo(t *testing.T) *testutils.GitRepo {
	t.Helper()
	repo := testutils.NewGitRepo(t)
	repo.Write("project.json", `{"name": "workspace"}`)
	repo.Write("nx.json", "{}\n")
	repo.Write("apps/webs/console-site/project.json", `{"name": "console-site"}`)
	repo.Write("apps/webs/console-site/src/app.vue", "<template />\n")
	repo.Git("add", "-A")
	repo.Git("commit", "-q", "-m", "chore: scaffold workspace")
	return repo
}

// baseBefore trả sha hiện hành làm base, rồi caller commit thay đổi lên trên
// — range base..HEAD phải là đúng commit thay đổi.
func baseBefore(repo *testutils.GitRepo) string {
	return strings.TrimSpace(repo.Git("rev-parse", "HEAD"))
}

func TestAffectedProjectsResolvesNamesForChangedFiles(t *testing.T) {
	repo := setupRepo(t)
	repo.Write("apps/webs/console-site/src/extra.vue", "<template />\n")

	affected, err := commitcheck.AffectedProjects(context.Background(), repo.Dir, []string{
		"apps/webs/console-site/src/extra.vue",
		"nx.json",
	})
	if err != nil {
		t.Fatalf("AffectedProjects: %v", err)
	}
	if strings.Join(affected, ",") != "console-site,workspace" {
		t.Fatalf("affected = %v, want [console-site workspace]", affected)
	}
}

func TestCheckPullRequestPassesAlignedTitleAndScopes(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/page.vue", "<template />\n")
	repo.Commit("feat(console-site): add page")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "feat(console-site): add page", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckPullRequestIgnoresProjectRootsRenamedAwayByTheCommit(t *testing.T) {
	repo := setupRepo(t)
	repo.Write("apps/webs/console-site/project.json", `{"name": "store-front"}`)
	repo.Commit("chore(console-site): declare the project name")
	base := baseBefore(repo)
	repo.Git("mv", "apps/webs/console-site", "apps/webs/storefront")
	repo.Commit("refactor(store-front): rename the project directory")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "refactor(store-front): rename the project directory", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckPullRequestRejectsTitleTypeBelowCommits(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/feature.vue", "<template />\n")
	repo.Commit("feat(console-site): add feature")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "fix(console-site): add feature", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 1 || !strings.Contains(problems[0], "must use type feat") {
		t.Fatalf("problems = %v, want a type-mismatch finding", problems)
	}
}

func TestCheckPullRequestRejectsCommitMissingAffectedProjectInScope(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/app.vue", "<template x />\n")
	repo.Write("nx.json", "{\n  \"x\": true\n}\n")
	repo.Commit("feat(console-site): change app and root config")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "feat(console-site): change app and root config", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 2 || !strings.Contains(problems[0], "workspace") || !strings.Contains(problems[1], "workspace") {
		t.Fatalf("problems = %v, want commit and title scope findings for workspace", problems)
	}
}

func TestCheckPullRequestRejectsFalseBreakingTitle(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/app.vue", "<template y />\n")
	repo.Commit("fix(console-site): patch the app")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "fix(console-site)!: patch the app", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 1 || !strings.Contains(problems[0], "claims breaking changes") {
		t.Fatalf("problems = %v, want a false-breaking finding", problems)
	}
}

func TestCheckPullRequestAcceptsBreakingFooterWithMarkedTitle(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/app.vue", "<template z />\n")
	repo.Commit("feat(console-site): redesign the app\n\nBREAKING CHANGE: the layout prop is gone")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "feat(console-site)!: redesign the app", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckPullRequestRejectsNonConventionalCommit(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/app.vue", "<template w />\n")
	repo.Commit("changed the app without convention")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "fix(console-site): change the app", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 1 || !strings.Contains(problems[0], "does not follow Conventional Commits") {
		t.Fatalf("problems = %v, want a commit-format finding", problems)
	}
}

func TestCheckStagedPassesWhenScopeCoversStagedProjects(t *testing.T) {
	repo := setupRepo(t)
	repo.Write("apps/webs/console-site/src/new.vue", "<template />\n")
	repo.Git("add", "-A")

	messageFile := repo.Dir + "/.git/COMMIT_MSG"
	repo.Write(".git/COMMIT_MSG", "feat(console-site): add page\n")

	problems, err := commitcheck.CheckStaged(context.Background(), repo.Dir, messageFile)
	if err != nil {
		t.Fatalf("CheckStaged: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckStagedFailsWhenScopeMissesStagedProject(t *testing.T) {
	repo := setupRepo(t)
	repo.Write("apps/webs/console-site/src/new.vue", "<template />\n")
	repo.Write("nx.json", "{\n  \"x\": true\n}\n")
	repo.Git("add", "-A")

	messageFile := repo.Dir + "/.git/COMMIT_MSG"
	repo.Write(".git/COMMIT_MSG", "feat(console-site): add page and root config\n")

	problems, err := commitcheck.CheckStaged(context.Background(), repo.Dir, messageFile)
	if err != nil {
		t.Fatalf("CheckStaged: %v", err)
	}
	if len(problems) != 1 || !strings.Contains(problems[0], "workspace") {
		t.Fatalf("problems = %v, want a missing-workspace-scope finding", problems)
	}
}
