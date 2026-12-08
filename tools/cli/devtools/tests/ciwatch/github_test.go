package ciwatch_test

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ciwatch"
)

func graphqlResponse(t *testing.T, pullRequest map[string]any) string {
	t.Helper()
	payload, err := json.Marshal(map[string]any{"data": map[string]any{"repository": map[string]any{"pullRequest": pullRequest}}})
	if err != nil {
		t.Fatal(err)
	}
	return string(payload)
}

func graphqlChecks(t *testing.T, snapshot ciwatch.PrSnapshot, want []ciwatch.CheckNode) {
	t.Helper()
	if len(snapshot.Checks) != len(want) {
		t.Fatalf("expected %d checks, got %+v", len(want), snapshot.Checks)
	}
	for i, node := range want {
		got := snapshot.Checks[i]
		if got.Name != node.Name || got.Status != node.Status || !sameConclusion(got.Conclusion, node.Conclusion) {
			t.Fatalf("check %d: expected %+v, got %+v", i, node, got)
		}
	}
}

func sameConclusion(got, want *string) bool {
	if got == nil || want == nil {
		return got == nil && want == nil
	}
	return *got == *want
}

func TestParseSnapshotResponseNormalizesCheckRunAndStatusContextNodes(t *testing.T) {
	stdout := graphqlResponse(t, map[string]any{
		"headRefOid": "abc123def456",
		"state":      "OPEN",
		"mergedAt":   nil,
		"mergeQueueEntry": map[string]any{
			"state": "QUEUED",
		},
		"statusCheckRollup": map[string]any{
			"contexts": map[string]any{
				"nodes": []any{
					map[string]any{"__typename": "CheckRun", "name": "ci/lint", "status": "COMPLETED", "conclusion": "FAILURE"},
					map[string]any{"__typename": "StatusContext", "context": "codecov", "state": "PENDING"},
				},
			},
		},
	})
	snapshot, err := ciwatch.ParseSnapshotResponse(stdout, 1)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.HeadSha != "abc123def456" || snapshot.State != "OPEN" || snapshot.MergedAt != nil {
		t.Fatalf("unexpected snapshot header fields: %+v", snapshot)
	}
	if snapshot.MergeQueueState == nil || *snapshot.MergeQueueState != "QUEUED" {
		t.Fatalf("expected mergeQueueState QUEUED, got %+v", snapshot.MergeQueueState)
	}
	if snapshot.Truncated {
		t.Fatal("expected truncated=false")
	}
	graphqlChecks(t, snapshot, []ciwatch.CheckNode{
		{Name: "ci/lint", Status: "COMPLETED", Conclusion: new("FAILURE")},
		{Name: "codecov", Status: "PENDING"},
	})
}

func TestParseSnapshotResponseFlagsTruncationAtFirstHundredCap(t *testing.T) {
	nodes := make([]any, 100)
	for i := range nodes {
		nodes[i] = map[string]any{
			"__typename": "CheckRun",
			"name":       fmt.Sprintf("check-%d", i),
			"status":     "COMPLETED",
			"conclusion": "SUCCESS",
		}
	}
	snapshot, err := ciwatch.ParseSnapshotResponse(graphqlResponse(t, map[string]any{
		"headRefOid":        "a",
		"state":             "OPEN",
		"mergedAt":          nil,
		"statusCheckRollup": map[string]any{"contexts": map[string]any{"nodes": nodes}},
	}), 1)
	if err != nil {
		t.Fatal(err)
	}
	if !snapshot.Truncated {
		t.Fatal("expected truncated=true at exactly 100 nodes")
	}
	if snapshot.MergeQueueState != nil {
		t.Fatalf("expected nil mergeQueueState, got %v", *snapshot.MergeQueueState)
	}
}

func TestParseSnapshotResponseInvalidJSONIsSnapshotError(t *testing.T) {
	_, err := ciwatch.ParseSnapshotResponse("not json", 7)
	if _, ok := errors.AsType[*ciwatch.SnapshotError](err); !ok {
		t.Fatalf("expected SnapshotError, got %v", err)
	}
}

func TestParseSnapshotResponseMissingPullRequestIsNotFound(t *testing.T) {
	stdout := graphqlResponse(t, nil)
	_, err := ciwatch.ParseSnapshotResponse(stdout, 404)
	if err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("expected not-found error, got %v", err)
	}
}

func TestParseSnapshotResponseMissingHeadRefOidOrState(t *testing.T) {
	stdout := graphqlResponse(t, map[string]any{
		"mergedAt":          nil,
		"statusCheckRollup": map[string]any{"nodes": []any{}},
	})
	_, err := ciwatch.ParseSnapshotResponse(stdout, 1)
	if err == nil || !strings.Contains(err.Error(), "headRefOid/state") {
		t.Fatalf("expected headRefOid/state error, got %v", err)
	}
}

func TestParseSnapshotResponseKeepsStringMergedAtOnly(t *testing.T) {
	stdout := graphqlResponse(t, map[string]any{
		"headRefOid":        "a",
		"state":             "MERGED",
		"mergedAt":          "2026-12-02T00:00:00Z",
		"statusCheckRollup": map[string]any{"nodes": []any{}},
	})
	snapshot, err := ciwatch.ParseSnapshotResponse(stdout, 1)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.MergedAt == nil || *snapshot.MergedAt != "2026-12-02T00:00:00Z" {
		t.Fatalf("expected mergedAt kept, got %+v", snapshot.MergedAt)
	}
}

func TestParseRunResponseMapsRestRunIntoRunModeSnapshot(t *testing.T) {
	stdout := `{"id":1,"head_sha":"abcd1234","status":"in_progress","conclusion":null,"jobs_url":"https://api.github.com/repos/o/r/actions/runs/1/jobs"}`
	snapshot, err := ciwatch.ParseRunResponse(stdout, 1)
	if err != nil {
		t.Fatal(err)
	}
	if snapshot.HeadSha != "abcd1234" || snapshot.State != "OPEN" || snapshot.MergedAt != nil || snapshot.MergeQueueState != nil {
		t.Fatalf("unexpected snapshot: %+v", snapshot)
	}
	if len(snapshot.Checks) != 0 || snapshot.Truncated {
		t.Fatalf("expected empty checks and no truncation, got %+v", snapshot)
	}
}

func TestParseRunResponseInvalidJSONIsSnapshotError(t *testing.T) {
	_, err := ciwatch.ParseRunResponse("not json", 1)
	if _, ok := errors.AsType[*ciwatch.SnapshotError](err); !ok {
		t.Fatalf("expected SnapshotError, got %v", err)
	}
}

func TestParseRunResponseNullRunIsNotFound(t *testing.T) {
	_, err := ciwatch.ParseRunResponse("null", 1)
	if _, ok := errors.AsType[*ciwatch.SnapshotError](err); !ok {
		t.Fatalf("expected SnapshotError, got %v", err)
	}
}

func TestParseRunResponseMissingFields(t *testing.T) {
	var snapshotErr *ciwatch.SnapshotError
	_, err := ciwatch.ParseRunResponse(`{"status":"completed","jobs_url":"u"}`, 1)
	if !errors.As(err, &snapshotErr) {
		t.Fatalf("expected SnapshotError for missing head_sha, got %v", err)
	}
	_, err = ciwatch.ParseRunResponse(`{"head_sha":"abcd1234","status":"completed"}`, 1)
	if !errors.As(err, &snapshotErr) {
		t.Fatalf("expected SnapshotError for missing jobs_url, got %v", err)
	}
}

func TestParseJobsResponseMapsRestJobsToUppercaseCheckNodes(t *testing.T) {
	stdout := `{"jobs":[
		{"name":"analysis","status":"completed","conclusion":"success"},
		{"name":"conformance","status":"in_progress","conclusion":null},
		{"name":"cancelled-sibling","status":"completed","conclusion":"cancelled"},
		{"name":"skipped-path-filter","status":"completed","conclusion":"skipped"}
	]}`
	checks := ciwatch.ParseJobsResponse(stdout)
	want := []ciwatch.CheckNode{
		{Name: "analysis", Status: "COMPLETED", Conclusion: new("SUCCESS")},
		{Name: "conformance", Status: "IN_PROGRESS"},
		{Name: "cancelled-sibling", Status: "COMPLETED", Conclusion: new("CANCELLED")},
		{Name: "skipped-path-filter", Status: "COMPLETED", Conclusion: new("SKIPPED")},
	}
	if len(checks) != len(want) {
		t.Fatalf("expected %d checks, got %+v", len(want), checks)
	}
	for i, node := range want {
		got := checks[i]
		if got.Name != node.Name || got.Status != node.Status || !sameConclusion(got.Conclusion, node.Conclusion) {
			t.Fatalf("check %d: expected %+v, got %+v", i, node, got)
		}
	}
}

func TestParseJobsResponseInvalidJSONReturnsNilInsteadOfThrowing(t *testing.T) {
	if checks := ciwatch.ParseJobsResponse("not json"); checks != nil {
		t.Fatalf("expected nil, got %+v", checks)
	}
}

func TestParseJobsResponseCutsAtFirstHundredCap(t *testing.T) {
	jobs := make([]map[string]any, 105)
	for i := range jobs {
		jobs[i] = map[string]any{"name": fmt.Sprintf("job-%d", i), "status": "completed", "conclusion": "success"}
	}
	payload, err := json.Marshal(map[string]any{"jobs": jobs})
	if err != nil {
		t.Fatal(err)
	}
	checks := ciwatch.ParseJobsResponse(string(payload))
	if len(checks) != 100 {
		t.Fatalf("expected 100 checks, got %d", len(checks))
	}
}

func TestParseJobsResponseDropsJobsWithoutName(t *testing.T) {
	checks := ciwatch.ParseJobsResponse(`{"jobs":[{"status":"completed","conclusion":"success"}]}`)
	if len(checks) != 0 {
		t.Fatalf("expected no fabricated entries, got %+v", checks)
	}
}
