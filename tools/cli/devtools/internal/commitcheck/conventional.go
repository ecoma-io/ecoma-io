// Package commitcheck cưỡng chính sách commit message dựa trên dữ liệu mà
// commitlint không nhìn thấy: diff thật của từng commit. Gate `pr` (CI) đối
// chiếu PR title với tổng hợp commit (breaking, feat, fix, perf) và chính
// sách một project (toàn bộ PR cùng title phải thuộc đúng một Nx project);
// gate `staged` (commit-msg hook) đối chiếu scope của commit vừa soạn với
// cùng chính sách trên staged diff.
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

// depsScope là pseudo-scope cho thay đổi của dependency pipeline chỉ chạm
// manifest/lockfile ở workspace root.
const depsScope = "deps"

// workspaceScope là tên project root của workspace, chủ sở hữu mọi file nằm
// ngoài project con.
const workspaceScope = "workspace"

// allowedScopes trả tập scope hợp lệ cho các project mà thay đổi chạm tới
// sau carve-out: đúng một project thì scope là project đó, kèm `deps` khi
// project là workspace root; relevant rỗng nghĩa là thay đổi chỉ chạm file
// carve-out hoặc project đã bị xoá — scope là `workspace` hoặc `deps`.
// Nhiều hơn một project là vi phạm single-project, ok=false.
func allowedScopes(relevant []string) (map[string]bool, bool) {
	switch len(relevant) {
	case 0:
		return map[string]bool{workspaceScope: true, depsScope: true}, true
	case 1:
		allowed := map[string]bool{relevant[0]: true}
		if relevant[0] == workspaceScope {
			allowed[depsScope] = true
		}
		return allowed, true
	default:
		return nil, false
	}
}

// SingleProjectProblems đối chiếu scope khai báo (của một commit hoặc PR
// title) với các project relevant sau carve-out; subject mô tả thay đổi
// trong thông báo lỗi ("commit <id>", "the staged changes", "the pull
// request"). hasFiles=false (merge commit, PR không mang file nào) bỏ qua
// kiểm tra; scope thiếu hẳn hoặc khai nhiều token đều là vi phạm.
func SingleProjectProblems(subject string, declared []string, relevant []string, hasFiles bool) []string {
	if !hasFiles {
		return nil
	}
	allowed, ok := allowedScopes(relevant)
	if !ok {
		return []string{fmt.Sprintf(
			"%s must belong to exactly one Nx project; it touches %s — split the change into separate pull requests",
			subject, strings.Join(relevant, ", "),
		)}
	}
	names := make([]string, 0, len(allowed))
	for name := range allowed {
		names = append(names, "`"+name+"`")
	}
	slices.Sort(names)
	options := strings.Join(names, " or ")
	if len(declared) != 1 {
		return []string{fmt.Sprintf("%s must declare exactly one project scope: %s", subject, options)}
	}
	if !allowed[declared[0]] {
		return []string{fmt.Sprintf("%s must use scope %s", subject, options)}
	}
	return nil
}

func isValidType(name string) bool {
	return slices.Contains(commitTypes, name)
}
