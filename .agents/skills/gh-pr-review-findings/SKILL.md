---
name: gh-pr-review-findings
description: "Fetch and adjudicate pull request review findings using the repo's trap-hardened pr-findings CLI: review threads with resolution state, full inline conversations, review summaries, and the ecoma-code-review findings relayed by github-advanced-security[bot]. Findings never fail CI, so a green or merged PR does not mean findings were read. USE WHEN gh-ci-watch reports CI_SUCCESS/MERGED, before merging a PR, when asked what reviewers said on a pull request, or to check unresolved review threads. EXAMPLES: 'PR is green, any review comments?', 'fetch review findings on PR 35', 'what did reviewers say on PR 35', 'did the bot leave comments?', 'are all review threads resolved?'."
---

# gh PR Review Findings (trap-hardened)

Never hand-roll `gh` calls to assemble review findings. Every ad-hoc approach in
this workspace's history produced a confident wrong "no findings", through
these shapes:

- `gh pr view --json reviews` returns reviews with EMPTY bodies — the real
  content lives in inline comments, so reading reviews alone reads as "nothing
  to address".
- REST `/pulls/N/comments` has NO thread-resolution field; only GraphQL
  `reviewThreads.isResolved` knows whether a thread was adjudicated.
- After a push, an outdated comment has `line: null` and the position lives in
  `original_line` — one-shot jq joins crash or silently misplace the finding.
- The bot's login differs per surface (`github-advanced-security[bot]` via
  REST, `github-advanced-security` + `__typename: Bot` via GraphQL); suffix
  matching misclassifies authors.
- Results page: reviews/threads beyond the first page are invisible to a
  single unpaged call.

`pr-findings` encodes the correct read once: paginated GraphQL queries join
threads, resolution, outdated anchors, replies and review summaries and walk
every page of both connections before deciding; the verdict keys on
unresolved threads and the PR `reviewDecision`; output refuses to claim a
clean state without evidence.

## Usage

From the repository root (if the command is not found, `cd` to
`"$(git rev-parse --show-toplevel)"` first):

```bash
go run ./tools/cli/devtools pr-findings <pr> [--repo OWNER/NAME]
```

Exit codes are the contract: `0` FINDINGS_CLEAR (every thread resolved, no
review demands changes), `1` FINDINGS_OPEN (there is work to do), `3`
NO_REVIEWS (absence of review is NOT a clean verdict), `4` ERROR (with
remediation guidance in the output itself).

## Reading the output

Read `VERDICT`, then trust `WHY`. `THREAD` lines are one per review thread
(state, outdated flag, path, `line`/`original_line`, author, bot/human).
`COMMENT` + `QUOTED` lines carry the full conversation of every OPEN thread —
this is what must be fixed or adjudicated. `REVIEW` + `QUOTED` lines carry
review summaries that have a body. Rules:

- `FINDINGS_OPEN` → fix the code or adjudicate each OPEN thread (reply to
  resolve, push to fix), then rerun the command to confirm FINDINGS_CLEAR.
  Findings never fail CI, so do this BEFORE merging even when ci-watch is
  green.
- `FINDINGS_CLEAR` → resolved means adjudicated, not necessarily implemented;
  check the THREAD list against the change if in doubt. Safe to proceed.
- `NO_REVIEWS` → request a review or proceed knowingly; bot findings may still
  arrive later — rerun after the scan workflow completes.
- `ERROR` with an auth message → run the `gh-auth-device-login` skill flow.
- A `NOTE comments-truncated` line means one thread has more comments than a
  single GraphQL page — its conversation here is incomplete; read the rest of
  that thread on GitHub before adjudicating it.

## Place in the workflow

CI and review findings are independent gates:

1. Watch CI with the `gh-ci-watch` skill until a terminal verdict.
2. Run `pr-findings` for the review gate — a green ci-watch verdict does not
   cover findings, and `ci-watch` itself points here on CI_SUCCESS/MERGED.
3. On `main`, unresolved review threads also block the merge queue
   (`required_review_thread_resolution`), so an unexplained BLOCKED merge
   state usually means unfetched findings.

Code-scanning alerts (`refs/pull/N/merge`, tool `ecoma-code-review`) are the
merge-surviving twin of these findings; the PR thread surface above covers the
normal relay. If a finding is suspected missing, cross-check alerts once:

```bash
gh api "repos/OWNER/NAME/code-scanning/alerts?ref=refs/pull/N/merge" --jq '.[] | select(.tool.name == "ecoma-code-review") | {number, state, rule: .rule.id}'
```

## Related hard rules (one-shot gh commands)

- `gh pr view --json` has NO `reviewThreads`; resolution state only via
  GraphQL.
- Inline comment text lives in REST `/pulls/N/comments` (NOT
  `/issues/N/comments`, which is the conversation side).
- Backticks inside `-f body="..."` are command-substituted by zsh — post
  replies via file: `-F body=@/tmp/file.txt`.
- If `VERDICT ERROR` says gh is not authenticated, run the
  `gh-auth-device-login` skill flow.
