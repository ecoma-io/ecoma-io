// Suite đối chiếu end-to-end parser → policy cho các dạng lệnh git thường
// gặp, trừ các điểm lệch đã ghi rõ (line-continuation được mvdan fold đúng
// như bash nên không còn fail-closed).
package policy_test

import (
	"testing"

	"ecoma.io/tools/agent-hooks/git-guard/internal/bashparser"
	"ecoma.io/tools/agent-hooks/git-guard/internal/ir"
	"ecoma.io/tools/agent-hooks/git-guard/internal/policy"
)

func verdict(t *testing.T, command string) string {
	t.Helper()
	outcome := bashparser.Parse(command)
	if outcome.Status != ir.OutcomeOK {
		return "block"
	}
	return policy.EvaluateCommands(outcome.Commands).Verdict
}

func expectVerdict(t *testing.T, command, want string) {
	t.Helper()
	if got := verdict(t, command); got != want {
		t.Fatalf("command %q: verdict = %q, want %q", command, got, want)
	}
}

func TestAllowsStandaloneCommitAndPush(t *testing.T) {
	expectVerdict(t, `git commit -m "msg"`, "allow")
	expectVerdict(t, "git push origin main", "allow")
}

func TestAllowsGitGlobalOptionsBeforeSubcommands(t *testing.T) {
	expectVerdict(t, "git -C sub commit -m x", "allow")
	expectVerdict(t, "git --paginate log", "allow")
}

func TestAllowsShellMetacharactersInsideQuotedCommitMessages(t *testing.T) {
	expectVerdict(t, `git commit -m "a && b; c | d"`, "allow")
	expectVerdict(t, `git commit --message="x; y" -q`, "allow")
}

func TestAllowsMultilineCommandsWithContinuation(t *testing.T) {
	expectVerdict(t, "git commit -m \"line1\nline2\"", "allow")
}

func TestAllowsTabInsideQuotedCommitMessages(t *testing.T) {
	expectVerdict(t, "git commit -m \"feat:\tscope\"", "allow")
}

func TestAllowsUnrelatedReadOnlyGitOperations(t *testing.T) {
	expectVerdict(t, "git status", "allow")
	expectVerdict(t, "git add file.txt", "allow")
}

func TestAllowsEnvCommandPrefixWithoutAssignment(t *testing.T) {
	expectVerdict(t, "env git commit -m x", "allow")
	expectVerdict(t, "/usr/bin/git commit -m x", "allow")
}

func TestAllowsGitConfigRead(t *testing.T) {
	expectVerdict(t, "git config --get commit.gpgsign", "allow")
}

func TestAllowsPushDryRun(t *testing.T) {
	expectVerdict(t, "git push -n origin main", "allow")
}

func TestAllowsNonGitTyposSilently(t *testing.T) {
	expectVerdict(t, "git cmommit -m x", "allow")
}

func TestBlocksChainedCommandsWithAndOrSemicolon(t *testing.T) {
	expectVerdict(t, "git add . && git commit -m x", "block")
	expectVerdict(t, "git commit -m x || echo f", "block")
	expectVerdict(t, "git status; git push", "block")
}

func TestAllowsChainedCommandsWithoutMutations(t *testing.T) {
	expectVerdict(t, "cd /tmp && go build .", "allow")
	expectVerdict(t, "echo a && echo b", "allow")
	expectVerdict(t, "echo a; echo b", "allow")
	expectVerdict(t, "true || echo fallback", "allow")
	expectVerdict(t, "git status && git add .", "allow")
	expectVerdict(t, "git log | head -1 && echo done", "allow")
	expectVerdict(t, "git status 2>&1 && echo done", "allow")
}

func TestAllowsMutationsOnlyAsStandaloneAcrossAllChainOperators(t *testing.T) {
	expectVerdict(t, "git add . && git commit -m x", "block")
	expectVerdict(t, "git commit -m x || echo f", "block")
	expectVerdict(t, "git status; git push", "block")
	expectVerdict(t, "git commit -m x; git push", "block")
	expectVerdict(t, "git push | wc -l && echo done", "block")
	expectVerdict(t, "VAR=x git push", "block")
}

func TestAllowsWindowsGitExeFormsUnderTheSamePolicy(t *testing.T) {
	expectVerdict(t, "git.exe commit -m x", "allow")
	expectVerdict(t, "git.exe push origin main", "allow")
	expectVerdict(t, `git.exe -C C:/repo push origin main`, "allow")
	expectVerdict(t, `"C:/Program Files/Git/bin/git.exe" commit -m x`, "allow")
}

func TestBlocksWindowsGitExePolicyViolations(t *testing.T) {
	expectVerdict(t, "git.exe commit --no-verify -m x", "block")
	expectVerdict(t, "git.exe commit -qn -m x", "block")
	expectVerdict(t, "git add . && git.exe push", "block")
	expectVerdict(t, "git.exe push | tee /tmp/log", "block")
	expectVerdict(t, "git.exe commit-tree HEAD", "block")
	expectVerdict(t, "GIT.EXE update-ref refs/heads/main abc", "block")
	expectVerdict(t, "git.exe -c core.hooksPath=/tmp/h commit -m x", "block")
	expectVerdict(t, "git.exe config alias.rt update-ref", "block")
}

func TestBlocksCaseFoldedGitBinaryWithMutations(t *testing.T) {
	expectVerdict(t, "GIT_DIR=/tmp/.git GIT push", "block")
	expectVerdict(t, "env.exe GIT_DIR=/tmp/.git git push", "block")
}

func TestAllowsAndBlocksExeWrappersLikeTheirPlainForms(t *testing.T) {
	expectVerdict(t, "env.exe git commit -m x", "allow")
	expectVerdict(t, "timeout.exe 30 git push", "block")
}

func TestBlocksWindowsShellsExecutingCommandsContainingMutations(t *testing.T) {
	expectVerdict(t, `cmd /c "git push"`, "block")
	expectVerdict(t, `cmd //c "git commit --no-verify"`, "block")
	expectVerdict(t, "cmd.exe /c git push", "block")
	expectVerdict(t, `bash.exe -c "git push"`, "block")
	expectVerdict(t, `powershell.exe -Command "git commit --no-verify"`, "block")
}

func TestAllowsWindowsShellFormsWithoutGitMutations(t *testing.T) {
	expectVerdict(t, "cmd /c dir", "allow")
	expectVerdict(t, "powershell -File commit.ps1", "allow")
}

func TestBlocksBackslashWindowsPathsFailClosed(t *testing.T) {
	expectVerdict(t, `git -C C:\repo status`, "block")
	expectVerdict(t, `git -C "C:\repo" status`, "block")
}

func TestAllowsForwardSlashWindowsPaths(t *testing.T) {
	expectVerdict(t, "git -C C:/repo status", "allow")
}

func TestBlocksPipelinesContainingAMutation(t *testing.T) {
	expectVerdict(t, "git push | wc -l", "block")
	expectVerdict(t, "git commit -m x | tee /tmp/f", "block")
	expectVerdict(t, "echo x | git commit-tree HEAD", "block")
}

func TestAllowsReadOnlyPipelinesAndDupStreamRedirects(t *testing.T) {
	expectVerdict(t, "git log | wc -l", "allow")
	expectVerdict(t, "git log | grep main | tail -1", "allow")
	expectVerdict(t, "pnpm exec tsx tools/cli/knowledge/index.ts graph 2>&1 | head -60", "allow")
	expectVerdict(t, "git status 2>&1", "allow")
}

func TestBlocksCommandSubstitutionAndSubshells(t *testing.T) {
	expectVerdict(t, "echo $(git commit -m x)", "block")
	expectVerdict(t, "(git commit -m x)", "block")
	expectVerdict(t, `git commit -m "$(date)"`, "block")
}

func TestBlocksBackgroundExecution(t *testing.T) {
	expectVerdict(t, "git commit -m x &", "block")
}

func TestBlocksNoVerifyAndShortNOnCommit(t *testing.T) {
	expectVerdict(t, "git commit --no-verify -m x", "block")
	expectVerdict(t, "git commit -n -m x", "block")
}

func TestBlocksNoVerifyUniquePrefixAbbreviations(t *testing.T) {
	expectVerdict(t, "git commit --no-veri -m x", "block")
	expectVerdict(t, "git commit --no-verif -m x", "block")
	expectVerdict(t, "git push --no-veri --dry-run origin", "block")
}

func TestBlocksAmbiguousNoVerifyPrefixesFailClosed(t *testing.T) {
	expectVerdict(t, "git commit --no-v -m x", "block")
	expectVerdict(t, "git commit --no-ver -m x", "block")
}

func TestAllowsVerboseNegationSharingTheNoVPrefix(t *testing.T) {
	expectVerdict(t, "git commit --no-verbose --dry-run -m x", "allow")
	expectVerdict(t, "git commit --no-verb --dry-run -m x", "allow")
}

func TestBlocksShortFlagClustersCarryingNoVerify(t *testing.T) {
	expectVerdict(t, "git commit -qn -m x", "block")
	expectVerdict(t, "git commit -nq -m x", "block")
	expectVerdict(t, "git commit -azn -m x", "block")
}

func TestAllowsShortFlagsAndGluedValuesWithoutTheNoVerifyFlag(t *testing.T) {
	expectVerdict(t, "git commit -q -m x", "allow")
	expectVerdict(t, "git commit -uno --dry-run -m x", "allow")
	expectVerdict(t, "git commit -mmonday -m x", "allow")
	expectVerdict(t, "git push -qn origin main", "allow")
}

func TestBlocksRebaseExecShellChannelForms(t *testing.T) {
	expectVerdict(t, "git rebase --exec 'make test' main", "block")
	expectVerdict(t, "git rebase --exec='make test' main", "block")
	expectVerdict(t, "git rebase --exe 'make test' main", "block")
	expectVerdict(t, "git rebase -x 'make test' main", "block")
	expectVerdict(t, "git rebase -x'make test' main", "block")
	expectVerdict(t, "git rebase -ix main", "block")
}

func TestAllowsRebaseFormsWithoutTheExecChannel(t *testing.T) {
	expectVerdict(t, "git rebase main", "allow")
	expectVerdict(t, "git rebase -i main", "allow")
	expectVerdict(t, "git rebase -n main", "allow")
}

func TestBlocksCherryPickLongExecButKeepsRecordOriginShortX(t *testing.T) {
	expectVerdict(t, "git cherry-pick --exec 'make test' main", "block")
	expectVerdict(t, "git cherry-pick --exec=x main", "block")
	expectVerdict(t, "git cherry-pick --exe main", "block")
	expectVerdict(t, "git cherry-pick -x HEAD~1", "allow")
}

func TestBlocksPushRemoteReceivePackExecChannel(t *testing.T) {
	expectVerdict(t, "git push --exec /usr/bin/git-receive-pack origin main", "block")
	expectVerdict(t, "git push --receive-pack=/usr/bin/git-receive-pack origin main", "block")
}

func TestBlocksFilterBranchHistoryRewrites(t *testing.T) {
	expectVerdict(t, "git filter-branch --tree-filter 'rm -f x' HEAD", "block")
	expectVerdict(t, "sudo git filter-branch --tree-filter 'rm -f x' HEAD", "block")
	expectVerdict(t, `bash -c "git filter-branch --tree-filter 'rm -f x' HEAD"`, "block")
}

func TestBlocksConfigOverrides(t *testing.T) {
	expectVerdict(t, "git -c core.hooksPath=/tmp/h commit -m x", "block")
	expectVerdict(t, "git --config-env=core.hooksPath=V commit", "block")
}

func TestBlocksGitEnvironmentAssignments(t *testing.T) {
	expectVerdict(t, "GIT_DIR=/tmp/.git git push", "block")
	expectVerdict(t, "GIT_CONFIG_COUNT=1 git commit -m x", "block")
}

func TestBlocksWrappersOtherThanEnvAroundGitMutations(t *testing.T) {
	expectVerdict(t, "sudo git push", "block")
	expectVerdict(t, "wsl git push", "block")
}

func TestKeepsSubcommandMatchingCaseSensitiveLikeGit(t *testing.T) {
	expectVerdict(t, "git.exe COMMIT -m x", "allow")
}

func TestAllowsPatchAndIndexMutationsStandaloneOnly(t *testing.T) {
	expectVerdict(t, "git apply patches/0001.patch", "allow")
	expectVerdict(t, "git apply --cached 0001.patch", "allow")
	expectVerdict(t, "git reset --hard HEAD~1", "allow")
	expectVerdict(t, "git reset HEAD~1", "allow")
	expectVerdict(t, "git add . && git apply 0001.patch", "block")
	expectVerdict(t, "git apply 0001.patch && git commit -m x", "block")
	expectVerdict(t, "git status && git reset --hard HEAD~1", "block")
	expectVerdict(t, "git reset --hard HEAD~1 | tee /tmp/log", "block")
}

func TestBlocksAmAsHookBypassingCommitPath(t *testing.T) {
	expectVerdict(t, "git am 0001.patch", "block")
	expectVerdict(t, "git am -3 0001.patch", "block")
	expectVerdict(t, `bash -c "git am 0001.patch"`, "block")
	expectVerdict(t, "sudo git am 0001.patch", "block")
}

func TestBlocksForceBranchAndTagRefRewrites(t *testing.T) {
	expectVerdict(t, "git branch -f main abc123", "block")
	expectVerdict(t, "git branch --force main abc123", "block")
	expectVerdict(t, "git branch --forc main abc123", "block")
	expectVerdict(t, "git branch -M main other", "block")
	expectVerdict(t, "git branch -fm other main", "block")
	expectVerdict(t, "git tag -f v1 abc123", "block")
	expectVerdict(t, "git tag -af v1 -m x", "block")
	expectVerdict(t, "git tag --force v1 abc123", "block")
	expectVerdict(t, "sudo git branch -f main abc123", "block")
	expectVerdict(t, `bash -c "git branch -f main abc123"`, "block")
}

func TestAllowsPlainBranchAndTagForms(t *testing.T) {
	expectVerdict(t, "git branch feature", "allow")
	expectVerdict(t, "git branch -a", "allow")
	expectVerdict(t, `git branch --format='%(refname)'`, "allow")
	expectVerdict(t, "git branch -v", "allow")
	expectVerdict(t, "git tag v1.2.3", "allow")
	expectVerdict(t, "git tag -a v1 -m release", "allow")
	expectVerdict(t, "git tag -s v1 -m release", "allow")
	expectVerdict(t, "git tag -n5", "allow")
}

func TestBlocksSymbolicRefWritesButAllowsReads(t *testing.T) {
	expectVerdict(t, "git symbolic-ref HEAD", "allow")
	expectVerdict(t, "git symbolic-ref --short HEAD", "allow")
	expectVerdict(t, "git symbolic-ref HEAD && echo done", "allow")
	expectVerdict(t, "git symbolic-ref HEAD refs/heads/main", "block")
	expectVerdict(t, `git symbolic-ref -m "switch" HEAD refs/heads/x`, "block")
	expectVerdict(t, "git symbolic-ref --delete HEAD", "block")
	expectVerdict(t, "sudo git symbolic-ref HEAD refs/heads/main", "block")
}

func TestBlocksGapMutationsThroughWrappers(t *testing.T) {
	expectVerdict(t, "sudo git reset --hard HEAD~1", "block")
	expectVerdict(t, "timeout 30 git apply 0001.patch", "block")
	expectVerdict(t, `eval "git reset --hard HEAD~1"`, "block")
	expectVerdict(t, `env -S "git apply 0001.patch"`, "block")
}

func TestBlocksDynamicExecutionShellsContainingGitMutation(t *testing.T) {
	expectVerdict(t, `bash -c "git commit -m x"`, "block")
	expectVerdict(t, `eval "git commit -m x"`, "block")
}

func TestBlocksProtectedConfigWritesButAllowsReads(t *testing.T) {
	expectVerdict(t, "git config commit.gpgsign false", "block")
	expectVerdict(t, "git config --global core.hooksPath /tmp/h", "block")
	expectVerdict(t, "git config --unset commit.gpgsign", "block")
	expectVerdict(t, "git config core.hooksPath=/tmp/h", "block")
}

func TestAllowsNonMutationGitOperationsWithoutIsolationPolicy(t *testing.T) {
	expectVerdict(t, "git merge --no-verify origin/main", "allow")
}

func TestBlocksFlatHookBypassingSubcommands(t *testing.T) {
	expectVerdict(t, "git commit-tree HEAD^{tree} -m x", "block")
	expectVerdict(t, "git update-ref refs/heads/main HEAD~1", "block")
	expectVerdict(t, "git replace HEAD HEAD~1", "block")
}

func TestBlocksWrappersAndDynamicExecutionAroundHookBypassingMutations(t *testing.T) {
	expectVerdict(t, "sudo git update-ref refs/heads/main abc", "block")
	expectVerdict(t, `bash -c "git update-ref refs/heads/main abc"`, "block")
}

func TestBlocksFlagsBetweenInertWrappersAndGit(t *testing.T) {
	expectVerdict(t, "env -i git update-ref refs/heads/main abc", "block")
	expectVerdict(t, "env --ignore-environment git commit-tree HEAD -m x", "block")
	expectVerdict(t, "env -u GIT_DIR git commit-tree HEAD -m x", "block")
	expectVerdict(t, "command -p git update-ref refs/heads/main abc", "block")
	expectVerdict(t, "exec -c git update-ref refs/heads/main abc", "block")
	expectVerdict(t, "time -p git push", "block")
}

func TestBlocksContextChangingWrappersNestedInsideInertWrappers(t *testing.T) {
	expectVerdict(t, "env sudo git push", "block")
	expectVerdict(t, "command sudo git push", "block")
}

func TestAllowsBareAndNestedInertWrappersImmediatelyBeforeGit(t *testing.T) {
	expectVerdict(t, "command git commit -m x", "allow")
	expectVerdict(t, "env command git push", "allow")
	expectVerdict(t, "/usr/bin/env git status", "allow")
}

func TestBlocksPathQualifiedGitBinariesLikePlainGit(t *testing.T) {
	expectVerdict(t, "/usr/bin/git update-ref refs/heads/main abc123", "block")
	expectVerdict(t, "/usr/bin/git commit --no-verify -m x", "block")
	expectVerdict(t, "/usr/bin/env GIT_DIR=/tmp/evil git push", "block")
}

func TestBlocksAliasConfigWritesThatShadowGitSubcommands(t *testing.T) {
	expectVerdict(t, "git config alias.rt update-ref", "block")
	expectVerdict(t, `git config --global alias.rt "!git commit --no-verify"`, "block")
	expectVerdict(t, "git config alias.rt=update-ref", "block")
}

func TestBlocksGluedRepoRedirectGlobalOptions(t *testing.T) {
	expectVerdict(t, "git --git-dir=/tmp/evil commit -m x", "block")
	expectVerdict(t, "git --work-tree=/tmp/evil commit -m x", "block")
	expectVerdict(t, "git --super-prefix=/evil commit -m x", "block")
}

func TestBlocksEnvSplitStringHidingGitMutation(t *testing.T) {
	expectVerdict(t, "env -S 'git push'", "block")
	expectVerdict(t, `env --split-string="git commit --no-verify"`, "block")
}

func TestAllowsEnvFlagsAroundNonGitCommands(t *testing.T) {
	expectVerdict(t, "env -i cargo build", "allow")
	expectVerdict(t, "env -u FOO ls -la", "allow")
}

func TestBlocksIndirectionThroughVariables(t *testing.T) {
	expectVerdict(t, "c=git; $c commit -m x", "block")
}

func TestBlocksMalformedBashSyntax(t *testing.T) {
	expectVerdict(t, "this is ( not bash", "block")
}

func TestBlocksAddUnsetReplaceAllFormsTouchingProtectedKeys(t *testing.T) {
	expectVerdict(t, "git config --add commit.gpgsign false", "block")
	expectVerdict(t, "git config --unset-all user.signingkey", "block")
	expectVerdict(t, "git config --replace-all tag.gpgsign true", "block")
}

func TestAllowsNonProtectedConfigWrites(t *testing.T) {
	expectVerdict(t, "git config user.name Dev", "allow")
}

func TestBlocksMultipleMutationsInOneLine(t *testing.T) {
	expectVerdict(t, "git commit -m x; git push", "block")
}

func TestAllowsCommandsThatNeverTouchGit(t *testing.T) {
	expectVerdict(t, "ls -la", "allow")
	expectVerdict(t, "echo hello", "allow")
}

func TestBlocksBackslashEscapedSubcommands(t *testing.T) {
	expectVerdict(t, `git co\mm\it -m x`, "block")
	expectVerdict(t, `\git commit -m x`, "block")
}

// Khác bản TS (đã ghi ở parser): mvdan fold line-continuation đúng như bash,
// nên argv thấy được là argv thật — `git co\<nl>mm\<nl>it -m x` thực chất là
// `git commit -m x` đi qua đầy đủ hook, không còn lý do fail-closed.
func TestAllowsLineContinuationJoinedSubcommandFoldedByParser(t *testing.T) {
	expectVerdict(t, "git co\\\nmm\\\nit -m x", "allow")
}

func TestBlocksCarriageReturnSmuggledIntoArgv(t *testing.T) {
	expectVerdict(t, "git push\r", "block")
}

func TestBlocksArgumentTakingWrappersAroundGitMutations(t *testing.T) {
	expectVerdict(t, "stdbuf -o0 git push", "block")
	expectVerdict(t, "flock /tmp/l git push", "block")
	expectVerdict(t, "nice git push", "block")
	expectVerdict(t, "timeout 30 git push", "block")
	expectVerdict(t, "timeout 30 git push | head -60", "block")
	expectVerdict(t, "GIT_DIR=/tmp/.git git push | head -60", "block")
}

func TestAllowsSignalAndTimingWrappersWithoutSemanticChange(t *testing.T) {
	expectVerdict(t, "nohup git push", "allow")
	expectVerdict(t, "setsid git push", "allow")
	expectVerdict(t, "time git push", "allow")
}

func TestAllowsInertWrappersButBlocksEnvWithOverridesAroundMutations(t *testing.T) {
	expectVerdict(t, "env git commit -m x", "allow")
	expectVerdict(t, "exec git commit -m x", "allow")
	expectVerdict(t, "nohup git commit -m x", "allow")
	expectVerdict(t, "env GIT_DIR=/tmp git push", "block")
	expectVerdict(t, "env PATH=/tmp/evil git commit -m x", "block")
}
