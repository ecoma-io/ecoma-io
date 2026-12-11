package prfindings_test

import (
	"testing"

	"ecoma.io/tools/cli/devtools/internal/prfindings"
)

func TestParseReviewCommandAcceptsPrNumberWithOptionalRepo(t *testing.T) {
	args, cmdErr := prfindings.ParseReviewCommand([]string{"34"})
	if cmdErr != nil {
		t.Fatalf("unexpected command error: %v", cmdErr)
	}
	if args.PR != 34 || args.Repo != "" {
		t.Fatalf("unexpected args: %+v", args)
	}
	args, cmdErr = prfindings.ParseReviewCommand([]string{"--repo", "ecoma-io/ecoma-io", "35"})
	if cmdErr != nil {
		t.Fatalf("unexpected command error: %v", cmdErr)
	}
	if args.PR != 35 || args.Repo != "ecoma-io/ecoma-io" {
		t.Fatalf("unexpected args: %+v", args)
	}
}

func TestParseReviewCommandRejectsMissingExtraAndInvalidTargets(t *testing.T) {
	cases := [][]string{
		{},
		{"34", "35"},
		{"abc"},
		{"0"},
		{"-34"},
	}
	for _, argv := range cases {
		_, cmdErr := prfindings.ParseReviewCommand(argv)
		if cmdErr == nil || cmdErr.ExitCode != 4 {
			t.Fatalf("expected exit-4 command error for %v, got %v", argv, cmdErr)
		}
	}
}

func TestParseReviewCommandRejectsMalformedRepoSlug(t *testing.T) {
	_, cmdErr := prfindings.ParseReviewCommand([]string{"34", "--repo", "owner only"})
	if cmdErr == nil || cmdErr.ExitCode != 4 {
		t.Fatalf("expected exit-4 command error, got %v", cmdErr)
	}
}

func TestParseReviewCommandHelpIsExitZeroWithoutMessage(t *testing.T) {
	_, cmdErr := prfindings.ParseReviewCommand([]string{"--help"})
	if cmdErr == nil || cmdErr.ExitCode != 0 || cmdErr.Message != "" {
		t.Fatalf("expected silent exit-0 help, got %v", cmdErr)
	}
}
