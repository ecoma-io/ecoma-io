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

func reviewFixturePullRequest() map[string]any {
	return map[string]any{
		"reviewDecision": "CHANGES_REQUESTED",
		"reviewThreads": map[string]any{
			"totalCount": 1,
			"pageInfo":   map[string]any{"hasNextPage": false},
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
		"latestReviews": map[string]any{
			"pageInfo": map[string]any{"hasNextPage": false},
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

func TestParseReviewSnapshotResponseMapsThreadsCommentsAndReviews(t *testing.T) {
	snapshot, err := prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, reviewFixturePullRequest()), 34)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Decision != "CHANGES_REQUESTED" || snapshot.ThreadsTruncated || snapshot.ReviewsTruncated {
		t.Fatalf("unexpected snapshot header: %+v", snapshot)
	}
	if len(snapshot.Threads) != 1 {
		t.Fatalf("expected 1 thread, got %+v", snapshot.Threads)
	}
	thread := snapshot.Threads[0]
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
	if len(snapshot.Reviews) != 2 || snapshot.Reviews[0].Body != "summary finding" || snapshot.Reviews[1].Body != "" {
		t.Fatalf("unexpected reviews: %+v", snapshot.Reviews)
	}
}

func TestParseReviewSnapshotResponseFlagsTruncationFromPageInfo(t *testing.T) {
	fixture := reviewFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	threads["pageInfo"] = map[string]any{"hasNextPage": true}
	reviews := fixture["latestReviews"].(map[string]any)
	reviews["pageInfo"] = map[string]any{"hasNextPage": true}
	snapshot, err := prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if !snapshot.ThreadsTruncated || !snapshot.ReviewsTruncated {
		t.Fatalf("expected truncation flags, got %+v", snapshot)
	}
}

func TestParseReviewSnapshotResponseNullAuthorIsUnknownHuman(t *testing.T) {
	fixture := reviewFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	nodes := threads["nodes"].([]any)
	thread := nodes[0].(map[string]any)
	comments := thread["comments"].(map[string]any)
	commentNodes := comments["nodes"].([]any)
	root := commentNodes[0].(map[string]any)
	root["author"] = nil
	snapshot, err := prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.Threads[0].Comments[0].Author != "" || snapshot.Threads[0].Comments[0].IsBot {
		t.Fatalf("expected unknown human author, got %+v", snapshot.Threads[0].Comments[0])
	}
}

func TestParseReviewSnapshotResponseInvalidJSONIsGhError(t *testing.T) {
	_, err := prfindings.ParseReviewSnapshotResponse("not json", 7)
	if _, ok := errors.AsType[*ghcli.Error](err); !ok {
		t.Fatalf("expected ghcli.Error, got %v", err)
	}
}

func TestParseReviewSnapshotResponseMissingPullRequestIsNotFound(t *testing.T) {
	_, err := prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, nil), 404)
	if err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected not-found error, got %v", err)
	}
}

func TestParseReviewSnapshotResponseMissingConnectionsIsGhError(t *testing.T) {
	var ghErr *ghcli.Error
	fixture := reviewFixturePullRequest()
	delete(fixture, "reviewThreads")
	_, err := prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, fixture), 1)
	if !errors.As(err, &ghErr) {
		t.Fatalf("expected GhError for missing reviewThreads, got %v", err)
	}
	fixture = reviewFixturePullRequest()
	delete(fixture, "latestReviews")
	_, err = prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, fixture), 1)
	if !errors.As(err, &ghErr) {
		t.Fatalf("expected GhError for missing latestReviews, got %v", err)
	}
}

func TestParseReviewSnapshotResponseDropsThreadsWithoutIdOrPath(t *testing.T) {
	fixture := reviewFixturePullRequest()
	threads := fixture["reviewThreads"].(map[string]any)
	nodes := threads["nodes"].([]any)
	nodes = append(nodes, map[string]any{"id": "PRRT_2", "path": "", "comments": map[string]any{"nodes": []any{}}})
	threads["nodes"] = nodes
	snapshot, err := prfindings.ParseReviewSnapshotResponse(reviewGraphqlResponse(t, fixture), 34)
	if err != nil {
		t.Fatal(err)
	}
	if len(snapshot.Threads) != 1 {
		t.Fatalf("expected malformed thread dropped, got %+v", snapshot.Threads)
	}
}
