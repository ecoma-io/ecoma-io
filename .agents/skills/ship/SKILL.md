---
name: ship
description: "Open a pull request from the current branch and drive it to merge-ready: preflight the title and body against the same gates CI applies, create the PR with gh pr create and auto-merge, then babysit it through CI and review findings until the main branch ruleset lets it merge. USE WHEN the user says ship, asks to create or open a pull request, wants the current work turned into a PR, or asks to get that new PR merged — an already-open PR belongs to steward. EXAMPLES: 'ship this', 'create a PR for these commits', 'open a PR and get it merged', 'turn this branch into a PR', 'ship and babysit it until mergeable'."
---

# Ship (open the PR, then drive it to merge-ready)

Agents open a PR with a title CI will reject, a body in the wrong language,
or unsigned commits — and then walk away at the first green run. Shipping is
not "PR created"; it ends only when the `main` ruleset accepts the PR. Steps:

## 1. Preflight the commits

- Every commit follows Conventional Commits, and the whole PR belongs to
  exactly one Nx project with the scope naming it (the pre-commit hook
  enforces this per commit — restated here; owner: AGENTS.md Ship section).
- Every commit is signed: the pre-push gate enforces it; if it fires, fix the
  signature state before pushing, never bypass the hook.
- Push the branch.

## 2. Preflight the title and body (same gates CI applies)

- Title: written like a commit subject (English-only, present-imperative,
  ASCII-only header, scope = the single project). Preflight locally with the
  repo CLI (git-guard-safe single command; validates conventional form,
  breaking marks, highest bump type, and the single-project scope against the
  real base..head diff — restatement; owner: AGENTS.md Ship section):

  ```bash
  go run ./tools/cli/devtools commit-check pr --title "<title>" --base main --head <branch>
  ```

- Body: Vietnamese prose (the PR body language gate rejects empty bodies and
  English bodies). Preflight locally — REVIEW fails, empty fails — restatement;
  owner: the `language-policy` CLI `--pr-body-file` mode:

  ```bash
  pnpm exec tsx tools/cli/language-policy/index.ts --pr-body-file /tmp/pr-body.md
  ```

## 3. Create the PR and arm auto-merge

```bash
gh pr create --base main --title "<title>" --body-file /tmp/pr-body.md
gh pr merge <pr> --auto --squash
```

- `--squash` is mandatory: `main` accepts squash merges only (linear history).
- `--auto` enrolls the PR in the merge queue; do not merge manually.
- Post the body from a file (`--body-file`), never `-f body="..."`: backticks
  inside a quoted zsh argument are command-substituted.

## 4. Babysit until merge-ready

Hand the PR to the `steward` skill (CI loop + findings loop). The PR is
merge-ready only when ALL of the following hold — restatement; owner: the
repo's `main` ruleset. Verify live before relying on this list:

```bash
RULESET_ID=$(gh api repos/OWNER/REPO/rulesets --jq '.[] | select(.name == "main") | .id')
gh api "repos/OWNER/REPO/rulesets/$RULESET_ID" --jq '.rules[] | .type'
```

1. The required `gate` status check is green (watched via `gh-ci-watch`).
2. `devtools pr-findings <pr>` exits 0 with `VERDICT FINDINGS_CLEAR` — every
   review thread resolved (`required_review_thread_resolution` blocks the
   merge queue otherwise).
3. No CHANGES_REQUESTED review stands (pushes dismiss stale reviews; new
   findings after a push restart the loop).
4. Code scanning is clean at threshold `all` for CodeQL, Gitleaks, Trivy and
   osv-scanner on the merge ref — open alerts block the merge. Cross-check
   alerts with a tool-agnostic query:

   ```bash
   gh api "repos/OWNER/REPO/code-scanning/alerts?ref=refs/pull/N/merge" \
     --jq '.[] | select(.state == "open") | {tool: .tool.name, rule: .rule.id}'
   ```

5. Every PR commit is signed (`required_signatures`).
6. The merge queue builds its own temporary commit (ALLGREEN grouping) — a
   green PR head does not guarantee the queue build; `mergedAt` is the only
   terminal success signal, and `ci-watch` already keys on it.

## Hard rules

- Never force-merge, bypass hooks, or dismiss findings/alerts to turn the
  state green; fix the cause or record a justified follow-up.
- Never rebase `main` into the branch to silence BEHIND unless the user asked;
  prefer updating the branch normally (squash-only keeps history linear).
- Report the merge-readiness state honestly: which of the checklist items
  hold, which do not, and what the next loop iteration will do.
