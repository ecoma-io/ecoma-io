package prfindings_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ghcli"
	"ecoma.io/tools/cli/devtools/internal/prfindings"
)

func TestRunReviewPrintsHeaderEvidenceAndVerdictThenExitsByVerdict(t *testing.T) {
	var printed []string
	deps := prfindings.ReviewDeps{
		FetchSnapshot: func(pr int, repo string) (prfindings.ReviewSnapshot, error) {
			if pr != 35 || repo != "" {
				t.Fatalf("unexpected fetch args: pr=%d repo=%q", pr, repo)
			}
			return prfindings.ReviewSnapshot{
				Threads: []prfindings.ReviewThread{openThread("o")},
			}, nil
		},
		Print: func(lines ...string) {
			printed = append(printed, lines...)
		},
		RepoSlug: func() (string, error) {
			return "ecoma-io/ecoma-io", nil
		},
	}
	result := prfindings.RunReview(prfindings.ReviewArgs{PR: 35}, deps)
	if result.ExitCode != 1 || result.Verdict != prfindings.VerdictFindingsOpen {
		t.Fatalf("unexpected result: %+v", result)
	}
	joined := strings.Join(printed, "\n")
	for _, fragment := range []string{
		"PR-FINDINGS pr=35 repo=ecoma-io/ecoma-io",
		"THREAD thread=o",
		"QUOTED thread=o n=0 finding",
		"VERDICT FINDINGS_OPEN",
	} {
		if !strings.Contains(joined, fragment) {
			t.Fatalf("missing %q in output: %v", fragment, printed)
		}
	}
}

func TestRunReviewUsesRepoSlugFallbackWhenRepoFlagEmpty(t *testing.T) {
	deps := prfindings.ReviewDeps{
		FetchSnapshot: func(_ int, _ string) (prfindings.ReviewSnapshot, error) {
			return prfindings.ReviewSnapshot{}, nil
		},
		Print: func(_ ...string) {},
		RepoSlug: func() (string, error) {
			return "o/fallback", nil
		},
	}
	var printed []string
	deps.Print = func(lines ...string) {
		printed = append(printed, lines...)
	}
	prfindings.RunReview(prfindings.ReviewArgs{PR: 1, Repo: ""}, deps)
	if !strings.Contains(printed[0], "repo=o/fallback") {
		t.Fatalf("expected fallback slug in header, got %v", printed)
	}
}

func TestRunReviewErrorIsVerdictErrorWithAuthPointer(t *testing.T) {
	var printed []string
	deps := prfindings.ReviewDeps{
		FetchSnapshot: func(_ int, _ string) (prfindings.ReviewSnapshot, error) {
			return prfindings.ReviewSnapshot{}, &ghcli.Error{Message: "gh: authentication required", AuthFailure: true}
		},
		Print: func(lines ...string) {
			printed = append(printed, lines...)
		},
		RepoSlug: func() (string, error) {
			return "o/r", nil
		},
	}
	result := prfindings.RunReview(prfindings.ReviewArgs{PR: 1}, deps)
	if result.ExitCode != 4 || result.Verdict != prfindings.VerdictError {
		t.Fatalf("unexpected result: %+v", result)
	}
	joined := strings.Join(printed, "\n")
	if !strings.Contains(joined, "VERDICT ERROR") || !strings.Contains(joined, "gh-auth-device-login") {
		t.Fatalf("unexpected error output: %v", printed)
	}
}

func TestRunReviewWrapsForeignErrorAsVerdictError(t *testing.T) {
	deps := prfindings.ReviewDeps{
		FetchSnapshot: func(_ int, _ string) (prfindings.ReviewSnapshot, error) {
			return prfindings.ReviewSnapshot{}, foreignError{}
		},
		Print:    func(_ ...string) {},
		RepoSlug: func() (string, error) { return "o/r", nil },
	}
	result := prfindings.RunReview(prfindings.ReviewArgs{PR: 1}, deps)
	if result.ExitCode != 4 || result.Verdict != prfindings.VerdictError {
		t.Fatalf("unexpected result: %+v", result)
	}
}

type foreignError struct{}

func (foreignError) Error() string { return "foreign failure" }
