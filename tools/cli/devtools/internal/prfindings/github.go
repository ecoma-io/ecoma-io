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

// ReviewSnapshot là ảnh chụp trạng thái review của một PR, đã quét hết mọi
// trang của cả hai connection.
type ReviewSnapshot struct {
	Decision string
	Threads  []ReviewThread
	Reviews  []ReviewSummary
}

const threadsQuery = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewDecision
      reviewThreads(first: 100, after: $after) {
        totalCount
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          isResolved
          isOutdated
          path
          comments(first: 100) {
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
    }
  }
}`

const reviewsQuery = `
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      latestReviews(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          author { login __typename }
          state
          body
        }
      }
    }
  }
}`

// ThreadsPage là một trang của connection reviewThreads: threads đã parse,
// totalCount toàn cục của connection và cursor sang trang kế tiếp.
type ThreadsPage struct {
	Decision   string
	TotalCount int
	Threads    []ReviewThread
	HasNext    bool
	EndCursor  string
}

// ReviewsPage là một trang của connection latestReviews kèm cursor sang trang
// kế tiếp.
type ReviewsPage struct {
	Reviews   []ReviewSummary
	HasNext   bool
	EndCursor string
}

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
	threads, decision, err := CollectThreads(func(after string) (ThreadsPage, error) {
		result := ghcli.Run(graphqlArgs(threadsQuery, owner, name, pr, after))
		if !result.OK {
			return ThreadsPage{}, authOrGhError(result.Stderr, "gh api graphql failed")
		}
		return ParseReviewThreadsPage(result.Stdout, pr)
	})
	if err != nil {
		return ReviewSnapshot{}, err
	}
	reviews, err := CollectReviews(func(after string) (ReviewsPage, error) {
		result := ghcli.Run(graphqlArgs(reviewsQuery, owner, name, pr, after))
		if !result.OK {
			return ReviewsPage{}, authOrGhError(result.Stderr, "gh api graphql failed")
		}
		return ParseLatestReviewsPage(result.Stdout, pr)
	})
	if err != nil {
		return ReviewSnapshot{}, err
	}
	return ReviewSnapshot{Decision: decision, Threads: threads, Reviews: reviews}, nil
}

func graphqlArgs(query, owner, name string, pr int, after string) []string {
	args := []string{
		"api",
		"graphql",
		"-f",
		"query=" + query,
		"-f",
		"owner=" + owner,
		"-f",
		"name=" + name,
		"-F",
		fmt.Sprintf("number=%d", pr),
	}
	if after != "" {
		args = append(args, "-f", "after="+after)
	}
	return args
}

// CollectThreads gọi fetch theo cursor cho tới khi connection kết thúc, gộp
// mọi trang threads; decision lấy từ trang đầu. Fail-closed: mismatch giữa
// số thread gộp được và totalCount, hay cursor không advance, đều trả
// *ghcli.Error thay vì verdict thiếu finding.
func CollectThreads(fetch func(after string) (ThreadsPage, error)) ([]ReviewThread, string, error) {
	var all []ReviewThread
	var decision string
	var totalCount int
	first := true
	after := ""
	for {
		page, err := fetch(after)
		if err != nil {
			return nil, "", err
		}
		if first {
			decision = page.Decision
			first = false
		}
		all = append(all, page.Threads...)
		totalCount = page.TotalCount
		if !page.HasNext {
			break
		}
		if page.EndCursor == "" || page.EndCursor == after {
			return nil, "", &ghcli.Error{Message: "reviewThreads pagination returned hasNextPage without a new endCursor"}
		}
		after = page.EndCursor
	}
	if len(all) != totalCount {
		return nil, "", &ghcli.Error{Message: fmt.Sprintf("reviewThreads pagination collected %d threads but totalCount is %d — the connection changed mid-read or a node was malformed; rerun the command", len(all), totalCount)}
	}
	return all, decision, nil
}

// CollectReviews gọi fetch theo cursor cho tới khi connection kết thúc và gộp
// mọi trang review summary; cursor không advance trả *ghcli.Error.
func CollectReviews(fetch func(after string) (ReviewsPage, error)) ([]ReviewSummary, error) {
	var all []ReviewSummary
	after := ""
	for {
		page, err := fetch(after)
		if err != nil {
			return nil, err
		}
		all = append(all, page.Reviews...)
		if !page.HasNext {
			return all, nil
		}
		if page.EndCursor == "" || page.EndCursor == after {
			return nil, &ghcli.Error{Message: "latestReviews pagination returned hasNextPage without a new endCursor"}
		}
		after = page.EndCursor
	}
}

// ParseReviewThreadsPage parse stdout của một lần gh api graphql (threadsQuery)
// thành một trang threads; JSON hỏng, pullRequest null hay field thiếu đều trả
// *ghcli.Error thay vì trang dỏng — bẫy "malformed query null fabricates verdict".
func ParseReviewThreadsPage(stdout string, pr int) (ThreadsPage, error) {
	pullRequest, err := decodePullRequest(stdout, pr)
	if err != nil {
		return ThreadsPage{}, err
	}
	connection, ok := pullRequest["reviewThreads"].(map[string]any)
	if !ok || connection == nil {
		return ThreadsPage{}, &ghcli.Error{Message: fmt.Sprintf("GraphQL response missing reviewThreads for pr=%d", pr)}
	}
	page := ThreadsPage{}
	page.Decision, _ = pullRequest["reviewDecision"].(string)
	if total, ok := connection["totalCount"].(float64); ok {
		page.TotalCount = int(total)
	}
	pageInfo, _ := connection["pageInfo"].(map[string]any)
	page.HasNext, _ = pageInfo["hasNextPage"].(bool)
	page.EndCursor, _ = pageInfo["endCursor"].(string)
	rawThreads, _ := connection["nodes"].([]any)
	for _, node := range rawThreads {
		raw, _ := node.(map[string]any)
		if raw == nil {
			continue
		}
		if thread := parseThread(raw); thread != nil {
			page.Threads = append(page.Threads, *thread)
		}
	}
	return page, nil
}

// ParseLatestReviewsPage parse stdout của một lần gh api graphql (reviewsQuery)
// thành một trang review summary; lỗi decode trả *ghcli.Error như
// ParseReviewThreadsPage.
func ParseLatestReviewsPage(stdout string, pr int) (ReviewsPage, error) {
	pullRequest, err := decodePullRequest(stdout, pr)
	if err != nil {
		return ReviewsPage{}, err
	}
	connection, ok := pullRequest["latestReviews"].(map[string]any)
	if !ok || connection == nil {
		return ReviewsPage{}, &ghcli.Error{Message: fmt.Sprintf("GraphQL response missing latestReviews for pr=%d", pr)}
	}
	page := ReviewsPage{}
	pageInfo, _ := connection["pageInfo"].(map[string]any)
	page.HasNext, _ = pageInfo["hasNextPage"].(bool)
	page.EndCursor, _ = pageInfo["endCursor"].(string)
	rawReviews, _ := connection["nodes"].([]any)
	for _, node := range rawReviews {
		raw, _ := node.(map[string]any)
		if raw == nil {
			continue
		}
		page.Reviews = append(page.Reviews, parseReviewSummary(raw))
	}
	return page, nil
}

func decodePullRequest(stdout string, pr int) (map[string]any, error) {
	var parsed any
	if err := json.Unmarshal([]byte(stdout), &parsed); err != nil {
		return nil, &ghcli.Error{Message: fmt.Sprintf("gh api graphql returned invalid JSON for pr=%d", pr)}
	}
	root, _ := parsed.(map[string]any)
	data, _ := root["data"].(map[string]any)
	repository, _ := data["repository"].(map[string]any)
	pullRequestValue, hasPullRequest := repository["pullRequest"]
	pullRequest, _ := pullRequestValue.(map[string]any)
	if !hasPullRequest || pullRequest == nil {
		return nil, &ghcli.Error{Message: fmt.Sprintf("pull request #%d not found", pr)}
	}
	return pullRequest, nil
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
