package signing_test

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/signing"
)

// setup tạo repo git thật trong thư mục tạm, không remote và không ký;
// ScrubGitEnv để fixture không ghim vào repo thật của workspace.
func setup(t *testing.T, objectFormat ...string) *testutils.GitRepo {
	t.Helper()
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t, objectFormat...)
	// Format signing tường minh: machine global có thể để `ssh` mà không có key.
	repo.Git("config", "gpg.format", "openpgp")
	return repo
}

// commitEmpty tạo một commit rỗng và trả HEAD sha.
func commitEmpty(repo *testutils.GitRepo, message string) string {
	repo.Git("commit", "--allow-empty", "-q", "-m", message)
	return strings.TrimSpace(repo.Git("rev-parse", "HEAD"))
}

// markAsPushed đánh dấu mọi commit hiện có là đã lên remote.
func markAsPushed(repo *testutils.GitRepo) {
	repo.Git("update-ref", "refs/remotes/origin/main", "HEAD")
}

func TestDefaultConfigReaderReadsSetAndUnsetKeys(t *testing.T) {
	repo := setup(t)
	repo.Git("config", "commit.gpgsign", "true")
	ctx := context.Background()

	if value, set := signing.DefaultConfigReader(repo.Dir)(ctx, "commit.gpgsign"); !set || value != "true" {
		t.Fatalf("value = %q set = %v, want \"true\"", value, set)
	}
	// Exit 1 của `git config --get` là kết quả hợp lệ (key không được set),
	// không phải lỗi.
	if _, set := signing.DefaultConfigReader(repo.Dir)(ctx, "dx.nosuchkey.anywhere"); set {
		t.Fatal("unset key must read as unset")
	}
}

func TestListUnpushedCommits(t *testing.T) {
	t.Run("lists nothing for a branch already pushed", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: pushed already")
		markAsPushed(repo)

		commits, err := signing.ListUnpushedCommits(context.Background(), repo.Dir)
		if err != nil || len(commits) != 0 {
			t.Fatalf("commits = %v, err = %v", commits, err)
		}
	})

	t.Run("lists only the commits missing from the remote", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: first")
		markAsPushed(repo)
		second := commitEmpty(repo, "chore: second")

		commits, err := signing.ListUnpushedCommits(context.Background(), repo.Dir)
		if err != nil {
			t.Fatalf("ListUnpushedCommits: %v", err)
		}
		if len(commits) != 1 || commits[0] != second {
			t.Fatalf("commits = %v, want [%s]", commits, second)
		}
	})

	t.Run("lists commits of a sha-256 repository", func(t *testing.T) {
		repo := setup(t, "sha256")
		commitEmpty(repo, "chore: pushed already")
		markAsPushed(repo)
		unpushed := commitEmpty(repo, "chore: unpushed")

		commits, err := signing.ListUnpushedCommits(context.Background(), repo.Dir)
		if err != nil {
			t.Fatalf("ListUnpushedCommits: %v", err)
		}
		if len(commits) != 1 || commits[0] != unpushed {
			t.Fatalf("commits = %v, want [%s]", commits, unpushed)
		}
	})

	t.Run("treats a repository with no remote as having everything unpushed", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: local only")

		commits, err := signing.ListUnpushedCommits(context.Background(), repo.Dir)
		if err != nil {
			t.Fatalf("ListUnpushedCommits: %v", err)
		}
		if len(commits) != 1 {
			t.Fatalf("commits = %v, want one", commits)
		}
	})

	t.Run("fails closed outside a git repository", func(t *testing.T) {
		if _, err := signing.ListUnpushedCommits(context.Background(), t.TempDir()); err == nil {
			t.Fatal("gate must fail closed outside a repository")
		}
	})
}

func TestCheckPushedCommitSignaturesOnRealRepo(t *testing.T) {
	t.Run("rejects an unsigned commit and names its id", func(t *testing.T) {
		repo := setup(t)
		unsigned := commitEmpty(repo, "chore: unsigned")

		checked, problems := signing.CheckPushedCommitSignatures(context.Background(), repo.Dir)
		if checked == 0 || len(problems) == 0 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
		joined := strings.Join(problems, "\n")
		if !strings.Contains(joined, unsigned) || !strings.Contains(joined, "--amend --no-edit -S") {
			t.Fatalf("problems = %v", problems)
		}
	})

	t.Run("ignores an unsigned commit that is already on the remote", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: old unsigned")
		markAsPushed(repo)

		checked, problems := signing.CheckPushedCommitSignatures(context.Background(), repo.Dir)
		if checked != 0 || len(problems) != 0 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
	})

	t.Run("reports the single unsigned commit among several", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: unsigned one")
		markAsPushed(repo)
		alsoUnsigned := commitEmpty(repo, "chore: unsigned two")

		checked, problems := signing.CheckPushedCommitSignatures(context.Background(), repo.Dir)
		if checked != 1 || len(problems) == 0 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
		if problems[0] != "1 of 1 unpushed commit(s) are not signed:" {
			t.Fatalf("problems[0] = %q", problems[0])
		}
		if !contains(problems, "- "+alsoUnsigned) {
			t.Fatalf("problems = %v, want the offending id", problems)
		}
	})
}

func contains(haystack []string, needle string) bool {
	return slices.Contains(haystack, needle)
}

func TestReadHeadFromGit(t *testing.T) {
	t.Run("reads HEAD as undefined in an empty repository", func(t *testing.T) {
		repo := setup(t)
		sha, found, err := signing.ReadHeadFromGit(context.Background(), repo.Dir)
		if err != nil || found || sha != "" {
			t.Fatalf("sha = %q found = %v err = %v", sha, found, err)
		}
	})

	t.Run("reads HEAD as the full sha-256 commit id", func(t *testing.T) {
		repo := setup(t, "sha256")
		want := commitEmpty(repo, "chore: sha-256 head")

		sha, found, err := signing.ReadHeadFromGit(context.Background(), repo.Dir)
		if err != nil || !found || sha != want {
			t.Fatalf("sha = %q found = %v err = %v, want %q", sha, found, err, want)
		}
	})

	t.Run("fails closed when git cannot run at all", func(t *testing.T) {
		if _, _, err := signing.ReadHeadFromGit(context.Background(), filepath.Join(t.TempDir(), "does-not-exist")); err == nil || !strings.Contains(err.Error(), "could not read HEAD") {
			t.Fatalf("err = %v", err)
		}
	})

	t.Run("fails closed when HEAD points at an object that is not a commit", func(t *testing.T) {
		repo := setup(t)
		// Không thể trỏ HEAD vào blob bằng git thường (update-ref từ chối), nên
		// ghi thẳng file HEAD ở detached mode.
		blobSource := filepath.Join(repo.Dir, "blob.txt")
		if err := os.WriteFile(blobSource, []byte("blob\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		blob := strings.TrimSpace(repo.Git("hash-object", "-w", blobSource))
		repo.Git("rev-parse", "--verify", "--quiet", blob)
		headFile := filepath.Join(repo.Dir, ".git", "HEAD")
		if err := os.WriteFile(headFile, []byte(blob+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}

		sha, found, err := signing.ReadHeadFromGit(context.Background(), repo.Dir)
		if err != nil || !found || sha != blob {
			t.Fatalf("sha = %q found = %v err = %v", sha, found, err)
		}

		_, problems := signing.CheckHeadCommitSignature(context.Background(), repo.Dir)
		if len(problems) == 0 || !strings.Contains(strings.Join(problems, "\n"), "did not return the commit object") {
			t.Fatalf("problems = %v", problems)
		}
	})
}

func TestCheckPullRequestCommitSignaturesOnRealRepo(t *testing.T) {
	t.Run("rejects pull request commits and names the base-scoped fix", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: on base")
		repo.Git("branch", "base")
		unsigned := commitEmpty(repo, "chore: in pr")

		checked, problems := signing.CheckPullRequestCommitSignatures(context.Background(), repo.Dir, "base", "HEAD")
		if checked != 1 || len(problems) != 3 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
		joined := strings.Join(problems, "\n")
		if problems[0] != "1 of 1 pull request commit(s) are not signed:" || !strings.Contains(joined, unsigned) {
			t.Fatalf("problems = %v", problems)
		}
		if !strings.Contains(joined, "-S\" base") {
			t.Fatalf("fix hint must name the base ref: %s", joined)
		}
	})

	t.Run("ignores commits already on the base", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: on base")
		repo.Git("branch", "base")

		checked, problems := signing.CheckPullRequestCommitSignatures(context.Background(), repo.Dir, "base", "HEAD")
		if checked != 0 || len(problems) != 0 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
	})

	t.Run("fails closed when the base ref does not exist", func(t *testing.T) {
		repo := setup(t)
		commitEmpty(repo, "chore: only commit")

		_, problems := signing.CheckPullRequestCommitSignatures(context.Background(), repo.Dir, "no-such-ref", "HEAD")
		if len(problems) != 1 || !strings.Contains(problems[0], "could not list the commits to check") {
			t.Fatalf("problems = %v", problems)
		}
	})
}

func TestCheckHeadCommitSignatureOnRealRepo(t *testing.T) {
	t.Run("reports an unsigned HEAD with the command that fixes it", func(t *testing.T) {
		repo := setup(t)
		sha := commitEmpty(repo, "chore(dx): unsigned head")

		checked, problems := signing.CheckHeadCommitSignature(context.Background(), repo.Dir)
		if checked != 1 || len(problems) == 0 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
		joined := strings.Join(problems, "\n")
		if !strings.Contains(joined, sha) || !strings.Contains(joined, "--amend --no-edit -S") || !strings.Contains(joined, "pre-push") {
			t.Fatalf("problems = %v", problems)
		}
	})

	t.Run("passes on an empty repository with nothing to check", func(t *testing.T) {
		repo := setup(t)
		checked, problems := signing.CheckHeadCommitSignature(context.Background(), repo.Dir)
		if checked != 0 || len(problems) != 0 {
			t.Fatalf("checked = %d, problems = %v", checked, problems)
		}
	})
}

// signingKey của máy chạy test: chữ ký là thứ đang được kiểm, fixture giả lập
// chỉ chứng minh chính nó nên không có khoá thì bỏ qua case thay vì báo xanh giả.
func TestCheckPushedAcceptsASignedCommit(t *testing.T) {
	signingKey := os.Getenv("SSH_SIGNING_KEY")
	if signingKey == "" {
		t.Skip("SSH_SIGNING_KEY is not set; cannot create a real signature")
	}
	repo := setup(t)
	repo.Git("config", "gpg.format", "ssh")
	repo.Git("config", "user.signingkey", signingKey)
	repo.Git("config", "commit.gpgsign", "true")
	commitEmpty(repo, "chore: signed")

	checked, problems := signing.CheckPushedCommitSignatures(context.Background(), repo.Dir)
	if checked != 1 || len(problems) != 0 {
		t.Fatalf("checked = %d, problems = %v", checked, problems)
	}
}

// Lịch sử thật được GitHub squash-merge nên commit ký bằng PGP key của GitHub,
// không có trong local keyring: gate header phải vẫn nhận ra chúng là đã ký —
// đó chính là lý do nó đọc header thay vì verify.
func TestCheckPushedRecognisesTheRealSignedHistory(t *testing.T) {
	testutils.ScrubGitEnv()
	cmd := exec.CommandContext(context.Background(), "git", "rev-parse", "--show-toplevel")
	cmd.Dir = ".."
	out, err := cmd.Output()
	if err != nil {
		t.Fatalf("rev-parse: %v", err)
	}
	root := strings.TrimSpace(string(out))

	listed, err := signing.ListUnpushedCommits(context.Background(), root)
	if err != nil {
		t.Fatalf("ListUnpushedCommits: %v", err)
	}
	checked, problems := signing.CheckPushedCommitSignatures(context.Background(), root)
	if len(problems) != 0 || checked != len(listed) {
		t.Fatalf("checked = %d, want %d, problems = %v", checked, len(listed), problems)
	}
}
