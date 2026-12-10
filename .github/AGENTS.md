# GitHub Workflows & Actions — Working Rules

Scope: everything under `.github/workflows/` and `.github/actions/` (Nx project
`github-configs` — also the commit scope for these paths).
Enforcement: zizmor (`.github/zizmor.yml`) and jactionlint (`.github/jactionlint.yaml`)
run on every workflow and composite action via the owning project's inferred `lint`
target (for this repository: `nx lint github-configs`); CI and pre-push both fail on
their findings.

## Workflow taxonomy

- Entry-point workflows are the only files in `.github/workflows/` without the `_`
  prefix. They declare triggers and own one lifecycle each:
  `ci-pr.yaml` (pull_request), `ci-mg.yaml` (merge_group),
  `ci-main.yaml` (push to main, workflow_dispatch),
  `scan-scheduled.yaml` (schedule, workflow_dispatch),
  `release-security.yaml` (workflow_dispatch only — a tag trigger belongs to
  the release-process decision). A merge-group entry is never cancelled
  (`ci-mg.yaml` sets `cancel-in-progress: false`): a cancelled queue entry
  fails the required `gate` check instead of reporting a verdict.
- Files prefixed `_` are internal reusable workflows. They declare only
  `workflow_call`. Never add `push`, `pull_request`, `schedule`, or
  `workflow_dispatch` triggers to a `_`-prefixed workflow.
- Do not create a new workflow or composite action outside this structure without
  an architectural reason stated in the PR. Do not wrap simple step sequences in
  reusable workflows; do not put job/workflow orchestration into composite actions.

## Security rules

- Workflow-level `permissions: {}` in every entry workflow; grant at job level.
  `security-events: write` only on jobs that upload SARIF.
- Pin every `uses:` by full commit SHA. Unpinned refs fail lint: jactionlint's
  `unpinned-uses` enforces full SHAs on every action; zizmor's hash-pin audit
  covers `actions/*` (`.github/zizmor.yml`). The trailing version comment on
  each pin is house policy only — no tool enforces it, so a SHA swap must
  update its comment under review.
- Dependency-vulnerability findings are never a merge gate. Only
  `release-security.yaml` may fail on findings, under a severity policy with
  time-boxed exceptions (every exception carries an expiry date).
- Distinguish findings from execution failure: a scanner that cannot run, or that
  produces an empty/incomplete report, fails the job. Never use
  `continue-on-error` to hide execution errors or incomplete scans.
- SARIF categories are named `/<tool>`, one immutable category per
  (scanner, analysis-type) pair: `/codeql`, `/ai-code-review`, `/gitleaks`,
  `/osv-scanner`, `/trivy`.
  Changing a category creates a new alert set; do it only deliberately.
- The CodeQL language set is final and hardcoded in
  `.github/actions/codeql-scan` (not an input):
  `javascript-typescript, go, rust, actions`.
  Keep `rust` even though no Rust projects exist yet — the workspace is designed
  to work as soon as the first Rust project lands, without re-setup.
- The single `scan` job (defined in `_scan.yaml`) also
  carries the dependency-vulnerability scanners
  (osv-scanner via `.github/actions/osv-scan`, trivy filesystem via
  `.github/actions/trivy-fs-scan`, trivy pinned in `toolchain.yaml`). Findings
  never fail the job — they upload to code scanning so devsecops sees the
  technical debt; only execution failures fail. `_dependency-scan` remains the
  standalone reusable workflow for the release gate's local evaluation.
- Fork contributions are not accepted on this repository, even though it is
  public. A fork pull request is rejected by policy: the `conformance` job fails
  fast with "Fork PRs are not accepted (repository policy)". Do not add
  fork-compatibility paths (artifact fallbacks, secret skips) to any workflow.
- Secrets never reach code that a PR can modify; PR-triggered jobs are written
  for same-repo pull requests only.
- Scanner actions self-upload: `osv-scan` and `trivy-fs-scan` publish their
  own SARIF to code scanning (the calling job needs `security-events: write`;
  `osv-scan` takes a required `category` input and `upload: false` for local
  evaluation by the release gate), as does `gitleaks-scan` with category
  `/gitleaks`. SARIF produced outside a scanner action goes through
  `.github/actions/upload-sarif` (ai-code-review) so the empty-file guard and
  category conventions stay in one place. CodeQL is the other exception: the
  single `scan` job analyzes every language and its analyze step uploads
  directly with category `/codeql` (runner slots stay reserved for e2e
  testing; the action yields one report per language with no combined file to
  guard).
- Risk exceptions are always time-boxed; no indefinite suppressions.

## Nx semantics (do not break)

- Checkout with `fetch-depth: 0` before `nrwl/nx-set-shas`; wire `base`/`head`
  into `run-nx-target`.
- `affected: true` on PR, merge_group, and push-to-main; full `run-many` only on
  schedule, release, or `workflow_dispatch` with `force: true`.
- Validation logic lives only in `_ci-validation.yaml`; entry workflows call it,
  never copy it.

## Conventions

- Reference local workflows and composite actions with GitHub's dedicated
  self-repository syntax `$/...` (zizmor's self-repository audit enforces it;
  `./...` fails lint).
- Merges into `main` are squash-only. One conventional commit per PR; the PR
  title becomes the squashed subject, so keep titles commitlint-clean.
- Merge queue and branch rules are enabled on `main`; the required check is the
  `gate` job, which must report on both `pull_request` and `merge_group` runs.
- Job names are stable ASCII identifiers.
- Workflow YAML follows the same language policy as the rest of the repo
  (English headings; Vietnamese allowed in comments).
- Every `runs-on` job declares `timeout-minutes` and `permissions`. A job that
  calls a reusable workflow declares `permissions` only — GitHub rejects
  `timeout-minutes` on it; the reusable workflow's own jobs declare it.
