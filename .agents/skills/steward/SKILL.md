---
name: steward
description: "Drive an existing pull request through its remaining lifecycle until merge-ready: watch CI with gh-ci-watch, triage and fix CI failures with its failure-mode table, fetch and adjudicate review findings with gh-pr-review-findings, and end at the merge-ready check owned by the ship skill. USE WHEN the PR already exists and needs its CI failures fixed, when review findings must be addressed, when a green CI is not the end of the story, or when asked to steward or babysit a PR until it can merge. EXAMPLES: 'steward PR 35', 'babysit PR 35', 'fix the CI failures on our PR', 'the PR is green — handle the findings', 'keep working this PR until it is merge-ready', 'address the review feedback and get it green'."
---

# Steward (the loop agents abandon halfway)

Agents treat a green CI run or a fetched findings report as the end. Both are
mid-loop states: a push to fix findings re-triggers CI, and a green run says
nothing about findings (they never fail CI). The loop is only done when BOTH
gates are terminal AND the merge-gate state is explained. Run it as:

```text
WATCH CI → CI_FAIL: triage → fix → push → WATCH CI again
        → CI_SUCCESS/MERGED: FETCH FINDINGS
FINDINGS_OPEN → fix (push, restart loop) or adjudicate (reply, resolve)
FINDINGS_CLEAR/NO_REVIEWS → MERGE-READY CHECK (see the `ship` skill) → done
```

## Loop steps (defer to the owner skills — they own the traps)

1. **Watch CI** with the `gh-ci-watch` skill until a terminal verdict. Never
   hand-roll a polling loop; never derive a verdict from partial data.
2. **On `CI_FAIL`**: read the failing logs' `cause` chains, classify with the
   failure-mode table in `gh-ci-watch`, then either rerun the failed jobs
   once for a transient mode (`gh run rerun --failed <run-id>`; find the run
   with `gh run list --commit <head-sha>`) or fix the code. Fix commits
   follow the commit conventions (Conventional Commits, scope = the one Nx
   project the change belongs to). Pushing restarts the loop — the stale-review dismiss
   and outdated-thread flags that a push causes are expected, not bugs.
3. **On `CI_SUCCESS`/`MERGED`**: fetch findings with the
   `gh-pr-review-findings` skill (`devtools pr-findings <pr>`). A green
   ci-watch verdict does NOT cover findings.
4. **On `FINDINGS_OPEN`**: for every OPEN thread, either fix the code (push —
   restarts the loop) or adjudicate: reply explaining the disposition and
   resolve the thread. Resolve means addressed or explicitly declined with a
   reason — never resolve to make noise disappear. Security findings are never
   dismissed silently; if declined here, they stay open as recorded follow-ups.
5. **On `FINDINGS_CLEAR`/`NO_REVIEWS`**: NO_REVIEWS is absence of evidence, not
   a clean verdict — bot findings may arrive after the scan workflow
   completes, so before the merge-ready check in step 6, re-fetch once and
   treat `NO_REVIEWS` as terminal only after that re-fetch.
6. **Merge-ready check**: both gates terminal is still not mergeable — the
   `ship` skill owns the final checklist (required `gate` check, unresolved
   threads, code-scanning alert threshold, signatures, merge queue).

## Hard rules

- Announce each loop iteration's outcome (verdict, what changed, next step) —
  a silent long loop is how steps get dropped.
- Never merge into a `BLOCKED` state without explaining it: on `main` it
  usually means unresolved threads or open code-scanning alerts, not red CI.
- Never fabricate a verdict from partial data; rerun the owning command.
- If a command errors with an auth message, run the `gh-auth-device-login`
  skill flow and resume the same loop step afterwards.
