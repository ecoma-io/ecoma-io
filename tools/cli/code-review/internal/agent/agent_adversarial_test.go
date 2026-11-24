package agent

import (
	"context"
	"errors"
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/llm"
)

// TestNoGraceRoundAfterRequestFailure là adversarial test cho khiếm khuyết
// grace-round: khi request đầu của nhóm fail (401, 5xx cạn retry, mạng hỏng)
// nhóm đã failed. D10 chỉ dành grace round cho hai lý do dừng — hết round
// hoặc gate budget — nên sau lỗi request không được gửi thêm request nào.
func TestNoGraceRoundAfterRequestFailure(t *testing.T) {
	fc := &fakeClient{respFor: func(_ int, _ llm.Request) (llm.Response, error) {
		return llm.Response{}, errors.New("model API error: status 401 (unauthorized)")
	}}
	rv := NewReviewer(testCfg(), fakeEngine{}, fc, newTestResolver(), newTestProgress(t))

	res, err := rv.ReviewGroups(context.Background(), [][]diff.FileDiff{{gFile("a.txt", "+x")}}, gSet(gFile("a.txt", "+x")))
	if err == nil || err.Error() != "all review groups failed" {
		t.Fatalf("err = %v, want all review groups failed", err)
	}
	if !res.Stats[0].Failed || res.GroupsFailed != 1 {
		t.Errorf("group must be failed: %+v failed=%d", res.Stats, res.GroupsFailed)
	}
	if n := fc.reqCount(); n != 1 {
		t.Fatalf("requests = %d, want exactly 1: request failure must not trigger a doomed grace-round request", n)
	}
	for _, w := range res.Warnings {
		if strings.Contains(w, "grace round failed") {
			t.Errorf("grace round ran after request failure: %q", w)
		}
	}
}
