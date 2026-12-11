package commitcheck

import (
	"context"
	"fmt"
	"slices"
	"strings"

	"ecoma.io/tools/cli/devtools/internal/gitrun"
	"ecoma.io/tools/cli/devtools/internal/ownership"
)

// Commit là một commit đã đọc xong metadata cần cho các gate.
type Commit struct {
	ID      string
	Message string
	Files   []string
}

// ListCommits đọc message và danh sách file thay đổi của từng commit trong
// khoảng base..head (theo thứ tự rev-list: mới nhất trước). Merge commit cho
// diff rỗng; lỗi git là fail closed.
func ListCommits(ctx context.Context, workspaceRoot, base, head string) ([]Commit, error) {
	ids, err := listCommitIDs(ctx, workspaceRoot, base, head)
	if err != nil {
		return nil, err
	}
	commits := make([]Commit, 0, len(ids))
	for _, id := range ids {
		message, err := commitMessage(ctx, workspaceRoot, id)
		if err != nil {
			return nil, err
		}
		files, err := commitFiles(ctx, workspaceRoot, id)
		if err != nil {
			return nil, err
		}
		commits = append(commits, Commit{ID: id, Message: message, Files: files})
	}
	return commits, nil
}

// StagedCommit dựng commit ảo từ staged diff và message file của hook
// commit-msg: gate pre-commit chỉ quan tâm diff đã stage.
func StagedCommit(ctx context.Context, workspaceRoot, messageFile string) (Commit, error) {
	out, _, err := gitrun.Exec(ctx, workspaceRoot, "", "diff", "--cached", "--name-only", "-z")
	if err != nil {
		return Commit{}, fmt.Errorf("git could not list the staged files: %w", err)
	}
	message, err := readMessageFile(messageFile)
	if err != nil {
		return Commit{}, err
	}
	return Commit{Message: message, Files: splitNulList(out)}, nil
}

// AffectedProjects trả tên các Nx project mà danh sách file chạm tới: roots
// nhận diện từ toàn bộ project.json của workspace (tracked), rồi chỉ những
// root có ít nhất một file trong danh sách được đổi thành tên; file không
// thuộc project nào bị bỏ qua.
func AffectedProjects(ctx context.Context, workspaceRoot string, files []string) ([]string, error) {
	out, err := gitrun.Run(ctx, workspaceRoot, "ls-files", "-z", "--cached")
	if err != nil {
		return nil, fmt.Errorf("git could not list the workspace files: %w", err)
	}
	attr := ownership.Attribute(append(splitNulList(out), files...))
	inList := make(map[string]bool, len(files))
	for _, file := range files {
		inList[file] = true
	}
	var names []string
	seen := make(map[string]bool)
	for _, root := range attr.Known() {
		touched := false
		for _, file := range attr.FilesByRoot[root] {
			if inList[file] {
				touched = true
				break
			}
		}
		if !touched {
			continue
		}
		if !ownership.HasManifest(workspaceRoot, root) {
			continue
		}
		name := ownership.ProjectName(workspaceRoot, root)
		if !seen[name] {
			seen[name] = true
			names = append(names, name)
		}
	}
	slices.Sort(names)
	return names, nil
}

func listCommitIDs(ctx context.Context, workspaceRoot, base, head string) ([]string, error) {
	out, _, err := gitrun.Exec(ctx, workspaceRoot, "", "rev-list", base+".."+head)
	if err != nil {
		return nil, fmt.Errorf("git could not list the commits to check: %w", err)
	}
	var ids []string
	for line := range strings.SplitSeq(strings.TrimSpace(out), "\n") {
		line = strings.TrimSpace(line)
		if line != "" {
			ids = append(ids, line)
		}
	}
	return ids, nil
}

func commitMessage(ctx context.Context, workspaceRoot, id string) (string, error) {
	out, _, err := gitrun.Exec(ctx, workspaceRoot, "", "log", "-1", "--format=%B", id)
	if err != nil {
		return "", fmt.Errorf("git could not read the message of commit %s: %w", id, err)
	}
	return out, nil
}

func commitFiles(ctx context.Context, workspaceRoot, id string) ([]string, error) {
	out, _, err := gitrun.Exec(ctx, workspaceRoot, "", "diff-tree", "--no-commit-id", "--name-only", "-r", "--root", id)
	if err != nil {
		return nil, fmt.Errorf("git could not list the files of commit %s: %w", id, err)
	}
	var files []string
	for line := range strings.SplitSeq(out, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			files = append(files, line)
		}
	}
	return files, nil
}

func readMessageFile(messageFile string) (string, error) {
	raw, err := readFile(messageFile)
	if err != nil {
		return "", fmt.Errorf("could not read the commit message file %s: %w", messageFile, err)
	}
	return string(raw), nil
}

func splitNulList(out string) []string {
	out = strings.TrimSuffix(out, "\x00")
	if out == "" {
		return nil
	}
	return strings.Split(out, "\x00")
}
