// Package validator chạy CLI language-policy (--pr-body-file) để kiểm tra
// body pull request. Toàn bộ logic ngôn ngữ (wordlist, ngưỡng REVIEW) thuộc
// về TS; Go chỉ điều phối subprocess và fail-closed khi hạ tầng hỏng.
package validator

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"time"

	"ecoma.io/tools/agent-hooks/git-guard/internal/prgate"
)

// Timeout chặn trường hợp tsx treo: phải thấp hơn timeout của hook trong
// settings.json (60s) để stderr của validator kịp về tay agent.
const timeout = 45 * time.Second

// Run kiểm tra một body bằng CLI language-policy. Body inline (Stdin) được
// pipe vào stdin qua mode "-", body theo File được CLI tự đọc. Exit 0 là
// cho qua; exit 1 kèm dòng "[pr-body]" trên stderr/stdout là verdict không
// phải ALLOW hay body rỗng (trả lỗi kèm nguyên văn findings); exit 1 không
// kèm dòng đó nghĩa là CLI không chạy tới (thiếu tsx...) nên tính là lỗi hạ
// tầng; các exit khác, timeout hay không spawn được binary đều trả lỗi hạ
// tầng — caller phải chặn fail-closed.
func Run(projectDir string, request prgate.Request) error {
	path := request.File
	stdin := ""
	if path == "" {
		path = "-"
		stdin = request.Stdin
	}

	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	// #nosec G204 -- Why: argv[0] là "pnpm" cố định, path body đến từ argv đã
	// parse của payload hook (nội dung do model điều khiển nhưng không bao giờ
	// được thực thi như một binary). Safety: exec trực tiếp không qua shell,
	// path không ghép vào command string. Scope: một call site duy nhất của
	// package.
	cmd := exec.CommandContext(ctx, "pnpm", "exec", "tsx",
		"tools/cli/language-policy/index.ts", "--pr-body-file", path)
	cmd.Dir = projectDir
	cmd.WaitDelay = 5 * time.Second
	if stdin != "" {
		cmd.Stdin = strings.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr

	err := cmd.Run()
	if err == nil {
		return nil
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) && exitErr.ExitCode() == 1 {
		if findings := trimmedOutput(stderr.String(), stdout.String()); strings.Contains(findings, "[pr-body]") {
			return fmt.Errorf(
				"the pull request body does not pass the language gate (owner: language-policy --pr-body-file; enforced in CI by the \"Check pull request body language\" step of .github/workflows/_ci-validation.yaml).\n%sRewrite the flagged text in Vietnamese (English is also allowed; an empty body is not), then rerun",
				findings,
			)
		}
	}
	detail := strings.TrimSpace(stderr.String())
	if detail == "" {
		detail = err.Error()
	}
	return fmt.Errorf(
		"the language gate validator could not run — failing closed: %s\nPreflight manually before creating: pnpm exec tsx tools/cli/language-policy/index.ts --pr-body-file <path>",
		detail,
	)
}

// trimmedOutput ghép stderr và stdout đã trim thành khối findings gọn.
func trimmedOutput(parts ...string) string {
	var kept []string
	for _, part := range parts {
		if trimmed := strings.TrimSpace(part); trimmed != "" {
			kept = append(kept, trimmed)
		}
	}
	if len(kept) == 0 {
		return ""
	}
	return strings.Join(kept, "\n") + "\n"
}
