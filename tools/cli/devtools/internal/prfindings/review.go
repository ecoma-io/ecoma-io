package prfindings

// Tên verdict phát ra, ghép cặp với exit code trong ExitCode.
const (
	VerdictFindingsOpen  = "FINDINGS_OPEN"
	VerdictFindingsClear = "FINDINGS_CLEAR"
	VerdictNoReviews     = "NO_REVIEWS"
	VerdictError         = "ERROR"
)

// FindingsVerdict là kết quả adjudication một snapshot: thread nào còn mở,
// verdict chốt, và các cờ dữ liệu render cần.
type FindingsVerdict struct {
	Verdict          string
	Threads          []ReviewThread
	OpenThreads      []ReviewThread
	ResolvedCount    int
	TotalThreads     int
	Decision         string
	ReviewsWithBody  []ReviewSummary
	ThreadsTruncated bool
	ReviewsTruncated bool
}

// ExitCode là hợp đồng thoát: 1 còn việc phải làm, 0 sạch, 3 chưa có review
// nào (thiếu review KHÔNG phải sạch), 4 lỗi tooling.
func (v FindingsVerdict) ExitCode() int {
	switch v.Verdict {
	case VerdictFindingsOpen:
		return 1
	case VerdictFindingsClear:
		return 0
	case VerdictNoReviews:
		return 3
	default:
		return 4
	}
}

// ClassifyFindings adjudicate snapshot: OPEN khi còn thread chưa resolve hoặc
// decision đòi thay đổi (body review có thể chứa finding không có thread);
// CLEAN khi mọi thread đã resolve; NO_REVIEWS khi chưa có review nào — thiếu
// review chưa bao giờ là verdict sạch.
func ClassifyFindings(snapshot ReviewSnapshot) FindingsVerdict {
	verdict := FindingsVerdict{
		Threads:          snapshot.Threads,
		TotalThreads:     len(snapshot.Threads),
		Decision:         snapshot.Decision,
		ThreadsTruncated: snapshot.ThreadsTruncated,
		ReviewsTruncated: snapshot.ReviewsTruncated,
	}
	for _, thread := range snapshot.Threads {
		if thread.Resolved {
			verdict.ResolvedCount++
			continue
		}
		verdict.OpenThreads = append(verdict.OpenThreads, thread)
	}
	for _, review := range snapshot.Reviews {
		if review.Body != "" {
			verdict.ReviewsWithBody = append(verdict.ReviewsWithBody, review)
		}
	}
	switch {
	case len(verdict.OpenThreads) > 0 || snapshot.Decision == "CHANGES_REQUESTED":
		verdict.Verdict = VerdictFindingsOpen
	case verdict.TotalThreads == 0 && len(snapshot.Reviews) == 0:
		verdict.Verdict = VerdictNoReviews
	default:
		verdict.Verdict = VerdictFindingsClear
	}
	return verdict
}
