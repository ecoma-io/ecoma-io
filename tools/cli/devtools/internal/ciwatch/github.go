package ciwatch

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"strings"
)

// GhResult là kết quả thô của một lần gọi gh CLI.
type GhResult struct {
	OK     bool
	Stdout string
	Stderr string
}

// PrSnapshot là ảnh chụp trạng thái CI của một target (PR hoặc run).
type PrSnapshot struct {
	HeadSha         string
	State           string
	MergedAt        *string
	MergeQueueState *string
	Checks          []CheckNode
	Truncated       bool
}

// SnapshotError là lỗi lấy snapshot; AuthFailure true khi stderr khớp dấu hiệu
// chưa login và verdict ERROR sẽ trỏ sang flow device-login.
type SnapshotError struct {
	Message     string
	AuthFailure bool
}

func (e *SnapshotError) Error() string {
	return e.Message
}

const rollupQuery = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      headRefOid
      state
      mergedAt
      mergeQueueEntry { state }
      statusCheckRollup {
        contexts(first: 100) {
          nodes {
            __typename
            ... on CheckRun { name status conclusion }
            ... on StatusContext { context state }
          }
        }
      }
    }
  }
}`

var authFailureSignatures = []string{
	"To get started with GitHub CLI",
	"gh auth login",
	"authentication required",
}

func runGh(args []string) GhResult {
	// #nosec G204 -- Why: tên binary "gh" là hằng số, argv do package này tự
	// dựng từ flag đã validate, không có input ngoài ghép vào câu lệnh.
	// Safety: exec không qua shell nên không có vector injection; argv chỉ
	// chứa query/slug/number đã kiểm tra format ở tầng command.
	// Scope: đã là mức nhỏ nhất — mỗi lần gọi gh một dòng.
	cmd := exec.CommandContext(context.Background(), "gh", args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		message := stderr.String()
		var exitErr *exec.ExitError
		if !errors.As(err, &exitErr) && message == "" {
			message = err.Error()
		}
		return GhResult{OK: false, Stdout: stdout.String(), Stderr: message}
	}
	return GhResult{OK: true, Stdout: stdout.String()}
}

func repoSlug() (string, error) {
	result := runGh([]string{"repo", "view", "--json", "nameWithOwner"})
	if !result.OK {
		return "", authOrGhError(result.Stderr, "gh repo view failed")
	}
	var parsed struct {
		NameWithOwner string `json:"nameWithOwner"`
	}
	if err := json.Unmarshal([]byte(result.Stdout), &parsed); err != nil || parsed.NameWithOwner == "" {
		return "", &SnapshotError{Message: "gh repo view returned no nameWithOwner"}
	}
	return parsed.NameWithOwner, nil
}

func resolveRepo(repo string) (string, error) {
	if repo != "" {
		return repo, nil
	}
	return repoSlug()
}

func fetchSnapshot(pr int, repo string) (PrSnapshot, error) {
	slug, err := resolveRepo(repo)
	if err != nil {
		return PrSnapshot{}, err
	}
	owner, name, _ := strings.Cut(slug, "/")
	result := runGh([]string{
		"api",
		"graphql",
		"-f",
		"query=" + rollupQuery,
		"-f",
		"owner=" + owner,
		"-f",
		"name=" + name,
		"-F",
		fmt.Sprintf("number=%d", pr),
	})
	if !result.OK {
		return PrSnapshot{}, authOrGhError(result.Stderr, "gh api graphql failed")
	}
	return ParseSnapshotResponse(result.Stdout, pr)
}

// ParseSnapshotResponse parse stdout của gh api graphql thành snapshot;
// JSON hỏng, repository/pullRequest null hay field thiếu đều trả SnapshotError
// thay vì snapshot dỏng — bẫy "malformed query null fabricates verdict".
func ParseSnapshotResponse(stdout string, pr int) (PrSnapshot, error) {
	var parsed any
	if err := json.Unmarshal([]byte(stdout), &parsed); err != nil {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("gh api graphql returned invalid JSON for pr=%d", pr)}
	}
	root, _ := parsed.(map[string]any)
	data, _ := root["data"].(map[string]any)
	repository, _ := data["repository"].(map[string]any)
	pullRequestValue, hasPullRequest := repository["pullRequest"]
	pullRequest, _ := pullRequestValue.(map[string]any)
	if !hasPullRequest || pullRequest == nil {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("pull request #%d not found", pr)}
	}
	headSha, headOk := pullRequest["headRefOid"].(string)
	state, stateOk := pullRequest["state"].(string)
	if !headOk || !stateOk {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("GraphQL response missing headRefOid/state for pr=%d", pr)}
	}
	rollup, _ := pullRequest["statusCheckRollup"].(map[string]any)
	contexts, _ := rollup["contexts"].(map[string]any)
	nodesValue, _ := contexts["nodes"]
	rawNodes, _ := nodesValue.([]any)
	checks := make([]CheckNode, 0, len(rawNodes))
	for _, node := range rawNodes {
		raw, _ := node.(map[string]any)
		if raw == nil {
			continue
		}
		if normalized := NormalizeRollupNode(raw); normalized != nil {
			checks = append(checks, *normalized)
		}
	}
	snapshot := PrSnapshot{
		HeadSha:   headSha,
		State:     state,
		Checks:    checks,
		Truncated: len(rawNodes) >= 100,
	}
	if mergedAt, ok := pullRequest["mergedAt"].(string); ok {
		snapshot.MergedAt = &mergedAt
	}
	if mergeQueueEntry, ok := pullRequest["mergeQueueEntry"].(map[string]any); ok {
		if queueState, ok := mergeQueueEntry["state"].(string); ok {
			snapshot.MergeQueueState = &queueState
		}
	}
	return snapshot, nil
}

func fetchRunSnapshotJobs(runID int, repo string) (PrSnapshot, error) {
	slug, err := resolveRepo(repo)
	if err != nil {
		return PrSnapshot{}, err
	}
	result := runGh([]string{"api", fmt.Sprintf("repos/%s/actions/runs/%d", slug, runID)})
	if !result.OK {
		return PrSnapshot{}, authOrGhError(result.Stderr, "gh api actions run failed")
	}
	snapshot, err := ParseRunResponse(result.Stdout, runID)
	if err != nil {
		return PrSnapshot{}, err
	}
	jobsResult := runGh([]string{"api", fmt.Sprintf("repos/%s/actions/runs/%d/jobs?per_page=100", slug, runID)})
	if !jobsResult.OK {
		return PrSnapshot{}, authOrGhError(jobsResult.Stderr, "gh api actions jobs failed")
	}
	snapshot.Checks = ParseJobsResponse(jobsResult.Stdout)
	snapshot.Truncated = len(snapshot.Checks) >= jobsFirst
	return snapshot, nil
}

const jobsFirst = 100

// ParseRunResponse parse REST run object thành snapshot run-mode (state OPEN,
// không mergedAt); run-level status có thể completed sớm hơn jobs nên verdict
// vẫn đánh giá qua jobs.
func ParseRunResponse(stdout string, runID int) (PrSnapshot, error) {
	var parsed any
	if err := json.Unmarshal([]byte(stdout), &parsed); err != nil {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("gh api actions returned invalid JSON for run=%d", runID)}
	}
	run, _ := parsed.(map[string]any)
	if run == nil {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("workflow run %d not found", runID)}
	}
	headSha, headOk := run["head_sha"].(string)
	_, statusOk := run["status"].(string)
	if !headOk || !statusOk {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("REST response missing head_sha/status for run=%d", runID)}
	}
	if _, ok := run["jobs_url"].(string); !ok {
		return PrSnapshot{}, &SnapshotError{Message: fmt.Sprintf("REST response missing jobs_url for run=%d", runID)}
	}
	return PrSnapshot{HeadSha: headSha, State: "OPEN"}, nil
}

// ParseJobsResponse parse jobs endpoint thành CheckNode upper-case; JSON hỏng
// trả nil thay vì throw vì jobs chỉ advisory cho run verdict.
func ParseJobsResponse(stdout string) []CheckNode {
	var parsed struct {
		Jobs []map[string]any `json:"jobs"`
	}
	if err := json.Unmarshal([]byte(stdout), &parsed); err != nil {
		return nil
	}
	checks := make([]CheckNode, 0, len(parsed.Jobs))
	for _, job := range parsed.Jobs {
		name, ok := job["name"].(string)
		if !ok || name == "" {
			continue
		}
		status, ok := job["status"].(string)
		if !ok {
			status = "PENDING"
		}
		node := CheckNode{Name: name, Status: strings.ToUpper(status)}
		if conclusion, ok := job["conclusion"].(string); ok {
			node.Conclusion = new(strings.ToUpper(conclusion))
		}
		checks = append(checks, node)
	}
	if len(checks) > jobsFirst {
		checks = checks[:jobsFirst]
	}
	return checks
}

func authOrGhError(stderr, fallback string) error {
	authFailure := false
	for _, signature := range authFailureSignatures {
		if strings.Contains(stderr, signature) {
			authFailure = true
			break
		}
	}
	message := strings.TrimSpace(stderr)
	if message == "" {
		message = fallback
	}
	return &SnapshotError{Message: message, AuthFailure: authFailure}
}
