// Suite tích hợp chạy CLI language-policy thật qua validator.Run: kiểm tra
// mapping exit code của CLI sang lỗi của validator trên body thật.
package validator_test

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/prgate"
	"ecoma.io/tools/agent-hooks/git-guard/internal/validator"
)

func workspaceRoot(t *testing.T) string {
	t.Helper()
	root, err := filepath.Abs(filepath.Join("..", "..", "..", "..", ".."))
	if err != nil {
		t.Fatalf("resolve workspace root: %v", err)
	}
	return root
}

var probeTsx = sync.OnceValue(func() error {
	return exec.Command("pnpm", "exec", "tsx", "--version").Run()
})

func requirePnpm(t *testing.T) {
	t.Helper()
	if err := probeTsx(); err != nil {
		t.Skipf("pnpm with tsx is not usable here: %v", err)
	}
}

func TestRunPassesVietnameseAndEnglishBodies(t *testing.T) {
	requirePnpm(t)
	dir := workspaceRoot(t)
	for _, body := range []string{
		"Gate chạy trước khi mergedAt xuất hiện trong statusCheckRollup.",
		"Update the configuration defaults.",
	} {
		if err := validator.Run(dir, prgate.Request{Stdin: body}); err != nil {
			t.Fatalf("body %q: unexpected error: %v", body, err)
		}
	}
}

func TestRunFailsThirdLanguageAndEmptyBodiesWithFindings(t *testing.T) {
	requirePnpm(t)
	dir := workspaceRoot(t)
	err := validator.Run(dir, prgate.Request{Stdin: "Après le rapport de suppression du café"})
	if err == nil {
		t.Fatalf("third-language body must fail the gate")
	}
	if !strings.Contains(err.Error(), "verdict REVIEW") || !strings.Contains(err.Error(), "[pr-body]") {
		t.Fatalf("error must carry the validator findings, got: %v", err)
	}
	if err := validator.Run(dir, prgate.Request{Stdin: "   "}); err == nil ||
		!strings.Contains(err.Error(), "the pull request body is empty") {
		t.Fatalf("empty body must fail with the policy message, got: %v", err)
	}
}

func TestRunValidatesBodyFileByPath(t *testing.T) {
	requirePnpm(t)
	dir := workspaceRoot(t)
	file := filepath.Join(t.TempDir(), "pr-body.md")
	if err := os.WriteFile(file, []byte("Body mô tả merge queue và statusCheckRollup."), 0o600); err != nil {
		t.Fatalf("write fixture: %v", err)
	}
	if err := validator.Run(dir, prgate.Request{File: file}); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestRunReportsInfrastructureFailureWhenCliEmitsNoFindings(t *testing.T) {
	requirePnpm(t)
	err := validator.Run(t.TempDir(), prgate.Request{Stdin: "Après le rapport de suppression du café"})
	if err == nil {
		t.Fatalf("a project dir without the CLI installed must fail the gate")
	}
	if strings.Contains(err.Error(), "does not pass the language gate") {
		t.Fatalf("missing CLI output must not be reported as a body failure, got: %v", err)
	}
	if !strings.Contains(err.Error(), "could not run") {
		t.Fatalf("missing CLI output must surface as an infrastructure error, got: %v", err)
	}
}
