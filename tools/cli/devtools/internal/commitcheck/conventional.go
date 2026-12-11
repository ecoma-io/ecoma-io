// Package commitcheck cưỡng chính sách commit message dựa trên dữ liệu mà
// commitlint không nhìn thấy: diff thật của từng commit. Gate `pr` (CI) đối
// chiếu PR title với tổng hợp commit (breaking, feat, fix, perf) và phạm vi
// project bị ảnh hưởng; gate `staged` (commit-msg hook) đối chiếu scope của
// commit vừa soạn với các project mà staged diff chạm tới.
package commitcheck

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// commitTypes là type-enum của @commitlint/config-conventional.
var commitTypes = []string{
	"build", "chore", "ci", "docs", "feat", "fix", "perf", "refactor",
	"revert", "style", "test",
}

// bumpPrecedence xếp type theo mức bump mà nx release sẽ áp dụng, cao xuống
// thấp: feat là minor, fix/perf là patch (fix được chọn trước perf khi cùng
// mức) — title PR phải phản ánh mức cao nhất xuất hiện.
var bumpPrecedence = []string{"feat", "fix", "perf"}

// headerRe parse một header conventional commit: `type(scope)!: subject`.
// Scope tùy chọn, `!` breaking tùy chọn, subject không được rỗng.
var headerRe = regexp.MustCompile(`^([a-z]+)(?:\(([^)]*)\))?(!)?: (\S.*)$`)

// Parsed là kết quả parse một header conventional commit.
type Parsed struct {
	Type     string
	Scopes   []string
	Breaking bool
	Subject  string
}

// ParseHeader parse dòng header; trả false khi dòng không theo conventional
// commits, type ngoài enum, hoặc scope chứa token rỗng.
func ParseHeader(header string) (Parsed, bool) {
	match := headerRe.FindStringSubmatch(strings.TrimRight(header, "\n"))
	if match == nil {
		return Parsed{}, false
	}
	parsed := Parsed{
		Type:     match[1],
		Breaking: match[3] == "!",
		Subject:  match[4],
	}
	if !isValidType(parsed.Type) {
		return Parsed{}, false
	}
	if match[2] != "" {
		for token := range strings.SplitSeq(match[2], ",") {
			token = strings.TrimSpace(token)
			if token == "" {
				return Parsed{}, false
			}
			parsed.Scopes = append(parsed.Scopes, token)
		}
	}
	return parsed, true
}

// MessageReportsBreaking trả true khi message chứa footer breaking change
// (`BREAKING CHANGE:` hoặc `BREAKING-CHANGE:`) theo conventional commits.
func MessageReportsBreaking(message string) bool {
	for line := range strings.SplitSeq(message, "\n") {
		trimmed := strings.TrimSpace(line)
		if strings.HasPrefix(trimmed, "BREAKING CHANGE:") || strings.HasPrefix(trimmed, "BREAKING-CHANGE:") {
			return true
		}
	}
	return false
}

// Aggregate là tổng hợp của mọi commit trong một pull request.
type Aggregate struct {
	Breaking bool
	// Highest là type mức bump cao nhất xuất hiện (feat > fix > perf); rỗng
	// khi không commit nào thuộc ba type đó.
	Highest string
}

// AggregateCommits tổng hợp các commit đã parse; breaking là footer của
// message nên consumer truyền Breaking từ MessageReportsBreaking vào từng
// Parsed trước khi gọi.
func AggregateCommits(commits []Parsed) Aggregate {
	var agg Aggregate
	present := make(map[string]bool, len(commits))
	for _, commit := range commits {
		if commit.Breaking {
			agg.Breaking = true
		}
		present[commit.Type] = true
	}
	for _, level := range bumpPrecedence {
		if present[level] {
			agg.Highest = level
			break
		}
	}
	return agg
}

// CheckTitle đối chiếu PR title với tổng hợp commit; trả các vấn đề rỗng khi
// title thỏa: conventional commits, đúng breaking-marks và đúng type mức cao
// nhất. Khi tổng hợp không chứa feat/fix/perf nào, type của title tự do.
func CheckTitle(title string, agg Aggregate) []string {
	parsed, ok := ParseHeader(title)
	if !ok {
		return []string{fmt.Sprintf(
			"the pull request title must follow Conventional Commits with a known type: type(scope): subject (%s)",
			strings.Join(commitTypes, ", "),
		)}
	}
	var problems []string
	if agg.Breaking && !parsed.Breaking {
		problems = append(problems, "commits contain breaking changes; the pull request title must mark them with `!`, e.g. `feat(scope)!: subject`")
	}
	if !agg.Breaking && parsed.Breaking {
		problems = append(problems, "the pull request title claims breaking changes but no commit declares one; the release would get a false major bump")
	}
	if agg.Highest != "" && parsed.Type != agg.Highest {
		problems = append(problems, fmt.Sprintf(
			"commits include %s; the pull request title must use type %s (the highest bump level present)",
			agg.Highest, agg.Highest,
		))
	}
	return problems
}

// MissingScopes trả các project bị diff chạm tới mà scope không liệt kê;
// scope thiếu hẳn được tính như thiếu mọi project.
func MissingScopes(scopes []string, affected []string) []string {
	declared := make(map[string]bool, len(scopes))
	for _, scope := range scopes {
		declared[scope] = true
	}
	var missing []string
	for _, project := range affected {
		if !declared[project] {
			missing = append(missing, project)
		}
	}
	return missing
}

func isValidType(name string) bool {
	return slices.Contains(commitTypes, name)
}
