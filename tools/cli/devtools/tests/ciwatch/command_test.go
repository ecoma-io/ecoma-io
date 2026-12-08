package ciwatch_test

import (
	"testing"

	"ecoma.io/tools/cli/devtools/internal/ciwatch"
)

func mustParse(t *testing.T, args ...string) ciwatch.WatchArgs {
	t.Helper()
	watchArgs, cmdErr := ciwatch.ParseWatchCommand(args)
	if cmdErr != nil {
		t.Fatalf("expected successful parse of %v, got exit %d: %s", args, cmdErr.ExitCode, cmdErr.Message)
	}
	return watchArgs
}

func mustReject(t *testing.T, args ...string) *ciwatch.CommandError {
	t.Helper()
	_, cmdErr := ciwatch.ParseWatchCommand(args)
	if cmdErr == nil {
		t.Fatalf("expected rejection of %v", args)
	}
	return cmdErr
}

func TestParseWatchCommandAppliesDefaultsForBarePrTarget(t *testing.T) {
	watchArgs := mustParse(t, "518")
	if watchArgs.PR != 518 || watchArgs.RunMode || watchArgs.Once || watchArgs.Repo != "" {
		t.Fatalf("unexpected args: %+v", watchArgs)
	}
	if watchArgs.IntervalSeconds != 20 || watchArgs.TimeoutSeconds != 1800 || watchArgs.NoChecksGraceSeconds != 120 {
		t.Fatalf("unexpected budgets: %+v", watchArgs)
	}
}

func TestParseWatchCommandAutoDetectsRunModeAtHundredMillionThreshold(t *testing.T) {
	if watchArgs := mustParse(t, "99999999"); watchArgs.RunMode {
		t.Fatalf("target below threshold must stay pr-mode: %+v", watchArgs)
	}
	if watchArgs := mustParse(t, "100000000"); !watchArgs.RunMode {
		t.Fatalf("target at threshold must switch to run-mode: %+v", watchArgs)
	}
}

func TestParseWatchCommandExplicitRunFlagForcesRunMode(t *testing.T) {
	if watchArgs := mustParse(t, "--run", "42"); !watchArgs.RunMode {
		t.Fatalf("expected forced run-mode, got %+v", watchArgs)
	}
}

func TestParseWatchCommandPrFlagAloneLeavesAutoDetectionInCharge(t *testing.T) {
	if watchArgs := mustParse(t, "--pr", "42"); watchArgs.RunMode {
		t.Fatalf("expected pr-mode below threshold, got %+v", watchArgs)
	}
	if watchArgs := mustParse(t, "--pr", "100000000"); !watchArgs.RunMode {
		t.Fatalf("pr flag alone must not override auto detection, got %+v", watchArgs)
	}
}

func TestParseWatchCommandPrFlagWinsWhenBothForcesAreSet(t *testing.T) {
	if watchArgs := mustParse(t, "--run", "--pr", "100000000"); watchArgs.RunMode {
		t.Fatalf("both forces must resolve to pr-mode, got %+v", watchArgs)
	}
}

func TestParseWatchCommandParsesOnceAndRepoFlags(t *testing.T) {
	watchArgs := mustParse(t, "--once", "--repo", "ecoma-io/ecoma", "7")
	if !watchArgs.Once || watchArgs.Repo != "ecoma-io/ecoma" || watchArgs.PR != 7 {
		t.Fatalf("unexpected args: %+v", watchArgs)
	}
}

func TestParseWatchCommandRejectsNonIntegerTarget(t *testing.T) {
	cmdErr := mustReject(t, "abc")
	if cmdErr.ExitCode != 4 || cmdErr.Message != `target must be a positive integer (PR number or run id), got "abc"` {
		t.Fatalf("unexpected error: %+v", cmdErr)
	}
}

func TestParseWatchCommandRejectsZeroAndNegativeTargets(t *testing.T) {
	for _, target := range []string{"0", "-5"} {
		if cmdErr := mustReject(t, target); cmdErr.ExitCode != 4 {
			t.Fatalf("expected exit 4 for %q, got %+v", target, cmdErr)
		}
	}
}

func TestParseWatchCommandRequiresExactlyOneTarget(t *testing.T) {
	if cmdErr := mustReject(t); cmdErr.ExitCode != 4 || cmdErr.Message != "exactly one target (pull request number or workflow run id) is required" {
		t.Fatalf("unexpected error: %+v", cmdErr)
	}
	if cmdErr := mustReject(t, "1", "2"); cmdErr.ExitCode != 4 {
		t.Fatalf("expected exit 4 for two targets, got %+v", cmdErr)
	}
}

func TestParseWatchCommandRejectsMalformedRepoSlug(t *testing.T) {
	for _, slug := range []string{"owneronly", "owner/name/extra", "owner space/name"} {
		cmdErr := mustReject(t, "--repo", slug, "5")
		if cmdErr.ExitCode != 4 || cmdErr.Message != `--repo must be "owner/name", got "`+slug+`"` {
			t.Fatalf("unexpected error for %q: %+v", slug, cmdErr)
		}
	}
}

func TestParseWatchCommandRejectsNonPositiveBudgetFlags(t *testing.T) {
	if cmdErr := mustReject(t, "--interval", "0", "5"); cmdErr.ExitCode != 4 || cmdErr.Message != `--interval must be a positive integer, got "0"` {
		t.Fatalf("unexpected interval error: %+v", cmdErr)
	}
	if cmdErr := mustReject(t, "--timeout", "-1", "5"); cmdErr.ExitCode != 4 {
		t.Fatalf("expected exit 4 for negative timeout, got %+v", cmdErr)
	}
	if cmdErr := mustReject(t, "--no-checks-grace", "abc", "5"); cmdErr.ExitCode != 4 {
		t.Fatalf("expected exit 4 for non-integer grace, got %+v", cmdErr)
	}
}

func TestParseWatchCommandHelpIsASuccessfulEmptyExit(t *testing.T) {
	_, cmdErr := ciwatch.ParseWatchCommand([]string{"-h"})
	if cmdErr == nil || cmdErr.ExitCode != 0 || cmdErr.Message != "" {
		t.Fatalf("expected help exit 0 with empty message, got %+v", cmdErr)
	}
}

func TestParseWatchCommandAcceptsFlagsPlacedAfterTheTarget(t *testing.T) {
	watchArgs := mustParse(t, "8", "--repo", "ecoma-io/ecoma-io", "--timeout", "1500")
	if watchArgs.PR != 8 || watchArgs.Repo != "ecoma-io/ecoma-io" || watchArgs.TimeoutSeconds != 1500 {
		t.Fatalf("interspersed flags must still parse: %+v", watchArgs)
	}
	if watchArgs := mustParse(t, "--once", "8", "--interval", "30"); !watchArgs.Once || watchArgs.IntervalSeconds != 30 {
		t.Fatalf("mixed placement must parse: %+v", watchArgs)
	}
}

func TestRunWatchCommandReturnsValidationExitWithoutReachingGh(t *testing.T) {
	if exit := ciwatch.RunWatchCommand([]string{"not-a-number"}); exit != 4 {
		t.Fatalf("expected exit 4, got %d", exit)
	}
	if exit := ciwatch.RunWatchCommand([]string{"--repo", "bad", "5"}); exit != 4 {
		t.Fatalf("expected exit 4, got %d", exit)
	}
}
