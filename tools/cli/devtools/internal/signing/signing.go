// Package signing kiểm chính sách commit signing qua ba gate: `config`
// (pre-commit — cấu hình ký đủ trước khi commit tồn tại), `head` (post-commit
// — commit vừa tạo có chữ ký), `push` (pre-push — mọi commit chưa lên remote
// đều có chữ ký).
//
// Gate đọc raw commit object thay vì `git log --format=%G?` hay
// `git verify-commit`: GitHub ký merge commit bằng PGP key không nằm trong
// keyring cục bộ, nên `%G?` trả `E` cho đa số commit hợp lệ và
// `git verify-commit` exit 1 trên chính chúng. Sự tồn tại của chữ ký được chứng
// minh bằng dòng `gpgsig `/`gpgsig-sha256 ` trong header object — offline và
// không phụ thuộc keyring; tính HỢP LỆ của chữ ký là việc của GitHub
// (`verification.verified`) sau khi push.
//
// Chỉ header được xét, không quét cả object: commit message được phép chứa dòng
// bất kỳ, kể cả dòng bắt đầu `gpgsig `; header kết thúc ở dòng trống đầu tiên.
package signing

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

// gitCap là ngân sách một spawn git; gate chạy trong hook nên phải có giới hạn.
const gitCap = 30 * time.Second

// signingFormats là các giá trị gpg.format mà git hỗ trợ.
var signingFormats = []string{"openpgp", "x509", "ssh"}

// commitIDRe là id commit object đầy đủ: hex SHA-1 (40) hoặc SHA-256 (64) tuỳ
// object format của repository.
var commitIDRe = regexp.MustCompile(`^(?:[0-9a-f]{40}|[0-9a-f]{64})$`)

// signatureHeaderRe khớp dòng chữ ký ở đầu dòng trong header object.
var signatureHeaderRe = regexp.MustCompile(`(?m)^gpgsig(?:-sha256)? `)

// descriptorRe là dòng descriptor của một entry `git cat-file --batch`.
var descriptorRe = regexp.MustCompile(`^([0-9a-f]{40}|[0-9a-f]{64}) commit ([0-9]+)$`)

// HeaderHasSignature trả true khi header của commit object chứa dòng chữ ký
// `gpgsig`/`gpgsig-sha256`. `gpgsig-sha256` là chữ ký cạnh của SHA-256 nên tính
// như `gpgsig`.
func HeaderHasSignature(commitObject string) bool {
	header, _, _ := strings.Cut(commitObject, "\n\n")
	return signatureHeaderRe.MatchString(header)
}

// gitEnv scrub GIT_*: git export GIT_DIR/GIT_WORK_TREE... cho hooks và giá trị
// đó thắng -C, khiến lệnh chạy nhầm repo.
func gitEnv() []string {
	env := os.Environ()
	kept := env[:0]
	for _, entry := range env {
		if !strings.HasPrefix(entry, "GIT_") {
			kept = append(kept, entry)
		}
	}
	return kept
}

// runGit chạy git trong cwd với env đã scrub, trả (stdout, exitCode, err).
// exitCode có nghĩa khi err là *exec.ExitError; err khác nil khi git exit khác 0
// hoặc spawn hỏng.
func runGit(ctx context.Context, cwd string, stdin string, args ...string) (string, int, error) {
	gctx, cancel := context.WithTimeout(ctx, gitCap)
	defer cancel()
	// #nosec G204 -- Why: argv cố định tại call site (config, rev-parse,
	// rev-list, cat-file), cwd là workspace root hoặc fixture test. Safety:
	// không shell, exec trực tiếp binary git với env đã scrub GIT_*.
	// Scope: helper spawn git duy nhất của package.
	cmd := exec.CommandContext(gctx, "git", args...)
	cmd.Dir = cwd
	cmd.Env = gitEnv()
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	if err := cmd.Run(); err != nil {
		if exitErr, ok := errors.AsType[*exec.ExitError](err); ok {
			detail := strings.TrimSpace(stderr.String())
			if detail == "" {
				detail = err.Error()
			}
			return stdout.String(), exitErr.ExitCode(), fmt.Errorf("git %s: %s", strings.Join(args, " "), detail)
		}
		return "", 0, fmt.Errorf("git %s: %w", strings.Join(args, " "), err)
	}
	return stdout.String(), 0, nil
}

// DescribeConfig diễn đạt giá trị config cho thông báo vấn đề.
func DescribeConfig(value string, set bool) string {
	if !set {
		return "unset"
	}
	return strconv.Quote(value)
}

// DefaultConfigReader đọc giá trị config từ repository tại cwd; key không set
// (git exit 1) là kết quả hợp lệ chứ không phải lỗi.
func DefaultConfigReader(cwd string) func(ctx context.Context, key string) (string, bool) {
	return func(ctx context.Context, key string) (string, bool) {
		out, _, err := runGit(ctx, cwd, "", "config", "--get", key)
		if err != nil {
			return "", false
		}
		value := strings.TrimSpace(out)
		return value, value != ""
	}
}

// CheckSigningConfig kiểm cấu hình ký đủ để git ký commit: commit.gpgsign=true,
// gpg.format hợp lệ, và ở format ssh user.signingkey phải là file có thật (ở
// openpgp/x509 nó là key ID, không phải đường dẫn, nên không kiểm tồn tại).
// Trả danh sách vấn đề cần sửa; rỗng nghĩa là đủ.
func CheckSigningConfig(readConfig func(ctx context.Context, key string) (string, bool)) []string {
	var problems []string
	ctx := context.Background()
	gpgSign, gpgSignSet := readConfig(ctx, "commit.gpgsign")
	if gpgSign != "true" {
		problems = append(problems, fmt.Sprintf("commit.gpgsign must be \"true\" (current: %s); git would create unsigned commits.", DescribeConfig(gpgSign, gpgSignSet)))
	}
	format, formatSet := readConfig(ctx, "gpg.format")
	if formatSet && !slices.Contains(signingFormats, format) {
		problems = append(problems, fmt.Sprintf("gpg.format must be one of %s (current: %s).", strings.Join(signingFormats, ", "), DescribeConfig(format, true)))
	}
	if format == "ssh" {
		key, keySet := readConfig(ctx, "user.signingkey")
		if !keySet {
			problems = append(problems, "gpg.format is \"ssh\" but user.signingkey is not set.")
		} else if _, statErr := os.Lstat(key); statErr != nil {
			problems = append(problems, "user.signingkey points at a missing file: "+key)
		}
	}
	return problems
}

// ReadHeadFromGit trả (sha, true, nil) khi HEAD trỏ tới một commit, ("",
// false, nil) khi repository chưa có commit nào, và lỗi khi git không đọc được
// HEAD — fail closed.
func ReadHeadFromGit(ctx context.Context, cwd string) (string, bool, error) {
	out, exit, err := runGit(ctx, cwd, "", "rev-parse", "--verify", "--quiet", "HEAD")
	if err != nil {
		if exit == 1 {
			return "", false, nil
		}
		return "", false, fmt.Errorf("git could not read HEAD: %w", err)
	}
	sha := strings.TrimSpace(out)
	if !commitIDRe.MatchString(sha) {
		return "", false, fmt.Errorf("git could not read HEAD: git rev-parse did not return a commit id: %q", sha)
	}
	return sha, true, nil
}

// ListUnpushedCommits trả các commit chưa có trên remote nào (`git rev-list
// HEAD --not --remotes`). `--not --remotes` không cần tên remote vì gate không đọc stdin của
// nuốt stdin của pre-push; repo không có remote nào thì mọi commit đều được
// liệt kê, an toàn hơn là bỏ qua.
func ListUnpushedCommits(ctx context.Context, cwd string) ([]string, error) {
	return listCommits(ctx, cwd, "HEAD", "--not", "--remotes")
}

// ListCommitsInRange trả các commit trong khoảng `base..head`: reachable từ
// head nhưng không reachable từ base — đúng tập commit một PR đóng góp.
func ListCommitsInRange(ctx context.Context, cwd, base, head string) ([]string, error) {
	return listCommits(ctx, cwd, base+".."+head)
}

// listCommits chạy `git rev-list` và xác thực từng id trả về; mọi lệch format
// là lỗi fail closed.
func listCommits(ctx context.Context, cwd string, args ...string) ([]string, error) {
	out, _, err := runGit(ctx, cwd, "", append([]string{"rev-list"}, args...)...)
	if err != nil {
		return nil, fmt.Errorf("git could not list the commits to check: %w", err)
	}
	var commits []string
	for line := range strings.SplitSeq(strings.TrimSpace(out), "\n") {
		commit := strings.TrimSpace(line)
		if commit == "" {
			continue
		}
		if !commitIDRe.MatchString(commit) {
			return nil, fmt.Errorf("git could not list the commits to check: git rev-list returned something that is not a commit id: %q", commit)
		}
		commits = append(commits, commit)
	}
	return commits, nil
}

// ParseCatFileBatch parse đầu ra raw của `git cat-file --batch` thành danh sách
// commit chưa ký. Mỗi entry là dòng descriptor `<sha> commit <size>` theo sau
// bởi đúng `size` byte object rồi một newline; cắt theo size — thứ git cam kết
// — thay vì dò dòng trống, nên message chứa dòng giống header không gây báo
// động giả. Lỗi trả về khi output lệch format là fail closed.
func ParseCatFileBatch(commits []string, output []byte) ([]string, error) {
	var unsigned []string
	cursor := 0
	for _, commit := range commits {
		newline := bytes.IndexByte(output[cursor:], '\n')
		if newline == -1 {
			return nil, fmt.Errorf("git cat-file output ended before describing %s", commit)
		}
		newline += cursor
		descriptor := string(output[cursor:newline])
		match := descriptorRe.FindStringSubmatch(descriptor)
		if match == nil || match[1] != commit {
			return nil, fmt.Errorf("git cat-file did not return the commit object for %s: %q", commit, descriptor)
		}
		size, convErr := strconv.Atoi(match[2])
		if convErr != nil {
			return nil, fmt.Errorf("git cat-file did not return the commit object for %s: %q", commit, descriptor)
		}
		start := newline + 1
		end := start + size
		if end > len(output) {
			return nil, fmt.Errorf("git cat-file truncated the object for %s", commit)
		}
		if !HeaderHasSignature(string(output[start:end])) {
			unsigned = append(unsigned, commit)
		}
		cursor = end + 1
	}
	return unsigned, nil
}

// readCommitObjects trả các commit chưa ký trong danh sách, lỗi fail closed khi
// git không đọc được object.
func readCommitObjects(ctx context.Context, cwd string, commits []string) ([]string, error) {
	out, _, err := runGit(ctx, cwd, strings.Join(commits, "\n")+"\n", "cat-file", "--batch")
	if err != nil {
		return nil, fmt.Errorf("git could not read the commits to check: %w", err)
	}
	return ParseCatFileBatch(commits, []byte(out))
}

// deps cho phép test tiêm reader thay vì git thật; nil nghĩa là dùng git.
// noun/fix là từ ngữ của thông báo theo gate (unpushed/pull request).
type deps struct {
	cwd         string
	noun        string
	fix         string
	listCommits func(context.Context) ([]string, error)
	readObjects func(context.Context, []string) ([]string, error)
	head        func(context.Context) (string, bool, error)
}

func (d deps) withDefaults() deps {
	if d.noun == "" {
		d.noun = "unpushed"
	}
	if d.fix == "" {
		d.fix = `Sign them with ` + "`git rebase --exec \"git commit --amend --no-edit -S\"`" + `, or push with --no-verify.`
	}
	if d.listCommits == nil {
		d.listCommits = func(ctx context.Context) ([]string, error) {
			return ListUnpushedCommits(ctx, d.cwd)
		}
	}
	if d.readObjects == nil {
		d.readObjects = func(ctx context.Context, commits []string) ([]string, error) {
			return readCommitObjects(ctx, d.cwd, commits)
		}
	}
	if d.head == nil {
		d.head = func(ctx context.Context) (string, bool, error) {
			return ReadHeadFromGit(ctx, d.cwd)
		}
	}
	return d
}

// CheckPushedCommitSignatures là gate pre-push: mọi commit chưa lên remote phải
// có chữ ký. Trả số commit đã xét (0 = không có gì để kiểm) và danh sách vấn
// đề; problems khác rỗng nghĩa là gate fail.
func CheckPushedCommitSignatures(ctx context.Context, cwd string) (int, []string) {
	return checkPushed(ctx, deps{cwd: cwd}.withDefaults())
}

func checkPushed(ctx context.Context, d deps) (int, []string) {
	commits, err := d.listCommits(ctx)
	if err != nil {
		return 0, []string{err.Error()}
	}
	if len(commits) == 0 {
		return 0, nil
	}
	unsigned, err := d.readObjects(ctx, commits)
	if err != nil {
		return 0, []string{err.Error()}
	}
	if len(unsigned) > 0 {
		lines := []string{
			fmt.Sprintf("%d of %d %s commit(s) are not signed:", len(unsigned), len(commits), d.noun),
		}
		for _, commit := range unsigned {
			lines = append(lines, "- "+commit)
		}
		lines = append(lines, d.fix)
		return len(commits), lines
	}
	return len(commits), nil
}

// CheckPullRequestCommitSignatures là gate PR trong CI: mọi commit thuộc PR
// (`base..head`) phải có chữ ký. Khác gate push: commit đã nằm trên remote
// nên gợi ý sửa là rebase vào base rồi force-push có kiểm soát, không phải
// `--no-verify`.
func CheckPullRequestCommitSignatures(ctx context.Context, cwd, base, head string) (int, []string) {
	return checkPushed(ctx, deps{
		cwd:  cwd,
		noun: "pull request",
		fix:  `Sign them with ` + "`git rebase --exec \"git commit --amend --no-edit -S\" " + base + "`.",
		listCommits: func(ctx context.Context) ([]string, error) {
			return ListCommitsInRange(ctx, cwd, base, head)
		},
	}.withDefaults())
}

// CheckHeadCommitSignature là gate post-commit: commit vừa tạo phải có chữ ký.
// Gate này không chặn được (commit đã tồn tại, `git commit` vẫn trả 0) — nó chỉ
// báo ngay kèm lệnh sửa; pre-push mới là chốt chặn thật. Repository chưa có
// commit là hợp lệ: `git commit` đầu tiên sẽ tạo HEAD và lúc đó gate mới kiểm.
func CheckHeadCommitSignature(ctx context.Context, cwd string) (int, []string) {
	return checkHead(ctx, deps{cwd: cwd}.withDefaults())
}

func checkHead(ctx context.Context, d deps) (int, []string) {
	sha, found, err := d.head(ctx)
	if err != nil {
		return 0, []string{err.Error()}
	}
	if !found {
		return 0, nil
	}
	unsigned, err := d.readObjects(ctx, []string{sha})
	if err != nil {
		return 0, []string{err.Error()}
	}
	if slices.Contains(unsigned, sha) {
		return 1, []string{
			"The commit just created is not signed: " + sha,
			"Sign it with `git commit --amend --no-edit -S`.",
			"This hook cannot undo the commit; pre-push will refuse to push it.",
		}
	}
	return 1, nil
}
