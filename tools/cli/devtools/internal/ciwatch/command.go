package ciwatch

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"time"

	"ecoma.io/tools/cli/devtools/internal/ghcli"
)

var repoSlugPattern = regexp.MustCompile(`^[^/\s]+/[^/\s]+$`)

// CommandError là lỗi thoát sớm của tầng command; message in kèm prefix
// "CI-WATCH error:" trừ help (message rỗng, exit 0).
type CommandError struct {
	Message  string
	ExitCode int
}

func (e *CommandError) Error() string {
	return e.Message
}

// RunWatchCommand là tầng CLI của subcommand ci-watch: parse flag, validate
// target/--repo ở trust boundary, rồi chạy engine với deps gh thật.
func RunWatchCommand(args []string) int {
	watchArgs, cmdErr := ParseWatchCommand(args)
	if cmdErr != nil {
		if cmdErr.Message != "" {
			_, _ = fmt.Fprintf(os.Stderr, "CI-WATCH error: %s\n", cmdErr.Message)
		}
		return cmdErr.ExitCode
	}
	deps := WatchDeps{
		FetchSnapshot: func(id int, repo string) (PrSnapshot, error) {
			if watchArgs.RunMode {
				return fetchRunSnapshotJobs(id, repo)
			}
			return fetchSnapshot(id, repo)
		},
		Sleep: func(ms int64) {
			time.Sleep(time.Duration(ms) * time.Millisecond)
		},
		Now: func() int64 {
			return time.Now().UnixMilli()
		},
		Print: func(lines ...string) {
			for _, line := range lines {
				fmt.Println(line)
			}
		},
		RepoSlug: func() (string, error) {
			if watchArgs.Repo != "" {
				return watchArgs.Repo, nil
			}
			slug, err := ghcli.RepoSlug()
			if err != nil {
				return "", fmt.Errorf("resolve repo: %w", err)
			}
			return slug, nil
		},
	}
	if watchArgs.Once {
		return RunOnce(watchArgs, deps).ExitCode
	}
	return RunWatch(watchArgs, deps).ExitCode
}

// ParseWatchCommand parse argv thành WatchArgs; số ≥ 10^8 là workflow run id
// (run-mode), --run/--pr ép tường minh khi nghi ngờ.
func ParseWatchCommand(args []string) (WatchArgs, *CommandError) {
	fs := flag.NewFlagSet("ci-watch", flag.ContinueOnError)
	forceRun := fs.Bool("run", false, "force run-mode (target is a workflow run id)")
	forcePr := fs.Bool("pr", false, "force pr-mode (target is a pull request number)")
	repo := fs.String("repo", "", "owner/name slug (default: current repo via gh repo view)")
	interval := fs.String("interval", "20", "poll interval in seconds")
	timeout := fs.String("timeout", "1800", "give up watching after this many seconds")
	noChecksGrace := fs.String("no-checks-grace", "120", "seconds to allow for checks to register before NO_CHECKS")
	once := fs.Bool("once", false, "take a single snapshot instead of watching")
	fs.Usage = func() {
		_, _ = fmt.Fprint(os.Stderr, `usage:
  devtools ci-watch [--once] <pr|run> [--run] [--pr] [--repo OWNER/NAME]
                    [--interval S] [--timeout S] [--no-checks-grace S]
`)
	}
	positionals := make([]string, 0, 1)
	rest := args
	for {
		if err := fs.Parse(rest); err != nil {
			if errors.Is(err, flag.ErrHelp) {
				return WatchArgs{}, &CommandError{ExitCode: 0}
			}
			return WatchArgs{}, &CommandError{Message: err.Error(), ExitCode: 4}
		}
		remaining := fs.Args()
		if len(remaining) == 0 {
			break
		}
		positionals = append(positionals, remaining[0])
		rest = remaining[1:]
	}
	if len(positionals) != 1 {
		return WatchArgs{}, &CommandError{Message: "exactly one target (pull request number or workflow run id) is required", ExitCode: 4}
	}
	target, err := strconv.Atoi(positionals[0])
	if err != nil || target <= 0 {
		return WatchArgs{}, &CommandError{Message: fmt.Sprintf("target must be a positive integer (PR number or run id), got %q", positionals[0]), ExitCode: 4}
	}
	if *repo != "" && !repoSlugPattern.MatchString(*repo) {
		return WatchArgs{}, &CommandError{Message: fmt.Sprintf("--repo must be \"owner/name\", got %q", *repo), ExitCode: 4}
	}
	intervalSeconds, err := positiveInt(*interval, "--interval")
	if err != nil {
		return WatchArgs{}, &CommandError{Message: err.Error(), ExitCode: 4}
	}
	timeoutSeconds, err := positiveInt(*timeout, "--timeout")
	if err != nil {
		return WatchArgs{}, &CommandError{Message: err.Error(), ExitCode: 4}
	}
	graceSeconds, err := positiveInt(*noChecksGrace, "--no-checks-grace")
	if err != nil {
		return WatchArgs{}, &CommandError{Message: err.Error(), ExitCode: 4}
	}
	runMode := *forceRun && !*forcePr
	if !*forceRun {
		runMode = target >= 100_000_000
	}
	return WatchArgs{
		PR:                   target,
		RunMode:              runMode,
		Repo:                 *repo,
		IntervalSeconds:      intervalSeconds,
		TimeoutSeconds:       timeoutSeconds,
		NoChecksGraceSeconds: graceSeconds,
		Once:                 *once,
	}, nil
}

func positiveInt(value, flagName string) (int, error) {
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 {
		return 0, fmt.Errorf("%s must be a positive integer, got %q", flagName, value)
	}
	return parsed, nil
}
