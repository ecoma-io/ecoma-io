package ciwatch

import (
	"errors"
	"math"
	"strings"
)

// WatchArgs là tham số đã coerce của một phiên watch; PR là số PR (pr-mode)
// hoặc id workflow run (run-mode).
type WatchArgs struct {
	PR                   int
	RunMode              bool
	Repo                 string
	IntervalSeconds      int
	TimeoutSeconds       int
	NoChecksGraceSeconds int
	Once                 bool
}

// WatchDeps inject toàn bộ IO và thời gian để loop test được xác định 100%.
type WatchDeps struct {
	FetchSnapshot func(id int, repo string) (PrSnapshot, error)
	Sleep         func(ms int64)
	Now           func() int64
	Print         func(lines ...string)
	RepoSlug      func() (string, error)
}

// WatchResult là verdict chốt kèm exit-code hợp đồng: 0 xanh/merged, 1 đỏ, 2
// chưa kết luận, 3 không áp dụng (NO_CHECKS/CLOSED), 4 lỗi tooling.
type WatchResult struct {
	ExitCode int
	Verdict  string
}

// Tên verdict phát ra, ghép cặp với exit code trong exitCodes.
const (
	VerdictCiSuccess   = "CI_SUCCESS"
	VerdictCiFail      = "CI_FAIL"
	VerdictMerged      = "MERGED"
	VerdictClosed      = "CLOSED"
	VerdictNoChecks    = "NO_CHECKS"
	VerdictTimeout     = "TIMEOUT"
	VerdictNotTerminal = "NOT_TERMINAL"
	VerdictError       = "ERROR"
)

var exitCodes = map[string]int{
	VerdictCiSuccess:   0,
	VerdictMerged:      0,
	VerdictCiFail:      1,
	VerdictTimeout:     2,
	VerdictNotTerminal: 2,
	VerdictNoChecks:    3,
	VerdictClosed:      3,
	VerdictError:       4,
}

// RunOnce lấy đúng một snapshot và phát verdict tương ứng; thiếu terminal thì
// NOT_TERMINAL thay vì tự suy diễn.
func RunOnce(args WatchArgs, deps WatchDeps) WatchResult {
	snapshot, err := deps.FetchSnapshot(args.PR, args.Repo)
	if err != nil {
		return errorToVerdict(err, deps)
	}
	verdict := ClassifyRollup(snapshot.Checks)
	deps.Print(renderHeaderLines("once", args, deps, snapshot.HeadSha)...)
	if snapshot.Truncated {
		deps.Print(renderTruncatedNote())
	}
	if result, done := lifecycleVerdict(args, snapshot); done {
		deps.Print(result.lines...)
		return result.watchResult
	}
	if verdict.Total == 0 {
		deps.Print(RenderVerdictNoChecks(0, snapshot.HeadSha)...)
		return finish(VerdictNoChecks)
	}
	if verdict.Terminal {
		return terminalResult(verdict, snapshot, args, deps)
	}
	deps.Print(RenderVerdictNotTerminal(verdict)...)
	return finish(VerdictNotTerminal)
}

// RunWatch lặp precondition → poll tới terminal/timeout, phát phase/note khi
// trạng thái đổi; mergedAt luôn được kiểm trước mọi verdict CI.
func RunWatch(args WatchArgs, deps WatchDeps) WatchResult {
	session := &watchSession{startedAt: deps.Now(), preconditionSince: deps.Now()}
	for {
		snapshot, err := deps.FetchSnapshot(args.PR, args.Repo)
		if err != nil {
			return errorToVerdict(err, deps)
		}
		if !session.headerPrinted {
			deps.Print(renderHeaderLines("watch", args, deps, snapshot.HeadSha)...)
			session.headerPrinted = true
		}
		if result, done := lifecycleVerdict(args, snapshot); done {
			deps.Print(result.lines...)
			return result.watchResult
		}
		if session.followHead(snapshot, deps.Now()) {
			deps.Print(renderHeadChanged(session.previousHead, snapshot.HeadSha))
		}
		if snapshot.Truncated && !session.truncatedAnnounced {
			deps.Print(renderTruncatedNote())
			session.truncatedAnnounced = true
		}
		verdict := ClassifyRollup(snapshot.Checks)

		if verdict.Total == 0 {
			if result := session.precondition(args, deps); result != nil {
				return *result
			}
			deps.Sleep(int64(args.IntervalSeconds) * 1000)
			continue
		}

		if result := session.progress(args, deps, verdict, snapshot); result != nil {
			return *result
		}
		deps.Sleep(int64(args.IntervalSeconds) * 1000)
	}
}

type verdictStep struct {
	lines       []string
	watchResult WatchResult
}

// lifecycleVerdict xử lý mergedAt/CLOSED trước mọi verdict CI: entry của merge
// queue biến mất cả khi merge lẫn khi bị evict, chỉ mergedAt phân biệt được.
// Run-mode không có mergedAt/CLOSED nên bỏ qua hẳn.
func lifecycleVerdict(args WatchArgs, snapshot PrSnapshot) (verdictStep, bool) {
	if args.RunMode {
		return verdictStep{}, false
	}
	if snapshot.MergedAt != nil {
		return verdictStep{RenderVerdictMerged(*snapshot.MergedAt), finish(VerdictMerged)}, true
	}
	if snapshot.State == "CLOSED" {
		return verdictStep{RenderVerdictClosed(), finish(VerdictClosed)}, true
	}
	return verdictStep{}, false
}

type watchSession struct {
	startedAt             int64
	preconditionSince     int64
	head                  string
	previousHead          string
	preconditionAnnounced bool
	pollingAnnounced      bool
	lastStateLine         string
	announcedRerun        []string
	truncatedAnnounced    bool
	headerPrinted         bool
}

// followHead trả true khi head đổi; conclusion của head cũ bị bỏ và grace
// clock của precondition khởi động lại từ mốc mới.
func (s *watchSession) followHead(snapshot PrSnapshot, now int64) bool {
	if s.head == "" {
		s.head = snapshot.HeadSha
		return false
	}
	if snapshot.HeadSha == s.head {
		return false
	}
	s.previousHead = s.head
	s.head = snapshot.HeadSha
	s.preconditionSince = now
	s.preconditionAnnounced = false
	s.pollingAnnounced = false
	s.lastStateLine = ""
	return true
}

// precondition xử lý phase chờ check đăng ký: thời gian grace tính từ lần head
// mới nhất; hết grace mà vẫn 0 check thì NO_CHECKS thay vì đọc empty là green.
func (s *watchSession) precondition(args WatchArgs, deps WatchDeps) *WatchResult {
	elapsedSeconds := int(math.Round(float64(deps.Now()-s.preconditionSince) / 1000))
	if !s.preconditionAnnounced {
		deps.Print(renderPreconditionPhase(s.head))
		s.preconditionAnnounced = true
	}
	if elapsedSeconds < args.NoChecksGraceSeconds {
		return nil
	}
	deps.Print(RenderVerdictNoChecks(elapsedSeconds, s.head)...)
	result := finish(VerdictNoChecks)
	return &result
}

// progress xử lý phase polling: verdict terminal, note rerun khi danh sách
// check rerunning đổi, state line khi số đếm đổi, và timeout tổng của phiên.
func (s *watchSession) progress(args WatchArgs, deps WatchDeps, verdict RollupVerdict, snapshot PrSnapshot) *WatchResult {
	if !s.pollingAnnounced {
		deps.Print(renderPollingPhase(verdict, s.head))
		s.pollingAnnounced = true
	}
	if verdict.Terminal {
		deps.Print(terminalVerdictLines(verdict, snapshot.Checks, s.head, snapshot.MergeQueueState, args.RunMode, args.PR)...)
		if verdict.Failed {
			result := finish(VerdictCiFail)
			return &result
		}
		result := finish(VerdictCiSuccess)
		return &result
	}
	if len(verdict.Rerunning) > 0 && changedRerun(verdict, s.announcedRerun) {
		deps.Print(RenderRerunningNote(verdict.Rerunning))
		s.announcedRerun = verdict.Rerunning
	}
	stateLine := RenderState(verdict)
	if stateLine != s.lastStateLine {
		deps.Print(stateLine)
		s.lastStateLine = stateLine
	}
	if deps.Now()-s.startedAt >= int64(args.TimeoutSeconds)*1000 {
		deps.Print(RenderVerdictTimeout(verdict, args.TimeoutSeconds)...)
		result := finish(VerdictTimeout)
		return &result
	}
	return nil
}

func terminalResult(verdict RollupVerdict, snapshot PrSnapshot, args WatchArgs, deps WatchDeps) WatchResult {
	deps.Print(terminalVerdictLines(verdict, snapshot.Checks, snapshot.HeadSha, snapshot.MergeQueueState, args.RunMode, args.PR)...)
	if verdict.Failed {
		return finish(VerdictCiFail)
	}
	return finish(VerdictCiSuccess)
}

func renderHeaderLines(mode string, args WatchArgs, deps WatchDeps, head string) []string {
	repo := args.Repo
	if repo == "" {
		repo = currentRepoSlug(deps)
	}
	return RenderHeader(mode, args.PR, args.RunMode, head, repo, args.IntervalSeconds, args.TimeoutSeconds)
}

func terminalVerdictLines(verdict RollupVerdict, checks []CheckNode, head string, mergeQueueState *string, runMode bool, runID int) []string {
	if runMode {
		if verdict.Failed {
			return RenderVerdictRunFailed(verdict, checks, head, runID)
		}
		return RenderVerdictRunCompleted(verdict, checks, head)
	}
	if verdict.Failed {
		return RenderVerdictCiFail(verdict, checks, head, mergeQueueState)
	}
	return RenderVerdictCiSuccess(verdict, checks, mergeQueueState)
}

func changedRerun(verdict RollupVerdict, announced []string) bool {
	if announced == nil {
		return true
	}
	return strings.Join(announced, ",") != strings.Join(verdict.Rerunning, ",")
}

func errorToVerdict(err error, deps WatchDeps) WatchResult {
	var snapshotErr *SnapshotError
	if !errors.As(err, &snapshotErr) {
		snapshotErr = &SnapshotError{Message: err.Error()}
	}
	deps.Print(RenderVerdictError(snapshotErr.Message, snapshotErr.AuthFailure)...)
	return finish(VerdictError)
}

func finish(verdict string) WatchResult {
	return WatchResult{ExitCode: exitCodes[verdict], Verdict: verdict}
}

func currentRepoSlug(deps WatchDeps) string {
	slug, err := deps.RepoSlug()
	if err != nil || slug == "" {
		return "unknown"
	}
	return slug
}
