// Package guard ghép parser, policy git và gate pull request thành một
// verdict cho payload hook PreToolUse, kèm fallback pre-filter cho trường hợp
// hạ tầng parse hỏng.
package guard

import (
	"fmt"
	"regexp"
	"strings"
	"sync"

	"ecoma.io/tools/agent-hooks/git-guard/internal/bashparser"
	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
	"ecoma.io/tools/agent-hooks/git-guard/internal/policy"
	"ecoma.io/tools/agent-hooks/git-guard/internal/prgate"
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

// Options cấu hình phần gate ngoài git: scope repo và checker body.
type Options struct {
	// ThisRepo là slug "owner/name" của repo hiện tại; rỗng khi không resolve
	// được ⇒ mọi lệnh gh pr không ghi đè -R đều conservatively thuộc diện gate.
	ThisRepo string
	// AmbientRepo là slug từ biến môi trường GH_REPO của tiến trình hook.
	AmbientRepo string
	// ValidateBody thực hiện một Request qua CLI language-policy; nil ⇒ mọi
	// Request thành block fail-closed.
	ValidateBody func(prgate.Request) error
}

// Decision là verdict tổng cho một payload.
type Decision struct {
	Action Action
	Reason string
}

var fallbackMutationPattern = regexp.MustCompile(`(\bgit\b[^|;&]*\b(commit|push|commit-tree|update-ref|replace|filter-branch|reset|apply|am|symbolic-ref)\b)|(\bgit\b[^|;&]*\b(branch|tag)\b[^|;&]*-{1,2}[a-zA-Z]*[fM])|(\bgh\b[^|;&]*\bpr\b[^|;&]*\b(create|edit)\b)`)

// Evaluate đánh giá payload của hook PreToolUse.
//
// Hai tầng fail-closed:
//   - Policy doubt (syntax hỏng, construct opaque, payload thiếu command):
//     block trực tiếp.
//   - Infrastructure failure (parser crash): fallback pre-filter regex rẻ:
//     dòng có `git` + token mutation hoặc `gh pr create/edit` ⇒ block, còn
//     lại cho qua để không brick workflow; warning do reportFallback in ra
//     stderr.
func Evaluate(payload Payload, reportFallback func(message string), options Options) Decision {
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
	return evaluatePullRequests(outcome.Commands, options)
}

// evaluatePullRequests lập kế hoạch gate body pull request và thực hiện các
// Request qua ValidateBody; chặn thẳng thắng Request, và một Request thất bại
// đủ để block.
func evaluatePullRequests(commands []ir.SimpleCommand, options Options) Decision {
	actions := prgate.Plan(commands, options.ThisRepo, options.AmbientRepo)
	var requests []prgate.Request
	for _, action := range actions {
		if action.Block != "" {
			return Decision{Action: Block, Reason: "git-guard: " + action.Block}
		}
		if action.Check != nil {
			requests = append(requests, *action.Check)
		}
	}
	if len(requests) == 0 {
		return Decision{Action: Allow}
	}
	if options.ValidateBody == nil {
		return Decision{Action: Block, Reason: "git-guard: pull request body gate has no validator wired (fail closed)"}
	}
	results := make([]error, len(requests))
	var wg sync.WaitGroup
	for i, request := range requests {
		wg.Add(1)
		go func(index int, request prgate.Request) {
			defer wg.Done()
			results[index] = options.ValidateBody(request)
		}(i, request)
	}
	wg.Wait()
	for _, err := range results {
		if err != nil {
			return Decision{Action: Block, Reason: "git-guard: " + err.Error()}
		}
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
