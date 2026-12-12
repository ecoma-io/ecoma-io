// Package policy đánh giá danh sách lệnh đã parse theo chính sách git
// mutation enforcement.
//
// Thuần logic, không I/O: toàn bộ decision có thể unit-test trên IR.
// Quy tắc tổng quát: nghi ngờ ⇒ block (fail-closed).
package policy

import (
	"fmt"
	"regexp"
	"slices"
	"strings"

	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
)

// hookBypassingSubcommands là các subcommand thay đổi repo mà không chạy hook
// xác thực nào: `commit-tree` tạo commit object, `am` áp patch tạo commit
// mà không qua pre-commit, `update-ref`/`replace` đổi ref trực tiếp. Agent
// phải commit qua `git commit` để pre-commit và devtools sign-check chạy,
// nên các subcommand này bị chặn ở mọi dạng policy quan sát được (flat,
// wrapper, dynamic exec). Ref-rewrite còn hai dạng tương đương update-ref
// được gate riêng: force flag của `branch`/`tag` (forceRefRules) và dạng
// write của `symbolic-ref` (blockSymbolicRefWrite).
var hookBypassingSubcommands = map[string]bool{
	"commit-tree":   true,
	"update-ref":    true,
	"replace":       true,
	"filter-branch": true,
	"am":            true,
}

// mutationSubcommands là toàn bộ subcommand thuộc policy mutation: isolation
// đếm theo đây, và các heuristic tìm mutation trong text (wrapper, dynamic
// execution, fallback pre-filter) dùng cùng định nghĩa để không lệch nhau.
var mutationSubcommands = map[string]bool{
	"commit":        true,
	"push":          true,
	"commit-tree":   true,
	"update-ref":    true,
	"replace":       true,
	"filter-branch": true,
	"apply":         true,
	"reset":         true,
}

var mutationWordPattern = regexp.MustCompile(`\b(commit|push|commit-tree|update-ref|replace|filter-branch|reset|apply|am|symbolic-ref)\b`)

// branchTagForcePattern bắt dạng force flag xuất hiện sau từ `branch`/`tag`
// trong text của wrapper/dynamic exec, nơi không parse được argv cấu trúc;
// `-f`, `-M`, `--force`, `--forc` đều khớp, còn `--format`, `-n5` thì không.
var branchTagForcePattern = regexp.MustCompile(`\b(branch|tag)\b[^|;&]*\s-{1,2}[a-zA-Z]*[fM]`)

// forceRefRules chặn force flag rewrite ref của branch/tag — tương đương
// update-ref mà không qua hook — ở mọi quan sát được của lệnh git trực tiếp:
// long prefix `--forc` (form đầy đủ và abbreviation tường minh; `--fo`/`--for`
// là ambiguous git tự lỗi), short cluster mang `f`, và `-M` rơi vào nhánh
// unknown-letter fail-closed. Không force: `git branch new`, `git tag v1`
// chỉ tạo ref tại commit đã verify nên được phép.
var forceRefRules = map[string]shortFlagRule{
	"branch": {longPrefixes: []string{"--forc"}, dangerous: 'f', valueLetters: "bcCmu", flagLetters: "adlqvD"},
	"tag":    {longPrefixes: []string{"--forc"}, dangerous: 'f', valueLetters: "mu", flagLetters: "adelns"},
}

// inertWrappers là wrapper không đổi ngữ nghĩa thực thi, được phép đứng trước
// git mutation. Wrapper nhận tham số riêng (`timeout 30`, `flock <file>`,
// `stdbuf -o0`, `nice -n 5`) làm argv thật bắt đầu sau tham số đó mà policy
// không phân tích được, nên thuộc nhóm block qua evaluateCommand.
var inertWrappers = map[string]bool{
	"env": true, "command": true, "exec": true, "nohup": true,
	"setsid": true, "time": true,
}

type shortFlagRule struct {
	longPrefixes []string
	dangerous    byte
	valueLetters string
	flagLetters  string
}

var noVerifyShortRule = shortFlagRule{
	dangerous:    'n',
	valueLetters: "FmcCtUSu",
	flagLetters:  "qvesaipozh",
}

var shellExecRules = map[string]shortFlagRule{
	"rebase": {
		longPrefixes: []string{"--ex"},
		dangerous:    'x',
		valueLetters: "CxrsXS",
		flagLetters:  "qvnfmih",
	},
	"cherry-pick": {longPrefixes: []string{"--ex"}},
	"push":        {longPrefixes: []string{"--ex", "--receive"}},
}

var repoRedirectGlobalFlags = []string{"--git-dir", "--work-tree", "--super-prefix"}

var configReadFlags = map[string]bool{
	"--get": true, "--get-all": true, "--get-regexp": true, "--list": true,
	"-l": true, "--get-urlmatch": true,
}

// EvaluateCommand đánh giá một lệnh đơn; trả verdict block hoặc nil khi
// không vi phạm. Các phase chạy tuần tự, phase đầu vi phạm quyết định.
func EvaluateCommand(command ir.SimpleCommand) *ir.Verdict {
	argvLevel, rest := ir.SplitEnvAssignments(command.Argv)
	argv := rest
	envAssignments := append(append([]ir.EnvAssignment{}, command.EnvAssignments...), argvLevel...)
	argv0, hasArgv0 := ir.NormalizeArgv0(argv)

	for _, verdict := range []*ir.Verdict{
		blockUntrustedTokens(argv),
		blockContextSwitching(command.Argv, hasArgv0),
		blockWrapperIndirection(command.Argv, argv, hasArgv0),
		blockEnvBeforeGit(envAssignments, argv0, hasArgv0),
		blockDynamicExec(command.Argv, argv0, hasArgv0),
		blockGitMutation(argv, argv0, hasArgv0),
	} {
		if verdict != nil {
			return verdict
		}
	}
	return nil
}

func blockVerdict(reason string) *ir.Verdict {
	return &ir.Verdict{Verdict: "block", Reason: reason}
}

// containsGatedMutation là phép kiểm tra text dùng chung cho wrapper,
// indirection và dynamic exec: từ của mutation trực tiếp, hoặc cặp
// branch/tag + force flag.
func containsGatedMutation(text string) bool {
	return mutationWordPattern.MatchString(text) || branchTagForcePattern.MatchString(text)
}

// blockUntrustedTokens chặn token chứa backslash (bash collapse escape trước
// khi exec, parser giữ text thô nên argv có thể khác shell chạy thật) và
// control char (`\r` dính token, \0...). Fail-closed, chỉ với token nào chứa
// ký tự đó; message quoted có `\n` đã được parser bóc, không rơi vào đây.
func blockUntrustedTokens(argv []string) *ir.Verdict {
	for _, arg := range argv {
		if strings.Contains(arg, `\`) || ir.ContainsControlChars(arg) {
			return blockVerdict("argv contains backslash escapes or control characters that bash may interpret differently (fail closed)")
		}
	}
	return nil
}

// blockContextSwitching chặn wrapper đổi ngữ cảnh thực thi khi mục tiêu là
// git mutation: `sudo`, `xargs`, `timeout`, `flock`... nhận tham số riêng
// hoặc lấy lệnh từ stdin. Wrapper inert (env/command/exec/nohup/setsid/time)
// đã được NormalizeArgv0 bóc.
func blockContextSwitching(rawArgv []string, hasArgv0 bool) *ir.Verdict {
	if !hasArgv0 {
		return nil
	}
	stripped := ir.TokenBasename(rawArgv[0])
	if ir.IsGitBinary(stripped) || inertWrappers[stripped] {
		return nil
	}
	if !slices.ContainsFunc(rawArgv, ir.IsGitBinary) ||
		!containsGatedMutation(strings.Join(rawArgv, " ")) {
		return nil
	}
	return blockVerdict("Running git through " + stripped + " is not allowed; run git directly")
}

// blockWrapperIndirection: inert wrapper chỉ hợp lệ khi mọi token giữa nó và
// git cũng là wrapper inert (`env git commit`, `env command git push`):
// còn lại — flag của env/command/exec (`-i`, `-u VAR`, `--ignore-environment`,
// `-p`, `-c`), gán `VAR=x`, wrapper đổi ngữ cảnh (`env sudo git …`) hay token
// lạ — thay đổi môi trường hoặc ngữ cảnh chạy git mà policy không mô hình
// hoá được ⇒ block (fail-closed).
func blockWrapperIndirection(rawArgv, argv []string, hasArgv0 bool) *ir.Verdict {
	if !hasArgv0 || !inertWrappers[ir.TokenBasename(rawArgv[0])] {
		return nil
	}
	stripped := ir.TokenBasename(rawArgv[0])
	gitIdx := -1
	for i := 1; i < len(argv); i++ {
		if ir.IsGitBinary(argv[i]) {
			gitIdx = i
			break
		}
	}
	if gitIdx > 1 {
		return blockWrapperBetweenTokens(stripped, argv[1:gitIdx])
	}
	if gitIdx == -1 {
		// `env -S 'git push'`: lệnh thật nằm trọn trong một string nên không
		// có token `git` để duyệt; chỉ phát hiện được bằng heuristic text
		// (giống dynamic-exec check).
		text := strings.Join(rawArgv, " ")
		if gitWordPattern.MatchString(text) && containsGatedMutation(text) {
			return blockVerdict(stripped + " arguments hide a git mutation from inspection (fail closed); run git directly")
		}
	}
	return nil
}

func blockWrapperBetweenTokens(stripped string, between []string) *ir.Verdict {
	var overrides []string
	for _, arg := range between {
		if isEnvOverride(arg) {
			overrides = append(overrides, arg)
		}
	}
	if len(overrides) > 0 {
		return blockVerdict("env with variable overrides around git is not allowed (found: " + strings.Join(overrides, " ") + ")")
	}
	for _, arg := range between {
		if !inertWrappers[ir.TokenBasename(arg)] {
			return blockVerdict(stripped + " arguments before git are not allowed (found: " + arg + "); run git directly")
		}
	}
	return nil
}

// blockEnvBeforeGit chặn env assignment trước git mutation (PATH= đổi binary
// resolve, GIT_* đổi hành vi git).
func blockEnvBeforeGit(envAssignments []ir.EnvAssignment, argv0 string, hasArgv0 bool) *ir.Verdict {
	if len(envAssignments) == 0 || !hasArgv0 || !ir.IsGitBinary(argv0) {
		return nil
	}
	names := make([]string, len(envAssignments))
	for i, assignment := range envAssignments {
		names[i] = assignment.Name
	}
	return blockVerdict("Environment variable assignment before git is not allowed (found: " + strings.Join(names, ", ") + ")")
}

// blockDynamicExec chặn shell thực thi động (`eval`, `bash`, PowerShell,
// `cmd`, `xargs`) khi text của lệnh chứa git mutation; cmd của Windows nhận
// chuỗi lệnh qua `/c` nên cùng nhóm không thể inspect.
func blockDynamicExec(rawArgv []string, argv0 string, hasArgv0 bool) *ir.Verdict {
	if !hasArgv0 || !isDynamicExecShell(argv0) {
		return nil
	}
	text := strings.Join(rawArgv, " ")
	if gitWordPattern.MatchString(text) && containsGatedMutation(text) {
		return blockVerdict("Dynamic execution via " + argv0 + " containing a git mutation is not allowed; run git directly")
	}
	return nil
}

// blockGitMutation áp phần policy chỉ dành cho lệnh git trực tiếp: global
// flag đổi repo, -c/--config-env, config guard, subcommand hook-bypass và
// mutation flags. So sánh binary theo IsGitBinary (`git.exe`, `GIT` của
// Windows vẫn là git); subcommand giữ case-sensitive đúng như git tự nhận
// diện (`git COMMIT` không phải lệnh hợp lệ).
func blockGitMutation(argv []string, argv0 string, hasArgv0 bool) *ir.Verdict {
	if !hasArgv0 || !ir.IsGitBinary(argv0) {
		return nil
	}
	gitIdx, sub, found := ir.FindGitSubcommand(argv)
	if !found {
		// `git` mà không subcommand rõ ràng (chỉ global options / chỉ `--`):
		// không phải mutation nên bỏ qua.
		return nil
	}

	for _, arg := range argv[1:gitIdx] {
		if arg == "-c" || strings.HasPrefix(arg, "--config-env") {
			return blockVerdict(arg + " overrides git configuration and is not allowed")
		}
	}

	if sub == "config" {
		return blockProtectedConfigWrite(argv[gitIdx+1:])
	}
	if hookBypassingSubcommands[sub] {
		return blockVerdict("git " + sub + " mutates the repository without running verification hooks and is not allowed")
	}
	if rule, scoped := forceRefRules[sub]; scoped {
		if verdict := blockForceFlags(argv[gitIdx+1:], sub, rule); verdict != nil {
			return verdict
		}
	}
	if sub == "symbolic-ref" {
		if verdict := blockSymbolicRefWrite(argv[gitIdx+1:]); verdict != nil {
			return verdict
		}
	}
	if rule, scoped := shellExecRules[sub]; scoped {
		if verdict := blockShellExecFlags(argv[gitIdx+1:], rule); verdict != nil {
			return verdict
		}
	}
	if !mutationSubcommands[sub] {
		return nil
	}
	return blockMutationFlags(argv, gitIdx, sub)
}

// blockForceFlags chặn force flag của branch/tag ở mọi dạng quan sát được:
// long prefix tường minh, short cluster mang `f`, và `-M` qua nhánh
// unknown-letter fail-closed của shortFlagClusterHits.
func blockForceFlags(args []string, sub string, rule shortFlagRule) *ir.Verdict {
	for _, arg := range args {
		for _, prefix := range rule.longPrefixes {
			if strings.HasPrefix(arg, prefix) {
				return blockVerdict(arg + " force-rewrites refs of " + sub + " without running verification hooks and is not allowed")
			}
		}
		if shortFlagClusterHits(arg, rule) {
			return blockVerdict(arg + " bundles a force ref-rewrite flag of " + sub + " and is not allowed")
		}
	}
	return nil
}

// blockSymbolicRefWrite tách read/write: read là một positional duy nhất
// (kèm `-q`/`--short`), write là positional thứ hai (re-point), flag
// `-m`/`-d` hay prefix `--m`/`--d` đều chỉ có nghĩa trên write.
func blockSymbolicRefWrite(args []string) *ir.Verdict {
	positionals := 0
	writes := false
	for _, arg := range args {
		if strings.HasPrefix(arg, "-") {
			if arg == "-m" || arg == "-d" || strings.HasPrefix(arg, "--m") || strings.HasPrefix(arg, "--d") {
				writes = true
			}
			continue
		}
		positionals++
	}
	if writes || positionals > 1 {
		return blockVerdict("git symbolic-ref re-points refs without running verification hooks and is not allowed")
	}
	return nil
}

// blockProtectedConfigWrite: deny write vào key bảo vệ (exact, prefix
// `alias.`, form `key=value`); allow read. `git config <key>` là read, nhưng
// `<key>=<value>` gộp một token là write nên vẫn phải qua kiểm tra key bảo vệ.
func blockProtectedConfigWrite(args []string) *ir.Verdict {
	isRead := slices.ContainsFunc(args, configReadFlagsMapped) ||
		(len(args) <= 1 && (len(args) == 0 || !strings.Contains(args[0], "=")))
	if isRead {
		return nil
	}
	if key, hasKey := findProtectedKey(args); hasKey {
		return blockVerdict("Writing protected git config (" + key + ") is not allowed")
	}
	if _, hit := writesProtectedKey(args); hit {
		return blockVerdict("Writing protected git config (protected key) is not allowed")
	}
	return nil
}

// blockMutationFlags chặn global flag đổi repo (--git-dir/--work-tree/
// --super-prefix), --no-verify/-n và -c/--config-env quanh một mutation.
func blockMutationFlags(argv []string, gitIdx int, sub string) *ir.Verdict {
	for _, arg := range argv[1:gitIdx] {
		for _, flag := range repoRedirectGlobalFlags {
			if arg == flag || strings.HasPrefix(arg, flag+"=") {
				return blockVerdict("git global option " + arg + " is not allowed with " + sub)
			}
		}
	}
	for _, arg := range argv {
		if isNoVerifyFlag(arg, sub) {
			return blockVerdict(arg + " bypasses verification hooks and is not allowed")
		}
		if sub == "commit" && shortFlagClusterHits(arg, noVerifyShortRule) {
			return blockVerdict(arg + " bundles the -n (--no-verify) bypass and is not allowed")
		}
		if arg == "-c" || strings.HasPrefix(arg, "--config-env") {
			return blockVerdict(arg + " overrides git configuration and is not allowed")
		}
	}
	return nil
}

func isNoVerifyFlag(arg, sub string) bool {
	if arg == "-n" {
		return sub != "push"
	}
	return strings.HasPrefix(arg, "--no-v") && !strings.HasPrefix(arg, "--no-verb")
}

func shortFlagClusterHits(arg string, rule shortFlagRule) bool {
	if len(arg) < 2 || arg[0] != '-' || arg[1] == '-' {
		return false
	}
	for i := 1; i < len(arg); i++ {
		letter := arg[i]
		if letter == rule.dangerous {
			return true
		}
		if strings.IndexByte(rule.valueLetters, letter) >= 0 {
			return false
		}
		if !isShortFlagLetter(letter) {
			return false
		}
		if strings.IndexByte(rule.flagLetters, letter) < 0 {
			return true
		}
	}
	return false
}

func isShortFlagLetter(letter byte) bool {
	return letter >= 'a' && letter <= 'z' || letter >= 'A' && letter <= 'Z'
}

func blockShellExecFlags(args []string, rule shortFlagRule) *ir.Verdict {
	for _, arg := range args {
		for _, prefix := range rule.longPrefixes {
			if strings.HasPrefix(arg, prefix) {
				return blockVerdict(arg + " embeds a shell command the guard cannot inspect and is not allowed")
			}
		}
		if rule.dangerous != 0 && shortFlagClusterHits(arg, rule) {
			return blockVerdict(arg + " bundles the -" + string(rule.dangerous) + " shell-exec channel and is not allowed")
		}
	}
	return nil
}

func configReadFlagsMapped(token string) bool {
	return configReadFlags[token]
}

var envOverridePattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*=`)

func isEnvOverride(token string) bool {
	return envOverridePattern.MatchString(token)
}

var gitWordPattern = regexp.MustCompile(`\bgit\b`)

func isDynamicExecShell(argv0 string) bool {
	switch argv0 {
	case "eval", "bash", "sh", "zsh", "pwsh", "powershell", "xargs", "cmd":
		return true
	}
	return false
}

// writesProtectedKey duyệt args của `git config` ở dạng write gián tiếp
// (--add/--unset/--unset-all/--replace-all) để bắt key bảo vệ.
func writesProtectedKey(args []string) (string, bool) {
	sawFlagExpectingKey := false
	for _, arg := range args {
		if strings.HasPrefix(arg, "-") {
			sawFlagExpectingKey = arg == "--add" || arg == "--unset" ||
				arg == "--unset-all" || arg == "--replace-all"
			continue
		}
		if ir.IsProtectedConfigKey(arg) {
			return arg, true
		}
		if sawFlagExpectingKey {
			return arg, ir.IsProtectedConfigKey(arg)
		}
		sawFlagExpectingKey = false
	}
	return "", false
}

// findProtectedKey trả về key bảo vệ đầu tiên xuất hiện nguyên dạng trong
// args (dùng cho thông điệp lỗi của config guard).
func findProtectedKey(args []string) (string, bool) {
	for _, arg := range args {
		if ir.IsProtectedConfigKey(arg) {
			return arg, true
		}
	}
	return "", false
}

// EvaluateCommands áp chính sách isolation: input chứa git mutation phải là
// ĐÚNG MỘT lệnh; mọi lệnh khác cùng xuất hiện ⇒ block.
func EvaluateCommands(commands []ir.SimpleCommand) ir.Verdict {
	mutationCount := 0
	for _, command := range commands {
		_, rest := ir.SplitEnvAssignments(command.Argv)
		if _, name, found := ir.FindGitSubcommand(rest); found && mutationSubcommands[name] {
			mutationCount++
		}
	}

	if mutationCount > 1 {
		return ir.Verdict{Verdict: "block", Reason: fmt.Sprintf("Multiple git mutation operations in one command (%d); run each as a separate command", mutationCount)}
	}

	if mutationCount == 1 && len(commands) > 1 {
		return ir.Verdict{Verdict: "block", Reason: "git mutations must be run as standalone commands; combining them with other commands is not allowed"}
	}

	for _, command := range commands {
		if verdict := EvaluateCommand(command); verdict != nil {
			return *verdict
		}
	}

	return ir.Verdict{Verdict: "allow"}
}
