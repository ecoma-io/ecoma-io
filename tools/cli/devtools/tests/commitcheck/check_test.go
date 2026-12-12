package commitcheck_test

import (
	"context"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/commitcheck"
)

// setupRepo dựng repo với root project tên workspace và hai app project,
// đủ để ownership map diff file ra tên project.
func setupRepo(t *testing.T) *testutils.GitRepo {
	t.Helper()
	repo := testutils.NewGitRepo(t)
	repo.Write("project.json", `{"name": "workspace"}`)
	repo.Write("nx.json", "{}\n")
	repo.Write("apps/webs/console-site/project.json", `{"name": "console-site"}`)
	repo.Write("apps/webs/console-site/src/app.vue", "<template />\n")
	repo.Write("apps/webs/erp-site/project.json", `{"name": "erp-site"}`)
	repo.Write("apps/webs/erp-site/src/app.vue", "<template />\n")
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

func TestCheckPullRequestRejectsAChangeSpanningTwoProjects(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/app.vue", "<template x />\n")
	repo.Write("apps/webs/erp-site/src/app.vue", "<template x />\n")
	repo.Commit("feat(console-site): change two apps")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "feat(console-site): change two apps", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 1 || !strings.Contains(problems[0], "exactly one Nx project") || !strings.Contains(problems[0], "console-site, erp-site") {
		t.Fatalf("problems = %v, want a single-project finding", problems)
	}
}

func TestCheckPullRequestAcceptsKnowledgeAndRootManifestCompanions(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/page.vue", "<template />\n")
	repo.Write("know/consumer/retention/classes.md", "# classes\n")
	repo.Write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")
	repo.Commit("feat(console-site): add page with knowledge")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "feat(console-site): add page with knowledge", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckPullRequestAcceptsDepsForRootOnlyChanges(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")
	repo.Commit("chore(deps): bump the lockfile")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "chore(deps): bump the lockfile", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none", problems)
	}
}

func TestCheckPullRequestRejectsDepsForProjectChanges(t *testing.T) {
	repo := setupRepo(t)
	base := baseBefore(repo)
	repo.Write("apps/webs/console-site/src/app.vue", "<template q />\n")
	repo.Commit("chore(deps): sneak an app change")

	problems, err := commitcheck.CheckPullRequest(context.Background(), repo.Dir, "chore(deps): sneak an app change", base, "HEAD")
	if err != nil {
		t.Fatalf("CheckPullRequest: %v", err)
	}
	if len(problems) != 1 || !strings.Contains(problems[0], "must use scope `console-site`") {
		t.Fatalf("problems = %v, want a wrong-scope finding", problems)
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

func TestCheckStagedRejectsAChangeSpanningTwoProjects(t *testing.T) {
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
	if len(problems) != 1 || !strings.Contains(problems[0], "exactly one Nx project") {
		t.Fatalf("problems = %v, want a single-project finding", problems)
	}
}

func TestCheckStagedAcceptsExemptCompanionsForASingleProject(t *testing.T) {
	repo := setupRepo(t)
	repo.Write("apps/webs/console-site/src/new.vue", "<template />\n")
	repo.Write("know/consumer/retention/note.md", "# note\n")
	repo.Write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")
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

func TestCheckStagedSkipsTheProjectCheckWhileMerging(t *testing.T) {
	repo := setupRepo(t)
	repo.Git("checkout", "-b", "feature")
	repo.Write("apps/webs/console-site/src/feature.vue", "<template />\n")
	repo.Commit("feat(console-site): add feature")
	repo.Git("checkout", "main")
	repo.Write("nx.json", "{\n  \"y\": true\n}\n")
	repo.Commit("chore(workspace): change root config")
	repo.Git("merge", "--no-ff", "--no-commit", "feature")

	messageFile := repo.Dir + "/.git/COMMIT_MSG"
	repo.Write(".git/COMMIT_MSG", "chore(workspace): merge the feature branch\n")

	problems, err := commitcheck.CheckStaged(context.Background(), repo.Dir, messageFile)
	if err != nil {
		t.Fatalf("CheckStaged: %v", err)
	}
	if len(problems) != 0 {
		t.Fatalf("problems = %v, want none while merging", problems)
	}
}
