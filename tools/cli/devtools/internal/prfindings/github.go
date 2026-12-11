package prfindings

import (
	"encoding/json"
	"fmt"
	"strings"

	"ecoma.io/tools/cli/devtools/internal/ghcli"
)

// ThreadComment là một comment inline trong review thread; ReplyToID khác
// rỗng nghĩa là reply. Line nil khi comment outdated (force-push), khi đó
// OriginalLine mới giữ vị trí gốc — đây là bẫy của REST /pulls/N/comments.
type ThreadComment struct {
	ID           string
	Author       string
	IsBot        bool
	Body         string
	ReplyToID    string
	Line         *int
	OriginalLine *int
}

// ReviewThread là một thread review; độ phân giải (Resolved) chỉ tồn tại ở
// GraphQL reviewThreads — REST không có field tương đương.
type ReviewThread struct {
	ID        string
	Path      string
	Resolved  bool
	Outdated  bool
	Comments  []ThreadComment
	Truncated bool
}

// ReviewSummary là một review (body summary); body thường rỗng với review
// COMMENTED — nội dung finding thật nằm trong threads.
type ReviewSummary struct {
	Author string
	IsBot  bool
	State  string
	Body   string
}

// ReviewSnapshot là ảnh chụp trạng thái review của một PR.
type ReviewSnapshot struct {
	Decision         string
	Threads          []ReviewThread
	Reviews          []ReviewSummary
	ThreadsTruncated bool
	ReviewsTruncated bool
}

const reviewQuery = `
query($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewDecision
      reviewThreads(first: 100) {
        totalCount
        pageInfo { hasNextPage }
        nodes {
          id
          isResolved
          isOutdated
          path
          comments(first: 50) {
            pageInfo { hasNextPage }
            nodes {
              id
              author { login __typename }
              replyTo { id }
              body
              line
              originalLine
            }
          }
        }
      }
      latestReviews(first: 10) {
        pageInfo { hasNextPage }
        nodes {
          author { login __typename }
          state
          body
        }
      }
    }
  }
}`

func resolveRepo(repo string) (string, error) {
	slug, err := ghcli.ResolveRepo(repo)
	if err != nil {
		return "", fmt.Errorf("resolve repo: %w", err)
	}
	return slug, nil
}

func authOrGhError(stderr, fallback string) error {
	return fmt.Errorf("%s: %w", fallback, ghcli.AuthOrError(stderr, fallback))
}

func fetchReviewSnapshot(pr int, repo string) (ReviewSnapshot, error) {
	slug, err := resolveRepo(repo)
	if err != nil {
		return ReviewSnapshot{}, err
	}
	owner, name, _ := strings.Cut(slug, "/")
	result := ghcli.Run([]string{
		"api",
		"graphql",
		"-f",
		"query=" + reviewQuery,
		"-f",
		"owner=" + owner,
		"-f",
		"name=" + name,
		"-F",
		fmt.Sprintf("number=%d", pr),
	})
	if !result.OK {
		return ReviewSnapshot{}, authOrGhError(result.Stderr, "gh api graphql failed")
	}
	return ParseReviewSnapshotResponse(result.Stdout, pr)
}

// ParseReviewSnapshotResponse parse stdout của gh api graphql thành snapshot;
// JSON hỏng, repository/pullRequest null hay field thiếu đều trả *ghcli.Error
// thay vì snapshot dỏng — bẫy "malformed query null fabricates verdict".
func ParseReviewSnapshotResponse(stdout string, pr int) (ReviewSnapshot, error) {
	var parsed any
	if err := json.Unmarshal([]byte(stdout), &parsed); err != nil {
		return ReviewSnapshot{}, &ghcli.Error{Message: fmt.Sprintf("gh api graphql returned invalid JSON for pr=%d", pr)}
	}
	root, _ := parsed.(map[string]any)
	data, _ := root["data"].(map[string]any)
	repository, _ := data["repository"].(map[string]any)
	pullRequestValue, hasPullRequest := repository["pullRequest"]
	pullRequest, _ := pullRequestValue.(map[string]any)
	if !hasPullRequest || pullRequest == nil {
		return ReviewSnapshot{}, &ghcli.Error{Message: fmt.Sprintf("pull request #%d not found", pr)}
	}
	decision, _ := pullRequest["reviewDecision"].(string)
	snapshot := ReviewSnapshot{Decision: decision}
	threadsValue, threadsOk := pullRequest["reviewThreads"]
	threads, _ := threadsValue.(map[string]any)
	if !threadsOk || threads == nil {
		return ReviewSnapshot{}, &ghcli.Error{Message: fmt.Sprintf("GraphQL response missing reviewThreads for pr=%d", pr)}
	}
	snapshot.ThreadsTruncated = connectionTruncated(threads)
	rawThreads, _ := threads["nodes"].([]any)
	for _, node := range rawThreads {
		raw, _ := node.(map[string]any)
		if raw == nil {
			continue
		}
		if thread := parseThread(raw); thread != nil {
			snapshot.Threads = append(snapshot.Threads, *thread)
		}
	}
	reviewsValue, reviewsOk := pullRequest["latestReviews"]
	reviews, _ := reviewsValue.(map[string]any)
	if !reviewsOk || reviews == nil {
		return ReviewSnapshot{}, &ghcli.Error{Message: fmt.Sprintf("GraphQL response missing latestReviews for pr=%d", pr)}
	}
	snapshot.ReviewsTruncated = connectionTruncated(reviews)
	rawReviews, _ := reviews["nodes"].([]any)
	for _, node := range rawReviews {
		raw, _ := node.(map[string]any)
		if raw == nil {
			continue
		}
		summary := parseReviewSummary(raw)
		snapshot.Reviews = append(snapshot.Reviews, summary)
	}
	return snapshot, nil
}

func connectionTruncated(connection map[string]any) bool {
	pageInfo, _ := connection["pageInfo"].(map[string]any)
	hasNext, _ := pageInfo["hasNextPage"].(bool)
	return hasNext
}

func parseThread(raw map[string]any) *ReviewThread {
	id, idOk := raw["id"].(string)
	path, pathOk := raw["path"].(string)
	if !idOk || id == "" || !pathOk || path == "" {
		return nil
	}
	thread := &ReviewThread{ID: id, Path: path}
	if resolved, ok := raw["isResolved"].(bool); ok {
		thread.Resolved = resolved
	}
	if outdated, ok := raw["isOutdated"].(bool); ok {
		thread.Outdated = outdated
	}
	comments, _ := raw["comments"].(map[string]any)
	thread.Truncated = connectionTruncated(comments)
	rawComments, _ := comments["nodes"].([]any)
	for _, node := range rawComments {
		rawComment, _ := node.(map[string]any)
		if rawComment == nil {
			continue
		}
		if comment := parseComment(rawComment); comment != nil {
			thread.Comments = append(thread.Comments, *comment)
		}
	}
	return thread
}

func parseComment(raw map[string]any) *ThreadComment {
	id, idOk := raw["id"].(string)
	if !idOk || id == "" {
		return nil
	}
	comment := &ThreadComment{ID: id}
	authorLogin, authorIsBot := parseAuthor(raw["author"])
	comment.Author = authorLogin
	comment.IsBot = authorIsBot
	comment.Body, _ = raw["body"].(string)
	if replyTo, ok := raw["replyTo"].(map[string]any); ok {
		replyID, _ := replyTo["id"].(string)
		comment.ReplyToID = replyID
	}
	comment.Line = nodeLine(raw["line"])
	comment.OriginalLine = nodeLine(raw["originalLine"])
	return comment
}

func parseReviewSummary(raw map[string]any) ReviewSummary {
	summary := ReviewSummary{}
	summary.Author, summary.IsBot = parseAuthor(raw["author"])
	summary.State, _ = raw["state"].(string)
	summary.Body, _ = raw["body"].(string)
	return summary
}

func parseAuthor(value any) (string, bool) {
	author, _ := value.(map[string]any)
	if author == nil {
		return "", false
	}
	login, _ := author["login"].(string)
	isBot := false
	if typename, ok := author["__typename"].(string); ok {
		isBot = typename == "Bot"
	}
	return login, isBot
}

func nodeLine(value any) *int {
	number, ok := value.(float64)
	if !ok {
		return nil
	}
	line := int(number)
	return &line
}
