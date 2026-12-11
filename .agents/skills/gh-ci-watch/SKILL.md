---
name: gh-ci-watch
description: "Watch or check GitHub CI status for a pull request or workflow run using the repo's trap-hardened ci-watch CLI instead of hand-rolled gh polling loops. USE WHEN waiting for CI results, watching checks, checking PR status, deciding whether a PR is green or red, or before rerunning failed CI. EXAMPLES: 'watch CI on PR 640', 'is PR green yet?', 'wait for checks to finish', 'CI failed, should I rerun?', 'gh pr checks shows FAIL'."
---

# gh CI Watch (trap-hardened)

Never hand-roll a `gh` polling/watch loop in bash. Every ad-hoc loop in this
workspace's history produced a confident wrong verdict, through these shapes:

- `gh pr checks --watch | tail` reads as SUCCESS because the pipe exit status
  is `tail`'s.
- A fresh head reports 0 check-runs for a minute+; an `until count == 0` loop
  then "succeeds" instantly on empty data.
- The `gh pr checks` table keeps a stale FAIL after `gh run rerun --failed`
  while the job is actually running again.
- Negative greps over "all lines completed" fire while checks are still
  queued/in_progress.

`ci-watch` encodes the correct state machine once: it waits for checks to
register, polls GraphQL `statusCheckRollup` (authoritative), keys success on
`mergedAt`, and refuses to output a verdict without evidence.

## Usage

From the repository root (if the command is not found, `cd` to
`"$(git rev-parse --show-toplevel)"` first):

```bash
go run ./tools/cli/devtools ci-watch [--once] <pr|run> [--repo OWNER/NAME]
```

- `<pr|run>`: a pull request number, or a workflow run id (a number ≥ 10^8 is
  auto-detected as a run; `--run`/`--pr` disambiguate explicitly when needed).
- Default: polls until a terminal verdict (or `--timeout`, default 1800s).
- `--once`: single snapshot, prints `NOT_TERMINAL` instead of guessing.
- `--repo owner/name`: watch a PR on another repo (e.g. `--repo ecoma-io/ecoma`).
- `--interval S` (default 20) and `--no-checks-grace S` (default 120) tune the
  poll cadence and the fresh-head grace window; `--timeout S` bounds the poll
  phase only (the grace/precondition phase is never cut short by it).

Run mode watches the workflow run's jobs via the REST API: a CI_SUCCESS there
means the run finished green, with no merge gate implied (push runs have no
PR). `mergedAt`/`CLOSED` do not exist in run mode.

Exit codes are the contract: `0` CI_SUCCESS/MERGED, `1` CI_FAIL (there is work
to do), `2` TIMEOUT/NOT_TERMINAL, `3` NO_CHECKS/CLOSED (CI no longer the
question), `4` ERROR (with remediation guidance in the output itself).

## Reading the output

Read `VERDICT`, then trust `WHY` — it explains the semantics of THIS verdict.
`EVIDENCE` lines are status-only `name|status|conclusion` (grep-safe). `NEXT`
tells you what to do; `NOTE` lines teach the trap that applies. Rules:

- `TIMEOUT` / `NOT_TERMINAL` → rerun the same command later. Never derive a
  verdict from partial data.
- `NO_CHECKS` → absence of checks is NOT success; verify the head SHA and
  workflow triggers.
- `MERGED` → success signal is `mergedAt` being non-null; a disappearing
  mergeQueueEntry is not (it clears on both merge and eviction).
- A CI_SUCCESS while the PR sits in the merge queue (`NOTE merge-queue`)
  gates the PR head only: the queue builds a temporary commit that can still
  fail. `mergedAt` stays the only terminal success signal.
- In a CI_FAIL, `WHY` separates real `failed checks` from `CANCELLED`
  siblings — debug the failed ones first; cancelled ones usually rerun with
  the fix.
- `CI_FAIL` → classify the failure before rerunning: read the log's `cause`
  chain, not the top-level assertion. Rerun-once is per failure MODE, not per
  run (`gh run rerun --failed <run-id>`; find runs with
  `gh run list --commit <head-sha>`).
- A terminal CI verdict does NOT cover review findings: findings never fail
  CI. After a PR-mode CI_SUCCESS/MERGED, run the `gh-pr-review-findings`
  skill (`devtools pr-findings <pr>`) to fetch and adjudicate them (run mode
  has no PR, so no findings gate applies there).

## Failure-mode triage (rerun or fix?)

| Signature                                                                         | Mode                                                    | Handling                                                                  |
| --------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------- |
| "browser has been closed" / callback timeout                                      | transient                                               | rerun --failed once                                                       |
| `Timed out ... config.webServer` (nitro/workerd startup hang)                     | CI-runner startup                                       | rerun --failed once; fix site is wrangler/miniflare startup, NOT the test |
| `Execution context was destroyed` / `Failed to fetch dynamically imported module` | Vite navigation race, deterministic-ish (4/4 on one PR) | DO NOT rerun blindly; fix site `apps/..`                                  |
| post-step `metrics-state-<run>-context.json ENOENT`, no real failure              | runner-resource noise                                   | no rerun; candidate for removal                                           |
| `publisher never called queue send within the barrier window`                     | machine-speed dependent spin                            | rerun --failed once; real fix is a real signal, not a bigger loop         |
| `HookTimeoutError` in `getPlatformProxy` beforeAll                                | workerd startup hang                                    | rerun --failed once                                                       |

## Related hard rules (one-shot gh commands)

- `gh pr view --json` has NO `merged` and NO `mergeQueueEntry` — use
  `mergedAt`/`state`; queue state only via GraphQL.
- Backticks inside `-f body="..."` are command-substituted by zsh — post
  bodies via file: `-F body=@/tmp/file.txt`.
- `dequeuePullRequest` takes the merge-queue ENTRY id, not the PR id;
  re-enqueue with `gh pr merge N --auto` alone.
- If `VERDICT ERROR` says gh is not authenticated, run the
  `gh-auth-device-login` skill flow.
