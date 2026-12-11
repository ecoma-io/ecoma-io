package prfindings_test

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ghcli"
	"ecoma.io/tools/cli/devtools/internal/prfindings"
)

func reviewGraphqlResponse(t *testing.T, pullRequest map[string]any) string {
	t.Helper()
	payload, err := json.Marshal(map[string]any{"data": map[string]any{"repository": map[string]any{"pullRequest": pullRequest}}})
	if err != nil {
		t.Fatal(err)
	}
	return string(payload)
}

func threadsFixturePullRequest() map[string]any {
	return map[string]any{
		"reviewDecision": "CHANGES_REQUESTED",
		"reviewThreads": map[string]any{
			"totalCount": 1,
			"pageInfo":   map[string]any{"hasNextPage": false, "endCursor": ""},
			"nodes": []any{
				map[string]any{
					"id":         "PRRT_1",
					"isResolved": false,
					"isOutdated": false,
					"path":       "commitlint.config.ts",
					"comments": map[string]any{
						"pageInfo": map[string]any{"hasNextPage": false},
						"nodes": []any{
							map[string]any{
								"id":           "RC_1",
								"author":       map[string]any{"login": "github-advanced-security", "__typename": "Bot"},
								"replyTo":      nil,
								"body":         "## ecoma-code-review / Code defect\n\nfinding body",
								"line":         nil,
								"originalLine": 12,
							},
							map[string]any{
								"id":           "RC_2",
								"author":       map[string]any{"login": "johnitvn", "__typename": "User"},
								"replyTo":      map[string]any{"id": "RC_1"},
								"body":         "addressed in follow-up",
								"line":         13,
								"originalLine": nil,
							},
						},
					},
				},
			},
		},
	}
}

func reviewsFixturePullRequest() map[string]any {
	return map[string]any{
		"latestReviews": map[string]any{
			"pageInfo": map[string]any{"hasNextPage": false, "endCursor": ""},
			"nodes": []any{
				map[string]any{
					"author": map[string]any{"login": "johnitvn", "__typename": "User"},
					"state":  "CHANGES_REQUESTED",
					"body":   "summary finding",
				},
				map[string]any{
					"author": map[string]any{"login": "github-advanced-security", "__typename": "Bot"},
					"state":  "COMMENTED",
					"body":   "",
				},
			},
		},
	}
}

func TestParseReviewThreadsPageMapsThreadsCommentsAndDecision(t *testing.T) {
	page, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, threadsFixturePullRequest()), 34)
	if err != nil {
		t.Fatal(err)
	}
	if page.Decision != "CHANGES_REQUESTED" || page.TotalCount != 1 || page.HasNext || page.EndCursor != "" {
		t.Fatalf("unexpected page header: %+v", page)
	}
	if len(page.Threads) != 1 {
		t.Fatalf("expected 1 thread, got %+v", page.Threads)
	}
	thread := page.Threads[0]
	if thread.ID != "PRRT_1" || thread.Path != "commitlint.config.ts" || thread.Resolved || thread.Outdated {
		t.Fatalf("unexpected thread: %+v", thread)
	}
	if len(thread.Comments) != 2 {
		t.Fatalf("expected 2 comments, got %+v", thread.Comments)
	}
	root := thread.Comments[0]
	if root.Author != "github-advanced-security" || !root.IsBot || root.ReplyToID != "" {
		t.Fatalf("unexpected root comment: %+v", root)
	}
	if root.Line != nil || root.OriginalLine == nil || *root.OriginalLine != 12 {
		t.Fatalf("unexpected root lines: %+v", root)
	}
	reply := thread.Comments[1]
	if reply.Author != "johnitvn" || reply.IsBot || reply.ReplyToID != "RC_1" || reply.Line == nil || *reply.Line != 13 {
		t.Fatalf("unexpected reply comment: %+v", reply)
	}
}

func TestParseReviewThreadsPageExtractsCursorForNextPage(t *testing.T) {
	fixture := threadsFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	threads["pageInfo"] = map[string]any{"hasNextPage": true, "endCursor": "CURSOR_1"}
	page, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if !page.HasNext || page.EndCursor != "CURSOR_1" {
		t.Fatalf("expected next-page cursor, got %+v", page)
	}
}

func TestParseReviewThreadsPageFlagsCommentTruncation(t *testing.T) {
	fixture := threadsFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	thread := threads["nodes"].([]any)[0].(map[string]any)
	comments := thread["comments"].(map[string]any)
	comments["pageInfo"] = map[string]any{"hasNextPage": true}
	page, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if !page.Threads[0].Truncated {
		t.Fatalf("expected thread comment truncation flag, got %+v", page.Threads[0])
	}
}

func TestParseReviewThreadsPageNullAuthorIsUnknownHuman(t *testing.T) {
	fixture := threadsFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	thread := threads["nodes"].([]any)[0].(map[string]any)
	comments := thread["comments"].(map[string]any)
	commentNodes := comments["nodes"].([]any)
	commentNodes[0].(map[string]any)["author"] = nil
	page, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if page.Threads[0].Comments[0].Author != "" || page.Threads[0].Comments[0].IsBot {
		t.Fatalf("expected unknown human author, got %+v", page.Threads[0].Comments[0])
	}
}

func TestParseReviewThreadsPageInvalidJSONIsGhError(t *testing.T) {
	_, err := prfindings.ParseReviewThreadsPage("not json", 7)
	if _, ok := errors.AsType[*ghcli.Error](err); !ok {
		t.Fatalf("expected ghcli.Error, got %v", err)
	}
}

func TestParseReviewThreadsPageMissingPullRequestIsNotFound(t *testing.T) {
	_, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, nil), 404)
	if err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected not-found error, got %v", err)
	}
}

func TestParseReviewThreadsPageMissingConnectionIsGhError(t *testing.T) {
	fixture := threadsFixturePullRequest()
	delete(fixture, "reviewThreads")
	_, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, fixture), 1)
	if _, ok := errors.AsType[*ghcli.Error](err); !ok {
		t.Fatalf("expected ghcli.Error for missing reviewThreads, got %v", err)
	}
}

func TestParseReviewThreadsPageDropsThreadsWithoutIdOrPath(t *testing.T) {
	fixture := threadsFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	nodes := threads["nodes"].([]any)
	nodes = append(nodes, map[string]any{"id": "PRRT_2", "path": "", "comments": map[string]any{"nodes": []any{}}})
	threads["nodes"] = nodes
	page, err := prfindings.ParseReviewThreadsPage(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if len(page.Threads) != 1 {
		t.Fatalf("expected malformed thread dropped, got %+v", page.Threads)
	}
}

func TestParseLatestReviewsPageMapsReviewsAndCursor(t *testing.T) {
	page, err := prfindings.ParseLatestReviewsPage(reviewGraphqlResponse(t, reviewsFixturePullRequest()), 34)
	if err != nil {
		t.Fatal(err)
	}
	if page.HasNext || page.EndCursor != "" {
		t.Fatalf("unexpected page header: %+v", page)
	}
	if len(page.Reviews) != 2 || page.Reviews[0].Body != "summary finding" || page.Reviews[1].Body != "" {
		t.Fatalf("unexpected reviews: %+v", page.Reviews)
	}
	if page.Reviews[1].Author != "github-advanced-security" || !page.Reviews[1].IsBot || page.Reviews[1].State != "COMMENTED" {
		t.Fatalf("unexpected bot review: %+v", page.Reviews[1])
	}
	fixture := reviewsFixturePullRequest()
	reviews := fixture["latestReviews"].(map[string]any)
	reviews["pageInfo"] = map[string]any{"hasNextPage": true, "endCursor": "REVIEW_CURSOR"}
	page, err = prfindings.ParseLatestReviewsPage(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if !page.HasNext || page.EndCursor != "REVIEW_CURSOR" {
		t.Fatalf("expected next-page cursor, got %+v", page)
	}
}

func TestParseLatestReviewsPageMissingConnectionIsGhError(t *testing.T) {
	fixture := reviewsFixturePullRequest()
	delete(fixture, "latestReviews")
	_, err := prfindings.ParseLatestReviewsPage(reviewGraphqlResponse(t, fixture), 1)
	if _, ok := errors.AsType[*ghcli.Error](err); !ok {
		t.Fatalf("expected ghcli.Error for missing latestReviews, got %v", err)
	}
}

func TestCollectThreadsWalksEveryPage(t *testing.T) {
	pages := []prfindings.ThreadsPage{
		{
			Decision:   "REVIEW_REQUIRED",
			TotalCount: 3,
			Threads: []prfindings.ReviewThread{
				{ID: "PRRT_1", Path: "a.go"},
				{ID: "PRRT_2", Path: "b.go"},
			},
			HasNext:   true,
			EndCursor: "CURSOR_1",
		},
		{
			Decision:   "REVIEW_REQUIRED",
			TotalCount: 3,
			Threads: []prfindings.ReviewThread{
				{ID: "PRRT_3", Path: "c.go"},
			},
		},
	}
	var seenCursors []string
	threads, decision, err := prfindings.CollectThreads(func(after string) (prfindings.ThreadsPage, error) {
		seenCursors = append(seenCursors, after)
		return pages[len(seenCursors)-1], nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if decision != "REVIEW_REQUIRED" {
		t.Fatalf("expected decision from first page, got %q", decision)
	}
	if len(threads) != 3 || threads[2].ID != "PRRT_3" {
		t.Fatalf("expected merged threads across pages, got %+v", threads)
	}
	if len(seenCursors) != 2 || seenCursors[0] != "" || seenCursors[1] != "CURSOR_1" {
		t.Fatalf("unexpected cursors: %v", seenCursors)
	}
}

func TestCollectThreadsFailsClosedOnCountMismatch(t *testing.T) {
	_, _, err := prfindings.CollectThreads(func(_ string) (prfindings.ThreadsPage, error) {
		return prfindings.ThreadsPage{Decision: "REVIEW_REQUIRED", TotalCount: 2, Threads: []prfindings.ReviewThread{{ID: "PRRT_1", Path: "a.go"}}}, nil
	})
	var ghErr *ghcli.Error
	if !errors.As(err, &ghErr) || !strings.Contains(ghErr.Message, "totalCount is 2") {
		t.Fatalf("expected count-mismatch error, got %v", err)
	}
}

func TestCollectThreadsFailsOnStalledCursor(t *testing.T) {
	var ghErr *ghcli.Error
	_, _, err := prfindings.CollectThreads(func(_ string) (prfindings.ThreadsPage, error) {
		return prfindings.ThreadsPage{HasNext: true}, nil
	})
	if !errors.As(err, &ghErr) {
		t.Fatalf("expected empty-cursor error, got %v", err)
	}
	calls := 0
	_, _, err = prfindings.CollectThreads(func(_ string) (prfindings.ThreadsPage, error) {
		calls++
		return prfindings.ThreadsPage{HasNext: true, EndCursor: "SAME"}, nil
	})
	if !errors.As(err, &ghErr) || calls != 2 {
		t.Fatalf("expected stalled-cursor error after two calls, got %v (calls=%d)", err, calls)
	}
}

func TestCollectReviewsWalksEveryPage(t *testing.T) {
	pages := []prfindings.ReviewsPage{
		{
			Reviews:   []prfindings.ReviewSummary{{Author: "alice", State: "CHANGES_REQUESTED", Body: "first"}},
			HasNext:   true,
			EndCursor: "RC_1",
		},
		{
			Reviews: []prfindings.ReviewSummary{{Author: "bob", State: "COMMENTED"}},
		},
	}
	var seenCursors []string
	reviews, err := prfindings.CollectReviews(func(after string) (prfindings.ReviewsPage, error) {
		seenCursors = append(seenCursors, after)
		return pages[len(seenCursors)-1], nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(reviews) != 2 || reviews[1].Author != "bob" {
		t.Fatalf("expected merged reviews across pages, got %+v", reviews)
	}
	if len(seenCursors) != 2 || seenCursors[0] != "" || seenCursors[1] != "RC_1" {
		t.Fatalf("unexpected cursors: %v", seenCursors)
	}
}
