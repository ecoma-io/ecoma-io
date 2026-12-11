// Package prfindings lấy và adjudicate review findings của một pull request
// (threads, độ phân giải, review summary) và phát verdict chốt kèm exit-code
// hợp đồng cho agent.
package prfindings

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"regexp"
	"strconv"

	"ecoma.io/tools/cli/devtools/internal/ghcli"
)

var repoSlugPattern = regexp.MustCompile(`^[^/\s]+/[^/\s]+$`)

// CommandError là lỗi thoát sớm của tầng command; message in kèm prefix
// "PR-FINDINGS error:" trừ help (message rỗng, exit 0).
type CommandError struct {
	Message  string
	ExitCode int
}

func (e *CommandError) Error() string {
	return e.Message
}

// RunReviewCommand là tầng CLI của subcommand pr-findings: parse flag, validate
// target/--repo ở trust boundary, rồi fetch + adjudicate bằng deps gh thật.
func RunReviewCommand(args []string) int {
	reviewArgs, cmdErr := ParseReviewCommand(args)
	if cmdErr != nil {
		if cmdErr.Message != "" {
			_, _ = fmt.Fprintf(os.Stderr, "PR-FINDINGS error: %s\n", cmdErr.Message)
		}
		return cmdErr.ExitCode
	}
	deps := ReviewDeps{
		FetchSnapshot: fetchReviewSnapshot,
		Print: func(lines ...string) {
			for _, line := range lines {
				fmt.Println(line)
			}
		},
		RepoSlug: ghcli.RepoSlug,
	}
	return RunReview(reviewArgs, deps).ExitCode
}

// ParseReviewCommand parse argv thành ReviewArgs; target là số pull request.
func ParseReviewCommand(args []string) (ReviewArgs, *CommandError) {
	fs := flag.NewFlagSet("pr-findings", flag.ContinueOnError)
	repo := fs.String("repo", "", "owner/name slug (default: current repo via gh repo view)")
	fs.Usage = func() {
		_, _ = fmt.Fprint(os.Stderr, `usage:
  devtools pr-findings <pr> [--repo OWNER/NAME]
`)
	}
	positionals := make([]string, 0, 1)
	rest := args
	for {
		if err := fs.Parse(rest); err != nil {
			if errors.Is(err, flag.ErrHelp) {
				return ReviewArgs{}, &CommandError{ExitCode: 0}
			}
			return ReviewArgs{}, &CommandError{Message: err.Error(), ExitCode: 4}
		}
		remaining := fs.Args()
		if len(remaining) == 0 {
			break
		}
		positionals = append(positionals, remaining[0])
		rest = remaining[1:]
	}
	if len(positionals) != 1 {
		return ReviewArgs{}, &CommandError{Message: "exactly one target (pull request number) is required", ExitCode: 4}
	}
	target, err := strconv.Atoi(positionals[0])
	if err != nil || target <= 0 {
		return ReviewArgs{}, &CommandError{Message: fmt.Sprintf("target must be a positive integer (pull request number), got %q", positionals[0]), ExitCode: 4}
	}
	if *repo != "" && !repoSlugPattern.MatchString(*repo) {
		return ReviewArgs{}, &CommandError{Message: fmt.Sprintf("--repo must be \"owner/name\", got %q", *repo), ExitCode: 4}
	}
	return ReviewArgs{PR: target, Repo: *repo}, nil
}
