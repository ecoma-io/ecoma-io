package commitcheck

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"ecoma.io/tools/cli/devtools/internal/gitrun"
)

// knowledgeDir là thư mục artifact của knowledge engine: thuộc workspace
// root nhưng policy bắt buộc ghi kèm thay đổi code nên không bao giờ tính
// là project thứ hai.
const knowledgeDir = "know"

// scopeExemptRootFiles là manifest/lockfile dùng chung ở workspace root: chúng
// đi kèm thay đổi của bất kỳ project nào mà không tính là project thứ hai.
var scopeExemptRootFiles = map[string]bool{
	"Cargo.lock": true, "Cargo.toml": true,
	"go.work": true, "go.work.sum": true,
	"package.json": true, "pnpm-lock.yaml": true, "pnpm-workspace.yaml": true,
}

// scopeRelevantFiles lọc bỏ các file không ràng buộc scope trước khi tính
// project bị ảnh hưởng.
func scopeRelevantFiles(files []string) []string {
	relevant := make([]string, 0, len(files))
	for _, file := range files {
		if file == knowledgeDir || strings.HasPrefix(file, knowledgeDir+"/") || scopeExemptRootFiles[file] {
			continue
		}
		relevant = append(relevant, file)
	}
	return relevant
}

// CheckPullRequest là gate CI: toàn bộ pull request phải thuộc đúng một Nx
// project, đối chiếu với PR title; từng commit phải conventional, và title
// phản ánh tổng hợp commit (breaking, mức bump cao nhất). Merge commit cho
// diff rỗng nên tự nhiên nằm ngoài kiểm tra project.
func CheckPullRequest(ctx context.Context, workspaceRoot, title, base, head string) ([]string, error) {
	commits, err := ListCommits(ctx, workspaceRoot, base, head)
	if err != nil {
		return nil, err
	}
	var problems []string
	var aggregate []Parsed
	relevantSet := make(map[string]bool)
	hasFiles := false
	for _, commit := range commits {
		parsed, ok := ParseHeader(firstLine(commit.Message))
		if !ok {
			problems = append(problems, fmt.Sprintf("commit %s does not follow Conventional Commits: %s", short(commit.ID), firstLine(commit.Message)))
			continue
		}
		parsed.Breaking = parsed.Breaking || MessageReportsBreaking(commit.Message)
		aggregate = append(aggregate, parsed)
		if len(commit.Files) == 0 {
			continue
		}
		hasFiles = true
		relevant, err := AffectedProjects(ctx, workspaceRoot, scopeRelevantFiles(commit.Files))
		if err != nil {
			return nil, err
		}
		for _, project := range relevant {
			relevantSet[project] = true
		}
	}

	// PR không đóng góp commit nào (đã merge/up-to-date) là no-op thoát 0 —
	// gate chỉ cưỡng những gì pull request thực sự thêm vào.
	if len(aggregate) == 0 {
		return problems, nil
	}
	titleScopes, ok := titleScopes(title)
	if !ok {
		problems = append(problems, CheckTitle(title, AggregateCommits(aggregate))...)
		return problems, nil
	}
	problems = append(problems, SingleProjectProblems("the pull request", titleScopes, sortedNames(relevantSet), hasFiles)...)
	problems = append(problems, CheckTitle(title, AggregateCommits(aggregate))...)
	return problems, nil
}

// CheckStaged là gate commit-msg: scope của commit vừa soạn phải khớp chính
// sách một project trên staged diff; merge commit được miễn kiểm project vì
// staged diff mang cả nội dung nhánh kia. breaking/type không được xét ở đây
// vì commitlint giữ trách nhiệm đó trên message đơn lẻ.
func CheckStaged(ctx context.Context, workspaceRoot, messageFile string) ([]string, error) {
	commit, err := StagedCommit(ctx, workspaceRoot, messageFile)
	if err != nil {
		return nil, err
	}
	parsed, ok := ParseHeader(firstLine(commit.Message))
	if !ok {
		return []string{"the commit message must follow Conventional Commits: type(scope): subject"}, nil
	}
	merging, err := isMerging(ctx, workspaceRoot)
	if err != nil {
		return nil, err
	}
	if merging || len(commit.Files) == 0 {
		return nil, nil
	}
	relevant, err := AffectedProjects(ctx, workspaceRoot, scopeRelevantFiles(commit.Files))
	if err != nil {
		return nil, err
	}
	return SingleProjectProblems("the staged changes", parsed.Scopes, relevant, true), nil
}

// isMerging báo đang tạo merge commit: commit-msg hook chạy trước khi commit
// được ghi nên dấu hiệu là sự tồn tại của MERGE_HEAD, đọc qua --git-path để
// đúng cả trong worktree lồng nhau. Lỗi git fail closed.
func isMerging(ctx context.Context, workspaceRoot string) (bool, error) {
	out, _, err := gitrun.Exec(ctx, workspaceRoot, "", "rev-parse", "--git-path", "MERGE_HEAD")
	if err != nil {
		return false, fmt.Errorf("git could not resolve the merge state path: %w", err)
	}
	path := filepath.Join(workspaceRoot, filepath.FromSlash(strings.TrimSpace(out)))
	_, err = os.Stat(path)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return false, fmt.Errorf("could not stat the merge state file %s: %w", path, err)
}

func sortedNames(set map[string]bool) []string {
	names := make([]string, 0, len(set))
	for name := range set {
		names = append(names, name)
	}
	slices.Sort(names)
	return names
}

// titleScopes parse title và trả scope; false khi title không parse được —
// consumer vẫn phải chạy CheckTitle để báo đúng lỗi format.
func titleScopes(title string) ([]string, bool) {
	parsed, ok := ParseHeader(title)
	if !ok {
		return nil, false
	}
	return parsed.Scopes, true
}

func firstLine(message string) string {
	line, _, _ := strings.Cut(message, "\n")
	return strings.TrimRight(line, "\r")
}

func short(id string) string {
	if len(id) > 12 {
		return id[:12]
	}
	return id
}

func readFile(messageFile string) ([]byte, error) {
	// #nosec G304 -- Why: đường dẫn là arg {1} mà chính git truyền cho hook
	// commit-msg (file message tạm của commit đang chạy), không phải đầu vào
	// người dùng tuỳ ý. Safety: chỉ đọc nội dung để parse, không ghi/xoá.
	// Scope: một dòng đọc duy nhất của gate staged.
	raw, err := os.ReadFile(messageFile)
	if err != nil {
		return nil, fmt.Errorf("os.ReadFile: %w", err)
	}
	return raw, nil
}
