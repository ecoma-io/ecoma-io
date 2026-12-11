package prfindings

import (
	"errors"

	"ecoma.io/tools/cli/devtools/internal/ghcli"
)

// ReviewArgs là tham số đã coerce của một lần adjudicate review findings.
type ReviewArgs struct {
	PR   int
	Repo string
}

// ReviewDeps inject toàn bộ IO để engine test được xác định 100%.
type ReviewDeps struct {
	FetchSnapshot func(pr int, repo string) (ReviewSnapshot, error)
	Print         func(lines ...string)
	RepoSlug      func() (string, error)
}

// RunResult là verdict chốt kèm exit-code hợp đồng.
type RunResult struct {
	ExitCode int
	Verdict  string
}

// RunReview lấy đúng một snapshot review, adjudicate và phát khối output;
// không có vòng lặp — review state thay đổi chỉ khi có push/reply mới, nên
// lệnh này luôn chạy lại bằng tay đúng lúc agent cần.
func RunReview(args ReviewArgs, deps ReviewDeps) RunResult {
	snapshot, err := deps.FetchSnapshot(args.PR, args.Repo)
	if err != nil {
		var ghErr *ghcli.Error
		if !errors.As(err, &ghErr) {
			ghErr = &ghcli.Error{Message: err.Error()}
		}
		deps.Print(RenderVerdictError(ghErr.Message, ghErr.AuthFailure)...)
		return RunResult{ExitCode: 4, Verdict: VerdictError}
	}
	verdict := ClassifyFindings(snapshot)
	deps.Print(renderLines(verdict, args, deps)...)
	return RunResult{ExitCode: verdict.ExitCode(), Verdict: verdict.Verdict}
}

func renderLines(verdict FindingsVerdict, args ReviewArgs, deps ReviewDeps) []string {
	repo := args.Repo
	if repo == "" {
		if slug, err := deps.RepoSlug(); err == nil && slug != "" {
			repo = slug
		} else {
			repo = "unknown"
		}
	}
	lines := RenderHeader(verdict, args.PR, repo)
	switch verdict.Verdict {
	case VerdictFindingsOpen:
		lines = append(lines, RenderVerdictFindingsOpen(verdict)...)
	case VerdictFindingsClear:
		lines = append(lines, RenderVerdictFindingsClear(verdict)...)
	case VerdictNoReviews:
		lines = append(lines, RenderVerdictNoReviews(verdict)...)
	}
	return lines
}
