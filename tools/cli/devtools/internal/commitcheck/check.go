package commitcheck

import (
	"context"
	"fmt"
	"os"
	"slices"
	"strings"
)

// CheckPullRequest là gate CI: mọi commit của pull request phải scope đủ các
// project mà chính nó chạm tới, và PR title phải phản ánh tổng hợp commit
// (breaking, mức bump cao nhất) cùng tổng scope của cả PR.
func CheckPullRequest(ctx context.Context, workspaceRoot, title, base, head string) ([]string, error) {
	commits, err := ListCommits(ctx, workspaceRoot, base, head)
	if err != nil {
		return nil, err
	}
	var problems []string
	var aggregate []Parsed
	var affected []string
	seenProjects := make(map[string]bool)
	for _, commit := range commits {
		parsed, ok := ParseHeader(firstLine(commit.Message))
		if !ok {
			problems = append(problems, fmt.Sprintf("commit %s does not follow Conventional Commits: %s", short(commit.ID), firstLine(commit.Message)))
			continue
		}
		parsed.Breaking = parsed.Breaking || MessageReportsBreaking(commit.Message)
		aggregate = append(aggregate, parsed)
		affectedByCommit, err := AffectedProjects(ctx, workspaceRoot, commit.Files)
		if err != nil {
			return nil, err
		}
		if missing := MissingScopes(parsed.Scopes, affectedByCommit); len(missing) > 0 {
			problems = append(problems, fmt.Sprintf(
				"commit %s touches project(s) not covered by its scope: %s",
				short(commit.ID), strings.Join(missing, ", "),
			))
		}
		for _, project := range affectedByCommit {
			seenProjects[project] = true
		}
	}
	for project := range seenProjects {
		affected = append(affected, project)
	}
	slices.Sort(affected)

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
	if missing := MissingScopes(titleScopes, affected); len(missing) > 0 {
		problems = append(problems, "the pull request changes project(s) not covered by the title scope: "+strings.Join(missing, ", "))
	}
	problems = append(problems, CheckTitle(title, AggregateCommits(aggregate))...)
	return problems, nil
}

// CheckStaged là gate commit-msg: scope của commit vừa soạn phải chứa mọi
// project mà staged diff chạm tới; breaking/type không được xét ở đây vì
// commitlint giữ trách nhiệm đó trên message đơn lẻ.
func CheckStaged(ctx context.Context, workspaceRoot, messageFile string) ([]string, error) {
	commit, err := StagedCommit(ctx, workspaceRoot, messageFile)
	if err != nil {
		return nil, err
	}
	parsed, ok := ParseHeader(firstLine(commit.Message))
	if !ok {
		return []string{"the commit message must follow Conventional Commits: type(scope): subject"}, nil
	}
	var problems []string
	affected, err := AffectedProjects(ctx, workspaceRoot, commit.Files)
	if err != nil {
		return nil, err
	}
	if missing := MissingScopes(parsed.Scopes, affected); len(missing) > 0 {
		problems = append(problems, "the staged changes touch project(s) not covered by the commit scope: "+strings.Join(missing, ", "))
	}
	return problems, nil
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
