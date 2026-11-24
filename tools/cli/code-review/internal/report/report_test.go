package report_test

import (
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/config"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// discard là io.Writer bỏ mọi output của Run.
type discard struct{}

func (discard) Write(p []byte) (int, error) { return len(p), nil }

func TestExitCode(t *testing.T) {
	tests := []struct {
		name   string
		status report.Status
		want   int
	}{
		{name: "complete exits zero", status: report.StatusComplete, want: 0},
		{name: "partial-budget exits zero", status: report.StatusPartialBudget, want: 0},
		{name: "no-files exits zero", status: report.StatusNoFiles, want: 0},
		{name: "partial-failed exits one", status: report.StatusPartialFailed, want: 1},
		{name: "failed exits one", status: report.StatusFailed, want: 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := report.ExitCode(report.RunResult{Status: tt.status})
			if got != tt.want {
				t.Errorf("ExitCode(status %q) = %d, want %d", tt.status, got, tt.want)
			}
		})
	}
}

func TestRunRequiresCredentials(t *testing.T) {
	tests := []struct {
		name            string
		baseURL, apiKey string
	}{
		{name: "missing base url", baseURL: "", apiKey: "k"},
		{name: "missing api key", baseURL: "http://example.test", apiKey: ""},
		{name: "missing both", baseURL: "", apiKey: ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := config.Config{BaseURL: tt.baseURL, APIKey: tt.apiKey, Model: "m"}
			_, err := report.Run(t.Context(), cfg, discard{}, discard{})
			if err == nil || !strings.HasPrefix(err.Error(), "usage:") {
				t.Fatalf("Run() error = %v, want usage-prefixed error", err)
			}
		})
	}
}
