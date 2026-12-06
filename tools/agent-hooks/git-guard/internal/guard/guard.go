// Package guard ghép parser và policy thành một verdict cho payload hook
// PreToolUse, kèm fallback pre-filter cho trường hợp hạ tầng parse hỏng.
package guard

import (
	"fmt"
	"regexp"
	"strings"

	"ecoma.io/tools/agent-hooks/git-guard/internal/bashparser"
	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
	"ecoma.io/tools/agent-hooks/git-guard/internal/policy"
)

// Action 'allow' hoặc 'block'.
type Action string

// Verdict action của guard.
const (
	Allow Action = "allow"
	Block Action = "block"
)

// Payload là subset payload hook (Claude Code / OpenCode) mà guard cần.
type Payload struct {
	ToolInput map[string]any `json:"tool_input"`
}

// Decision là verdict tổng cho một payload.
type Decision struct {
	Action Action
	Reason string
}

var fallbackMutationPattern = regexp.MustCompile(`\bgit\b[^|;&]*\b(commit|push|commit-tree|update-ref|replace)\b`)

// Evaluate đánh giá payload của hook PreToolUse.
//
// Hai tầng fail-closed:
//   - Policy doubt (syntax hỏng, construct opaque, payload thiếu command):
//     block trực tiếp.
//   - Infrastructure failure (parser crash): fallback pre-filter regex rẻ:
//     dòng có `git` + token mutation ⇒ block, còn lại cho qua để không brick
//     workflow; warning do reportFallback in ra stderr.
func Evaluate(payload Payload, reportFallback func(message string)) Decision {
	command, ok := payload.ToolInput["command"].(string)
	if !ok || strings.TrimSpace(command) == "" {
		return Decision{Action: Block, Reason: "git-guard: shell tool payload has no command to inspect (fail closed)"}
	}

	outcome := bashparser.Parse(command)
	switch outcome.Status {
	case ir.OutcomeOK:
	case ir.OutcomeCrash:
		return FallbackVerdict(command, outcome.Reason, reportFallback)
	case ir.OutcomeError:
		return Decision{Action: Block, Reason: fmt.Sprintf("git-guard: unparseable command — %s (fail closed)", outcome.Reason)}
	case ir.OutcomeOpaque:
		return Decision{Action: Block, Reason: fmt.Sprintf("git-guard: command uses a construct that cannot be verified — %s (fail closed)", outcome.Reason)}
	}

	verdict := policy.EvaluateCommands(outcome.Commands)
	if verdict.Verdict == "block" {
		return Decision{Action: Block, Reason: "git-guard: " + verdict.Reason}
	}
	return Decision{Action: Allow}
}

// FallbackVerdict là verdict khi hạ tầng parse thất bại: regex pre-filter rẻ
// giữ cửa với git mutation, còn lại cho qua để không brick workflow vì lỗi
// tool.
func FallbackVerdict(command, cause string, report func(message string)) Decision {
	report(fmt.Sprintf("git-guard: WARNING parse infrastructure failed (%s); using fallback pre-filter", cause))
	if fallbackMutationPattern.MatchString(command) {
		return Decision{Action: Block, Reason: "git-guard: git mutation detected by fallback pre-filter after parser failure (fail closed)"}
	}
	return Decision{Action: Allow}
}
