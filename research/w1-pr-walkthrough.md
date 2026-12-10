# W1 — PR/MR Walkthrough Engine: Research + Design Proposal

Status: proposal only (no code written). Worktree: `agent-a766a3f94ba250d6b`, baseline commit `c452e52`.
Author: W1 research agent. Date: 2026-12-10. English scratch file (explicitly permitted by the task brief).

---

## 0. Baseline discrepancy note (read first)

The task brief describes the platform as having four registered pairs: `(codebase-map, html)`, `(report, html)`, `(design-tokens, html)`, `(video, mp4)`, with `src/domain/types/report.ts`, `src/domain/report-evidence.ts`, `src/domain/evidence-probe-fs.ts`, `src/renderers/report-html.ts` and `src/renderers/html-document.ts`. **Those files do not exist in this worktree.** This worktree is at `c452e52` (PR #20 on top of main `8b3fc2e`); `src/index.ts` registers only `codebase-map` and `video`, and `SourceRef` is `inline | nx-graph | video-project`. The report/design-tokens work is evidently a parallel workstream (W2/W3) not yet landed here.

Consequences for this design:

- The evidence model (`EvidenceRef` kinds file/commit/command/url/artifact/observation, findings with severity/status/confidence) described as "the existing precedent" is taken as **the contract to align with**, not as code to reuse. This proposal defines its own evidence/provenance model that is a deliberate superset-compatible extension of that described model, so that when the report type lands, a shared evidence-schema extraction is a small refactor.
- All file paths in "Core deltas" reference the actual baseline files in this worktree (`src/domain/types.ts`, `src/domain/registry.ts`, `src/domain/build.ts`, `src/domain/codes.ts`, `src/commands/build.ts`, `src/index.ts`, `.agents/skills/visual-artifacts/SKILL.md`, `docs/design/contracts.md`). If W2/W3 land first, the deltas compose: none of them touch the evidence blocks W2 owns; the only overlap point is `docs/design/contracts.md`, resolved by appending a new section.

Verification groundwork done for this proposal (all run locally in this worktree):

- `gh` CLI authenticated (`gh auth status`: account johnitvn, scopes include `repo`), repo remote `https://github.com/ecoma-io/ecoma-io.git`.
- `gh pr view --json` field list captured from installed CLI: additions, assignees, author, autoMergeRequest, baseRefName, baseRefOid, body, changedFiles, closed, closedAt, closingIssuesReferences, comments, commits, createdAt, deletions, files, fullDatabaseId, headRefName, headRefOid, headRepository, headRepositoryOwner, id, isCrossRepository, isDraft, labels, latestReviews, maintainerCanModify, mergeCommit, mergeStateStatus, mergeable, mergedAt, mergedBy, milestone, number, potentialMergeCommit, projectCards, projectItems, reactionGroups, reviewDecision, reviewRequests, reviews, state, statusCheckRollup, title, updatedAt, url.
- `gh pr checks --json` supports fields bucket, completedAt, description, event, link, name, startedAt, state, workflow (bucket ∈ pass|fail|pending|skipping|cancel; exit 8 = pending).
- `gh pr diff [--patch] [--name-only]` verified present.
- `git diff --name-status main...HEAD` verified with rename detection (R100/R090 similarity scores).
- `@workspace/process` `run()` verified: argv-array execFile/spawn (no shell, no interpolation), `timeoutMs`, `maxBufferBytes` (fail-closed overflow), `processGroup`, `encoding: 'buffer'`, and `gitEnv()` helper that scrubs `GIT_*` env so a hook-injected `GIT_DIR` cannot redirect git at another repo (libs/engineering/process/src/run.ts, helpers.ts).

---

## 1. Problem statement

Reviewers of a pull request must reconstruct intent from a raw diff. For large PRs this fails: GitHub/GitLab give reviewers a file list and diff, but no verified summary of _what changed and why_, no notion of which claims are machine-verifiable facts versus AI-generated prose, and no honest statement of what could not be checked. AI review tools (CodeRabbit, Greptile, Copilot code review) fill the gap by posting prose into the PR, but their output is (a) ephemeral comments, not an artifact, (b) not separated into verified vs generated, and (c) not regenerable or drift-checked.

The Ecoma Visual Artifacts platform already owns the exact machinery needed to do better: a typed payload schema with AJV validation, renderers that produce deterministic standalone HTML under a canonical CSP, an output validator that rejects external refs and dangerous sinks, a sidecar with source fingerprints and drift reporting, and a skill contract that forbids bypassing gates. What is missing is (1) a source adapter that collects **verified PR facts** from local git + `gh`, (2) a payload schema that structurally separates verified facts from agent-authored interpretation with per-claim provenance, (3) build-time probes that turn authoring lies into error findings, and (4) a renderer that presents summarize-then-drill-down walkthrough UX.

Goal: an evidence-backed, interactive, standalone HTML walkthrough of a PR/MR that a reviewer can trust precisely because every claim is labeled verified / derived / authored, every authored claim cites probe-able evidence, and every probe failure blocks publication.

Non-goals for W1: posting anything back to GitHub/GitLab (no comment bot), rendering the whole diff (summarize and drill down, never dump), animated video walkthrough (later phase, hyperframes), GitLab-specific MR collection (schema is platform-neutral; the collector ships GitHub first, GitLab is an open question, §14).

---

## 2. Market research

Research method: live documentation fetches and API-shape verification on 2026-12-10 via two research passes (GitHub/GitLab/Graphite raw-markdown doc fetches plus live REST OpenAPI cross-check; CodeRabbit/Greptile/Qodo docs fetches; Linear docs; DX + canonical research papers). URLs below were actually fetched or appeared verbatim in search results. Items marked _unverified_ could not be confirmed from a primary source.

### 2.1 Comparison table

| Product                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Reviewer workflow                                                                                                                                                                                                 | Findings UX                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Artifact / output format                                                                                                                                                                                                                                                                                                                                                                        | Architecture (as discoverable)                                                                                                                                                                                                                                                                                   | Key limitations                                                                                                                                                                                  | Strongest ideas extracted                                                                                                                                                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GitHub PR** ([about PRs](https://docs.github.com/en/pull-requests/get-started/about-pull-requests), [PR reviews reference](https://docs.github.com/en/pull-requests/reference/pull-request-reviews), [reviewing changes](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request))                                                                                                                  | Conversation / Commits / Checks / Files-changed tabs; per-file "Viewed" progress; pending comments until review submit; Comment/Approve/Request-changes verdicts                                                  | Unified or split diff (persisted preference); path filter + file tree; code scanning alerts as check annotations on changed lines with severity (error/critical/high fail the check)                                                                                                                                                                                                                                                                                                                                | REST objects: `GET /repos/{o}/{r}/pulls/{n}` (additions, deletions, changed_files, mergeable_state…), `/pulls/{n}/files` (filename, status, additions, deletions, `patch`), `/pulls/{n}/reviews` (state, `is_copilot_code_review`, `copilot_code_review_effort`), `/pulls/{n}/comments` (diff_hunk, path, line, side, `copilot_code_review_severity` low/medium/high), check runs + annotations | Platform diff engine (unverified); code scanning compares alerts against the changed-line set                                                                                                                                                                                                                    | No unified severity/confidence across comment sources; no "what changed architecturally" view; large PRs only get file-tree/collapse mitigation (diff truncation behavior unverified)            | "Viewed" per-file state; severity-ranked annotations anchored to changed lines; suggestions-as-data (suggested changes are structured, not prose)                                                                                                                                                     |
| **GitHub Copilot code review** ([docs](https://docs.github.com/en/copilot/how-tos/copilot-agents/use-copilot-code-review), [concepts](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/code-review), [changelog 2026-12-09](https://github.blog/changelog/2026-12-09-filter-comments-by-severity-in-copilot-code-review-ga/))                                                                               | Requested via Reviewers → Copilot; posts a Comment-type review with overview comment (approval assessment + effort level used); "Fix with Copilot" delegation                                                     | Per-comment severity (low/medium/high), filterable by severity since GA 2026-12-09; effort levels Lite/Balanced/Max/Adaptive; thumbs up/down feedback loop                                                                                                                                                                                                                                                                                                                                                          | PR review + comments (structured REST objects; `copilot_code_review_severity`, `copilot_code_review_sources` of kinds SKILL/MCP/CUSTOM_INSTRUCTIONS/CUSTOM_AGENT)                                                                                                                                                                                                                               | Agentic on Actions runners for full-context gathering; consumes copilot-instructions.md, AGENTS.md, skills, MCP servers                                                                                                                                                                                          | One review per push cycle by default; may repeat resolved comments; excluded file types never reviewed; docs state "not guaranteed to spot all problems"                                         | Explicit effort-level disclosure; severity filter as first-class UI; machine-readable provenance fields on AI comments (`is_copilot_code_review`)                                                                                                                                                     |
| **GitLab MR** ([MRs](https://docs.gitlab.com/user/project/merge_requests/), [widgets](https://docs.gitlab.com/user/project/merge_requests/widgets/), [reports tab](https://docs.gitlab.com/user/project/merge_requests/reports/), [API](https://docs.gitlab.com/api/merge_requests/))                                                                                                                                                                            | Overview / Changes / Reports tabs; batched review drawer; reviewer status icons; approvals + external status checks; MR analytics (Premium+)                                                                      | Inline vs side-by-side; file browser; "Some changes are not shown" + Expand for huge files; auto-collapse of generated files; "one file at a time" mode; Viewed checkbox; SAST gutter symbols; Reports tab severity-sorted added/fixed findings (first 25 per bucket)                                                                                                                                                                                                                                               | `GET /projects/:id/merge_requests/:iid` (`detailed_merge_status`, `changes_count`, `diff_refs`), `/changes`, `/diffs`, `/raw_diffs` (`collapsed`/`too_large` flags), `/versions`, `/discussions`, `/approval_state`; `.diff`/`.patch` by URL                                                                                                                                                    | Diffs stored in DB, raw via Gitaly; Rapid Diffs (GA 19.6) streams server-rendered file diffs; security reports = branch-pipeline report join                                                                                                                                                                     | Dismissed vulns may still show (issue 411235); no target report ⇒ everything listed as "new"; severity is per-report-type, never unified                                                         | Server-side diff collapse with honest `too_large` flags; the dedicated **Reports** tab separating prose overview from scan results; `detailed_merge_status` as a machine-readable merge verdict enum                                                                                                  |
| **Graphite** ([PR page](https://graphite.dev/docs/pr-page-overview), [AI reviews](https://graphite.dev/docs/ai-reviews), [merge queue](https://graphite.dev/docs/graphite-merge-queue), [inbox](https://graphite.dev/docs/use-pr-inbox))                                                                                                                                                                                                                         | GitHub overlay: PR inbox as "email client" (Needs your review / Approved / Returned / Merging / Drafts / Waiting); stacked PRs reviewed bottom-up; one continuous PR page (stack + discussion + right info panel) | File tree default-open beside diff; PR Versions v1…vN with compare dropdown and "hide reviewed changes"; Agent comments with problem/why/fix on exact lines, categories logic/edge-case/security/performance; PRs > 200,000 characters **skipped** by AI                                                                                                                                                                                                                                                            | GitHub-side artifacts only (App auth, mergeability status check, queue status comments); Graphite-internal stack metadata unverified                                                                                                                                                                                                                                                            | Client of GitHub's PR model; optional codebase indexing for Agent context; merge queue validates whole stacks in parallel                                                                                                                                                                                        | SaaS-only; incompatible with GitHub merge queue; versions advance only via `gt submit`; oversized PRs silently skipped; docs recommend weakening branch protections for stack merges             | **PR versions** (review-state-diffing "what changed since I last looked"); the mergeability status check as a machine gate; stack-aware review order                                                                                                                                                  |
| **CodeRabbit** ([review overview](https://docs.coderabbit.ai/guides/code-review-overview.md), [walkthroughs](https://docs.coderabbit.ai/pr-reviews/walkthroughs.md), [review style](https://docs.coderabbit.ai/pr-reviews/review-style.md), [status check](https://docs.coderabbit.ai/pr-reviews/status-check.md), [plans](https://docs.coderabbit.ai/management/plans.md))                                                                                      | Auto review on open + incremental review per push ("Addressed in commit"); `@coderabbitai` chat; summaries posted into PR description, walkthrough as comment                                                     | Content-category badge per comment (Security, Stability, Data Integrity, …) + severity Critical/Major/Minor/Trivial/Info; review profiles quiet/chill/assertive throttle inline volume (chill collapses when > 20 comments); "Review details" holds collapsed minor items                                                                                                                                                                                                                                           | Walkthrough structured by config keys: changed_files_summary (merged related files), sequence_diagrams (Mermaid), estimate_code_review_effort 1–5, **Merge Risk Minimal→Critical**, related_issues, suggested_labels/reviewers, review_status, review_details; config schema v2/v3 published                                                                                                    | 50+ linters as model hints; formal-verification showcase: checks run on CodeRabbit's own models (TLA+/Lean), framed as _evidence for a finding, not a verdict_; REST v1 + MCP API (`/v1/.../review`, `/reviews/findings`)                                                                                        | Skips > 500 files / plan-based file caps; skipped or rate-limited reviews still pass the required status check (disclosed); PR can edit its own `.coderabbit.yaml`; V2→V3 config migration churn | The **trust-model honesty**: "a check is evidence for a finding and not a verdict" — and publishing what the check does _not_ guarantee; merged related-files rows; review-effort estimate; explicit Merge Risk enum                                                                                  |
| **Greptile** ([graph context](https://www.greptile.com/docs/how-greptile-works/graph-based-codebase-context.md), [first review](https://www.greptile.com/docs/code-review/first-pr-review.md), [review tiers](https://www.greptile.com/docs/code-review/review-tiers.md), [run-a-review API](https://www.greptile.com/docs/api-reference/run-a-review.md))                                                                                                       | Bot review on PR; summary comment with confidence 0–5 ("5/5 production ready"), findings list, auto diagram (Sequence/ER/Class/Flow), review footer (review count, last-reviewed commit)                          | Inline comments with P0/P1/P2 severity badges and diff-suggested fixes; comment types logic/syntax/style via `commentTypes`; learning loop on 👍/👎                                                                                                                                                                                                                                                                                                                                                                 | `POST /v1/code-reviews` (changeType DIFF ≤ 3,000,000 bytes / COMMITS / MERGE_REQUEST); result `{body, confidenceScore, findings:[{filePath,lineStart,lineEnd,title,body,severity:"P1",customRules,citations}]}`; polling `PENDING→REVIEWING_FILES→GENERATING_SUMMARY`                                                                                                                           | Pre-built **codebase knowledge graph** (entities + call/import edges) queried at review time; review tiers (Base/Plus/Apex/Auto) chosen by PR size/risk; legacy index/query API retired from docs                                                                                                                | API beta; drafts skipped by default; auto-approve requires fully clean 5/5                                                                                                                       | The **numeric confidence score on the whole review**; review-tier escalation for large PRs; citations field per finding                                                                                                                                                                               |
| **Qodo PR-Agent** ([describe](https://docs.pr-agent.ai/commands/describe/), [review](https://docs.pr-agent.ai/commands/review/), [compression](https://docs.pr-agent.ai/core-abilities/compression_strategy/), [repo](https://github.com/qodo-ai/pr-agent))                                                                                                                                                                                                      | Slash commands in PR comments: `/describe`, `/review`, `/ask`; `/improve` merged into `/review` since v0.50–0.51; `/describe` writes structured PR body                                                           | Sections via toggles: score review, tests review, **review effort x/5**, can-be-split, security review, todo scan, ticket analysis, **risk assessment low/medium/high**, merge recommendation (`no_concerns_found\|needs_review\|changes_required`, deterministic from `max_changed_lines`), failure modes, artifact findings (citations verified against CI artifacts), priority files; `num_max_findings = 6`, `min_finding_confidence` 0–10                                                                      | "Changes walkthrough" table with semantic per-file types; Mermaid PR diagram; template markers (`pr_agent:type`, `pr_agent:walkthrough`…) for idempotent section updates; config.toml knobs                                                                                                                                                                                                     | Git-provider abstraction layer; compression strategy: repo-language-aware, prefer additions over deletions, token-aware packing (tiktoken), "other modified files" fallback list; large-PR chunking with max 3 LLM calls; coverage footer listing `files_not_reviewed`/`files_partially_reviewed` + chunk counts | OSS project donated to community (legacy); severities optional; explicit disclaimer that merge recommendation is "not a source-code guarantee"                                                   | **Coverage footer honesty** (which files were never reviewed); deterministic merge-recommendation enum bounded by mechanical thresholds; template markers for idempotent regeneration                                                                                                                 |
| **Linear** ([GitHub integration](https://linear.app/docs/github-integration), [Reviews](https://linear.app/docs/reviews), [Method](https://linear.app/method/introduction))                                                                                                                                                                                                                                                                                      | PRs linked to issues via branch/title conventions; Reviews surface (Created/To Review), inline comments, approve/request-changes/**merge from Linear**; keyboard-first (G R, O R, ⌘B split toggle)                | Implementation-line counting (`[*]` hover for total); `.gitattributes` groups (review-implementation/test/documentation/generated) with per-group diff hiding; **Guides**: "organizing related changes into structured sections with explanations of their purpose and impact" for large PRs; Review agent risk protocol: overall 1–4 (Low/Typical/High/Very high) + up to 8 risk areas (Verification, Impact, Rollback…) each with level + explanation, **pinned to a commit SHA**; agent attribution `onBehalfOf` | linear.review URL scheme; review objects with checks; guides as structured sections                                                                                                                                                                                                                                                                                                             | No rich check-run annotation surface; draft reviews async; Linear does not manage stack rebalancing                                                                                                                                                                                                              | Risk protocol **pinned to a SHA** — review output rots as the PR moves; hiding by `.gitattributes` group is clever but config-heavy                                                              | **Guides** = exactly the summarize-then-drill-down pattern; **risk areas as a bounded enum with per-area levels**; attribution metadata on agent output; Linear Method bar ("Build for the creators", "Simple first, then powerful", "Measure progress with actual work") as the aesthetic north star |
| **DX / research** ([DX Core 4](https://getdx.com/dx-core-4/), [SDLC analytics](https://getdx.com/sdlc-analytics/), [Google small CLs](https://google.github.io/eng-practices/review/developer/small-cls.html), [Bacchelli & Bird ICSE 2013](https://www.microsoft.com/en-us/research/publication/expectations-outcomes-and-challenges-of-modern-code-review/), [Google ICSE-SEIP 2018](https://research.google/pubs/modern-code-review-a-case-study-at-google/)) | DX: DORA/SPACE/DevEx unified measurement, PR rework rate, throughput, AI PR overview reports                                                                                                                      | n/a (metrics, not review UX)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Pre-built report catalog (80+); DX Core 4 framework                                                                                                                                                                                                                                                                                                                                             | Metrics over event streams                                                                                                                                                                                                                                                                                       | SmartBear/Cisco ≤200–400-LOC finding: canonical page now 404 (verified 2026-12-10); numbers _unverified at source_                                                                               | Bacchelli & Bird: the top reviewer need is **understanding the change**, and "current tools" fail it — the walkthrough's reason to exist; Google: review quality degrades with size ⇒ summarize-first is not optional                                                                                 |

### 2.2 Strongest ideas (extracted, not copied)

1. **From CodeRabbit**: the trust-model sentence — a check is _evidence for a finding, not a verdict_. Our payload must make that distinction structural, not rhetorical. Also: merged related-files rows (a 40-file mechanical refactor is one row), review-effort estimate, an explicit risk enum.
2. **From Greptile**: numeric whole-review confidence; per-finding citations; review-tier escalation by PR size (we do budget-based focus selection instead of LLM tiers).
3. **From Qodo**: the coverage footer (`files_not_reviewed`) — our artifact must honestly list files with no embedded hunks and findings that reference nothing; deterministic merge-recommendation enum bounded by mechanical thresholds, never free-form prose pretending to be a verdict.
4. **From Linear**: Guides (structured sections with purpose-and-impact explanations) = our walkthrough section; risk as overall level + bounded risk areas pinned to the exact head OID; attribution on agent output (our provenance chips are the stronger form).
5. **From GitHub**: per-file Viewed state (local-only in our artifact), severity-ranked annotations anchored to changed lines, machine-readable AI-provenance fields.
6. **From GitLab**: honest `too_large`/`collapsed` diff flags; separating prose overview from scan results (Reports tab) — our Overview vs Findings sections.
7. **From Graphite**: PR versions / "what changed since last review" — our drift mechanism is the build-time analogue; stack-aware review order is out of scope but noted.
8. **From research**: lead with understanding (Bacchelli & Bird); small-reviewable units (Google) — the walkthrough's drill-down must keep each step small.

What we deliberately do **not** take: AI verdict theater (approval-assessment emoji summaries), auto-approve semantics, required status checks on skipped reviews (CodeRabbit's disclosed failure mode), Mermaid runtime rendering (CSP + determinism hostile), and dashboards of vanity metrics.

---

## 3. Guiding principles

1. **Facts are collected, never authored.** Anything that looks like a machine-verifiable statement (commit exists, file changed, check failed, this line was added) enters the payload only through the collector adapter, from `git`/`gh` output. The agent cannot write into the facts block — not by policy but by schema and enforcement (`requiredSourceTypes`, §8).
2. **Every claim carries provenance**: `verified` (adapter collected + probed it), `derived` (deterministic computation over verified facts), `authored` (agent interpretation). The UI renders the distinction on every claim; the sidecar binds the whole payload to the collector's fingerprint.
3. **Summarize, then drill down.** Full-PR facts are cheap (one summary row per file). Diff hunks are expensive and embedded only for a bounded focus set. Nothing renders the whole diff.
4. **Lies must fail the build.** Probes at collection time convert dangling references — unknown commit, missing file-at-revision, line ranges outside actual hunks, quotes not present in the cited source, oversized payload — into error findings that abort publication (existing `build()` semantics: error finding ⇒ nothing written).
5. **Standalone, deterministic, safe.** Byte-identical regeneration from the same source state; canonical CSP; no network; no external links (the HTML validator forbids `href` URLs anyway — URLs render as plain text); WCAG 2.2 AA; no decorative anything.

---

## 4. Alternative architectures, compared adversarially

### Option A — Pure inline authoring (agent writes the entire payload)

The agent authors one JSON file (Artifact Model wrapper, `artifact_type: pr-walkthrough`) containing facts + interpretation; build via the existing generic `inline` adapter. Core delta: only the new artifact type + renderer.

- Wins: zero new adapter code; fastest to ship; works offline from a plain JSON file.
- Adversarial failure: the facts block is a fiction generator. Nothing verifies that `facts.commits[3].oid` exists, that `facts.gh_checks[0].conclusion` was ever produced by CI, or that a finding's line range intersects the diff. The validator can only check syntax, so the platform would ship a "verified"-looking artifact with zero verification — precisely the CodeRabbit "skipped review passes the check" failure mode we identified as unacceptable. Fabricated relationships ("this change breaks the payment flow") would be indistinguishable from collected ones at the schema level.
- Verdict: rejected as the sole path; the schema still supports inline composition for fixtures/tests, which is why enforcement needs a `requiredSourceTypes` gate (§8), not just convention.

### Option B — Hybrid collector adapter + agent interpretation layer (chosen)

A new source adapter `git-pr` collects verified facts from local git + `gh`, loads a small agent-authored _interpretation_ JSON referenced by the SourceRef, probes the interpretation against the facts, and emits one payload where the two are structurally separated. Build-time probes abort on any dangling reference.

- Wins: facts are machine-sourced and probe-able; the agent's only writable surface is interpretation, where every entry must cite fact-anchored evidence; drift detection comes free (new commit pushed ⇒ fingerprint change ⇒ drift line in build output); determinism preserved (no wall clock in payload).
- Adversarial weaknesses, honestly stated:
  1. _The adapter is trusted code that runs subprocesses_ — git/gh outage becomes a build failure (exit 2), and `gh` data can change between builds (that is drift, by design, but a reviewer may see a stale artifact without knowing unless they check the sidecar `created_at`).
  2. _Probes verify existence and consistency, not truthfulness._ "Commit X adds a null check" can cite a real commit that adds something else. Mitigations are partial by nature: verbatim-quote probing, mandatory evidence per claim, provenance chips, `unanchored-claim` warnings, and a UI that renders authored claims as claims. This residual must be disclosed, exactly like the HTML sink-scan residual is disclosed today.
  3. _Two inputs (repo state + interpretation file) means two failure domains_: interpretation drift (repo moved since the agent read it) is caught by probes; interpretation quality is not checkable mechanically.
- Verdict: chosen — it is the only option where the artifact's trust story is enforced by the pipeline rather than promised by the author.

### Option C — Live artifact (fetches gh API in the browser at view time)

The HTML would call `api.github.com` (or a small proxy) at open time, embedding a token or using a same-origin proxy.

- Adversarial failure: flat-out incompatible with the platform's security contract. Canonical CSP is `connect-src 'none'`; relaxing it for one type is a core security regression. A token embedded in an artifact violates the "open as untrusted content" trust boundary — the file is meant to be emailed around. Non-deterministic by construction (response changes per view), so no byte-identity, no drift semantics, no validation of the data a reviewer actually saw. Also breaks offline review (air-gapped / plain `file://`).
- Verdict: rejected without reservation; noted because "just make it live" will be the obvious-sounding request later.

### Option D — Two-source composition in `build()` (facts source + inline interpretation source merged by the core)

Extend `build()` to accept a list of sources and let a per-type composer merge their outputs.

- Wins: cleanest separation of the two inputs; per-source drift lines already exist in `source_fingerprints` semantics; interpretation-only rebuilds would skip git/gh.
- Adversarial failure: it is a much bigger core change for the same guarantees. `build()` currently maps exactly one adapter output to one payload; introducing a composer concept touches `build.ts`, `sidecar.ts` (`sources[]` semantics), `commands/build.ts`, and the registry, and creates a new ordering/merge contract to spec and test. Option B achieves identical enforcement with one union member and one adapter, and interpretation-only rebuilds are not a hot path (git+gh collection is seconds, and skipping it would skip the probes — which is exactly when you want them).
- Verdict: rejected for v1; revisit only if collection latency ever becomes measurable pain.

### Option E — Reuse the (incoming) `report` artifact type

Model the walkthrough as a report payload with evidence-backed findings.

- Wins: one evidence model to maintain; no new type.
- Adversarial failure: the walkthrough's semantic core is diff-shaped, not report-shaped — file facts, hunk ranges, commit timelines, before/after architecture maps, per-file intents. Forcing those into a generic findings/report model produces deep nesting, a stretched schema, and a renderer doing three jobs. The right split: **new type for the domain model, deliberately aligned evidence vocabulary** so a later shared-evidence extraction is mechanical.
- Verdict: rejected as a container; adopted as the provenance precedent (§6).

---

## 5. Chosen approach (Option B) in one view

```text
┌────────────────────────────┐        ┌─────────────────────────────────────┐
│ local git (worktree)       │        │ agent-authored interpretation JSON  │
│  rev-parse / merge-base    │        │ (summary, narrative, findings,      │
│  name-status / numstat     │        │  risk, walkthrough, verification,   │
│  unified diff (focus set)  │        │  architecture notes — every entry   │
│  log base..head            │        │  cites EvidenceRefs)                │
└──────────┬─────────────────┘        └──────────────┬──────────────────────┘
           │  run() argv-array, gitEnv(),            │ read + AJV-validate
           │  timeouts, maxBuffer fail-closed        │
┌──────────▼─────────────────┐                        │
│ gh pr view / checks / diff │                        │
└──────────┬─────────────────┘                        │
           ▼                                          ▼
┌─────────────────────────────────────────────────────────────┐
│ git-pr source adapter (new, src/sources/git-pr.ts)          │
│  1. collect facts → facts block                             │
│  2. merge interpretation → interpretation block             │
│  3. PROBE SUITE (commits, files-at-oid, hunk intersection,  │
│     quotes, fact-ref resolution, budgets)                   │
│     probe failure ⇒ error Finding ⇒ build aborts, no output │
│  4. canonicalize + fingerprint + sort everything            │
└──────────┬──────────────────────────────────────────────────┘
           ▼
   AJV payload schema (pr-walkthrough v1)  →  build()  →  renderer (html)
   →  html output validator (existing gates, reused as-is) → sidecar
```

New artifact type id: **`pr-walkthrough`** (payloadSchemaVersion 1), format **html** (existing `html` validator reused; no new output validator).

New source adapter: **`git-pr`** (sourceType `git-pr`), the only permitted source for this type (enforced, §8).

---

## 6. Payload model: facts vs interpretation, provenance and evidence

Precedent: the report type's model (per brief: EvidenceRef kinds file/commit/command/url/artifact/observation; findings with severity/status/confidence) — extended deliberately.

### 6.1 The three provenance kinds

| Kind       | Meaning                                                                                                        | Who writes it                  | Probe strength                                                                                          |
| ---------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------- |
| `verified` | Statement sourced from git/gh output by the adapter                                                            | Adapter only                   | Byte-level: the value is a field of a captured tool response; commands recorded with argv + output hash |
| `derived`  | Deterministic computation over verified facts (rollups, rename pairing, directory impact, historical coupling) | Adapter only                   | Reproducible from facts; method named in the payload                                                    |
| `authored` | Agent interpretation (why, risk, guidance)                                                                     | Agent, via interpretation file | Existence/consistency probes only; must cite ≥ 1 evidence ref; UI renders as claim                      |

The payload never mixes the three inside one object: `facts.*` entries are `verified`/`derived` and carry collection metadata; `interpretation.*` entries are `authored` and carry mandatory `evidence` arrays. The renderer colors/badges by block, so a UI bug cannot visually downgrade a verified fact or upgrade an authored claim.

### 6.2 EvidenceRef (shared schema object)

```jsonc
{ "kind": "file",      "path": "src/x.ts", "revision": "head", "oid": "<40hex>",
  "line_start": 812, "line_end": 840 }                       // line range optional
{ "kind": "commit",    "oid": "<40hex>" }
{ "kind": "diff_hunk", "path": "src/x.ts", "hunk_index": 2 } // facts.focus_files entry
{ "kind": "command",   "name": "nx lint visual-artifacts-cli", "exit_code": 0,
  "output_sha256": "<64hex>", "origin": "agent" | "adapter" } // agent-run checks
{ "kind": "gh",        "resource": "review" | "comment" | "check" | "pr",
  "id": "PRR_kwDO...", "url": "https://..." }                // url rendered as text
{ "kind": "artifact",  "path": ".visuals-artifacts/…/workspace-map.html",
  "output_sha256": "<64hex>" }
{ "kind": "observation", "note": "…" }                       // unanchored; warning
```

Probe table (adapter, collection time; failure ⇒ error finding unless noted):

| Evidence kind          | Probe                                                                                                                      | Finding code                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `commit`               | `git cat-file -e <oid>^{commit}`                                                                                           | `VA-WALK-EVIDENCE-COMMIT`                    |
| `file`                 | `git cat-file -e <oid>:<path>` for the claimed revision's oid                                                              | `VA-WALK-EVIDENCE-FILE`                      |
| `file` with line range | range intersects ≥ 1 hunk of that file in `facts.focus_files` (or, for base-side ranges, in the base blob's line count)    | `VA-WALK-EVIDENCE-LINE`                      |
| `diff_hunk`            | path ∈ changed files, hunk_index < hunks.length                                                                            | `VA-WALK-EVIDENCE-HUNK`                      |
| `command`              | structure + `origin`; `origin: "agent"` commands are rendered as _agent-reported_ (honest: we cannot re-run them at build) | structural only (`VA-WALK-EVIDENCE-COMMAND`) |
| `gh`                   | id must exist in the collected gh response set                                                                             | `VA-WALK-EVIDENCE-GH`                        |
| `artifact`             | file exists, sha256 matches                                                                                                | `VA-WALK-EVIDENCE-ARTIFACT`                  |
| `observation`          | allowed; emits **warning** `VA-WALK-UNANCHORED-CLAIM` on the finding that cites only observations                          | warning                                      |

Additional anti-lie gates:

- **Quote probing** (`VA-WALK-QUOTE-MISMATCH`): any `quote` field on a narrative/risk/verification entry that names a commit or gh resource must be a case-sensitive substring of the referenced commit message body / review body / comment body / check name.
- **Fact-reference resolution** (`VA-WALK-UNKNOWN-FACT-REF`): interpretation entries may list `fact_refs: string[]` pointing at fact ids (`c:<oid>`, `f:<path>`, `r:<gh-id>`, `k:<check-name>`); every id must resolve. This is what makes "generated numbers" impossible to pass off as facts: the executive summary's stat strip is _rendered from facts_, and prose claiming numbers without fact refs gets the unanchored warning.
- **Focus-set containment** (`VA-WALK-FOCUS-UNKNOWN`): `focus_requests` and every `file_intent.path` must be a changed file.
- **Budget enforcement** (`VA-WALK-PAYLOAD-OVERSIZE`, error): canonical payload bytes ≤ cap (default 768 KiB; env `VA_WALK_MAX_PAYLOAD_BYTES`); per-file diff bytes ≤ 16 KiB; global focus hunks ≤ 256 KiB. Oversize is a _source composition_ problem and must fail closed, not truncate silently.
- **Status honesty**: `finding.status: "addressed"` requires ≥ 1 `file` evidence at head (the fix must exist); `"confirmed"` requires ≥ 1 non-observation evidence.

### 6.3 Findings shape (severity / confidence / status — the report precedent, extended)

```jsonc
{
  "id": "F-001",
  "title": "Payment retry loop can double-charge on timeout",
  "detail": "…≤ 600 chars…",
  "severity": "critical", // critical | major | minor | info
  "confidence": "medium", // high | medium | low
  "status": "open", // open | confirmed | addressed | acknowledged
  "areas": ["correctness", "security"], // bounded enum, Linear-style risk areas
  "provenance": {
    "kind": "authored",
    "model_note": "claude reasoning over facts v1",
  },
  "evidence": [
    { "kind": "diff_hunk", "path": "apps/webs/erp-site/…", "hunk_index": 0 },
    { "kind": "commit", "oid": "…" },
  ],
  "fact_refs": ["f:apps/webs/erp-site/…"],
  "suggestion": "≤ 300 chars, optional",
}
```

Schema-enforced invariants: `id` unique; `evidence` minItems 1; severity/confidence/status from closed enums; `detail`/`title` maxLengths. Grouping by severity then confidence is renderer work, deterministic by sort.

---

## 7. Source adapter design (`git-pr`)

### 7.1 SourceRef and invocation

```ts
// Proposed union member (types.ts delta):
| {
    kind: 'git-pr';
    base: string;            // ref or oid, e.g. 'main'
    head: string;            // ref or oid, e.g. 'feature/x'
    interpretation: string;  // workspace-relative path to interpretation JSON
    repository?: string;     // 'owner/name' for gh; default: resolved from git remote origin
    prNumber?: number;       // enables gh collection; absent ⇒ git-only facts + collection note
  }
```

CLI: `build --source-type git-pr --base main --head feat/x --interpretation notes.json [--repository o/r] [--pr 21] --slug pr-21-walkthrough`. Positional `source` is rejected for this type (mirrors `nx-graph`).

### 7.2 What the adapter runs (all via `run()`, argv arrays, no shell; `gitEnv()` for git; default `timeoutMs` 30s git / 20s per gh call, env-overridable; `maxBufferBytes` 16 MiB for diff commands, fail-closed on overflow; subprocess failures are IO ⇒ `ArtifactError` exit 2 per the F7 contract, while _content_ problems ⇒ error findings)

| Step               | Command                                                                                                                                                                                                                           | Verified data extracted                                                                                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| resolve base/head  | `git rev-parse --verify <ref>^{commit}` (×2)                                                                                                                                                                                      | oids; unknown ref ⇒ exit 2                                                                                                                                                                                               |
| merge base         | `git merge-base <base> <head>`                                                                                                                                                                                                    | effective base oid for three-dot semantics (matches GitHub PR diff semantics)                                                                                                                                            |
| changed files      | `git diff --name-status --find-renames --no-color <mb> <head>`                                                                                                                                                                    | path, status (A/M/D/R/T), old→new with similarity                                                                                                                                                                        |
| per-file stats     | `git diff --numstat --no-color <mb> <head>`                                                                                                                                                                                       | additions/deletions; binary flag                                                                                                                                                                                         |
| focus hunks        | `git diff --no-color -U3 <mb> <head> -- <focus paths>`                                                                                                                                                                            | unified hunks parsed by an in-repo parser (~120 lines, fixture-tested) into `{old_start, old_lines, new_start, new_lines, lines:[{t:'+'\|'-'\|' ', o?, n?, x}]}`; truncated flag per file when budget hit                |
| commits            | `git log --no-color --format=%H%x1f%an%x1f%aI%x1f%s%x1f%b%x1e --no-merges <mb>..<head>`                                                                                                                                           | commit facts (oid, author name, ISO date, subject, body); merges counted separately via `git rev-list --merges --count`                                                                                                  |
| gh identity        | `gh pr view <n> --repo <r> --json number,title,url,state,isDraft,author,baseRefName,baseRefOid,headRefName,headRefOid,additions,deletions,changedFiles,mergeable,mergeStateStatus,reviewDecision,labels,createdAt,updatedAt,body` | PR identity block; **cross-check**: gh `baseRefOid`/`headRefOid` must equal git-resolved oids when both resolvable, else error finding `VA-WALK-GIT-GH-DIVERGENCE` (the artifact refuses to describe a PR it cannot pin) |
| gh reviews         | `gh pr view <n> --repo <r> --json reviews`                                                                                                                                                                                        | review facts (state, author login, submittedAt, body excerpt)                                                                                                                                                            |
| gh comments        | `gh pr view <n> --repo <r> --json comments`                                                                                                                                                                                       | comment facts (id, author, body) — evidence anchors for findings                                                                                                                                                         |
| gh checks          | `gh pr checks <n> --repo <r> --json bucket,name,state,link,workflow,description`                                                                                                                                                  | check facts with pass/fail/pending bucket                                                                                                                                                                                |
| fallback diff      | `gh pr diff <n> --patch`                                                                                                                                                                                                          | used only when the local repo cannot diff (e.g. shallow clone missing base); collection note records the substitution                                                                                                    |
| optional (phase 2) | `pnpm exec nx show projects --affected --json` or affected graph file                                                                                                                                                             | blast radius; provenance `derived`, method `nx-affected`; only when a workspace is detected (nx.json present)                                                                                                            |

No network claim: `gh` calls hit the network by nature; the adapter inherits the platform's honest posture (like the video engine: "network not neutralized, tooling is locally trusted"). `git` operations are local. Credentials never enter the payload; gh output is data, and only whitelisted fields are copied through.

### 7.3 Determinism contract

- Every array sorted by a canonical key (files by path; commits by `(committedAt, oid)`; hunks in diff order; reviews/comments by gh id; checks by name); `createdAt`/`updatedAt` values from gh are stable per PR state, so payload bytes are stable between collection runs against the same repo/PR state — regenerable, and any change shows up as drift, correctly.
- No wall clock in the payload: `collected_at` goes to the sidecar via `sidecarPatch` (`{ walkthrough: { collected_at, command_receipts } }`), mirroring how `created_at` already lives only in the sidecar.
- Fingerprint = canonical-JSON sha256 of the composed payload (same `fingerprint()` used today), so `source_fingerprints['git-pr']` binds facts+interpretation to the build.
- Diff parsing is deterministic by construction (line-based, no regex backtracking on content).

### 7.4 Interpretation file contract

A workspace-relative JSON file with `{$schema?, executive_summary?, narrative?, file_intents?, walkthrough?, findings?, risk?, verification?, architecture_delta?, dependency_impact?, open_questions?, focus_requests?}` — AJV-validated before merge (its own schema, versioned, documented in `docs/design/pr-walkthrough.md`). The adapter rejects unknown top-level keys (fail closed: an author cannot smuggle a `facts` block in through the interpretation file — wrong-shape input is a usage error, exit 2).

`focus_requests: [{path, why}]` lets the agent steer which files get hunks; the adapter honors it within the caps and emits warning `VA-WALK-FOCUS-DOWNGRADED` when a request exceeds budget (the file keeps summary-only). Default focus when no requests: top 12 files by churn, tie-broken by path, skipping generated/lockfile paths (pattern list: `*.lock`, `*-lock.*`, `*.snap`, `dist/`, `node_modules/`, `*.min.*`).

---

## 8. Payload schema sketch (AJV JSON Schema, draft 2020-12, `pr-walkthrough` v1)

Notes: the project's shared Ajv instance is `new Ajv({ allErrors: true })` on draft 2020-12; `$defs`/`$ref` are supported by that instance (codebase-map simply never needed them; with EvidenceRef reused across six blocks, refs beat 6× duplication — if the team prefers the no-ref convention, inline the two defs). Everything closed with `additionalProperties: false`; authored strings carry maxLengths; budgets enforced in the adapter (§6.2), not the schema.

```jsonc
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "$defs": {
    "oid":       { "type": "string", "pattern": "^[0-9a-f]{40}$" },
    "shortOid":  { "type": "string", "pattern": "^[0-9a-f]{7,40}$" },
    "evidence":  {
      "type": "array", "minItems": 1, "maxItems": 12,
      "items": { "$ref": "#/$defs/evidenceRef" }
    },
    "evidenceRef": {
      "type": "object",
      "oneOf": [
        { "properties": { "kind": { "const": "file" }, "path": { "type": "string", "minLength": 1 },
            "revision": { "enum": ["base", "head"] }, "oid": { "$ref": "#/$defs/oid" },
            "line_start": { "type": "integer", "minimum": 1 },
            "line_end": { "type": "integer", "minimum": 1 } },
          "required": ["kind", "path", "revision", "oid"], "additionalProperties": false },
        { "properties": { "kind": { "const": "commit" }, "oid": { "$ref": "#/$defs/oid" } },
          "required": ["kind", "oid"], "additionalProperties": false },
        { "properties": { "kind": { "const": "diff_hunk" }, "path": { "type": "string" },
            "hunk_index": { "type": "integer", "minimum": 0 } },
          "required": ["kind", "path", "hunk_index"], "additionalProperties": false },
        { "properties": { "kind": { "const": "command" }, "name": { "type": "string", "maxLength": 200 },
            "exit_code": { "type": "integer" }, "output_sha256": { "type": "string", "pattern": "^[0-9a-f]{64}$" },
            "origin": { "enum": ["agent", "adapter"] } },
          "required": ["kind", "name", "origin"], "additionalProperties": false },
        { "properties": { "kind": { "const": "gh" },
            "resource": { "enum": ["pr", "review", "comment", "check"] },
            "id": { "type": "string", "minLength": 1 }, "url": { "type": "string", "maxLength": 300 } },
          "required": ["kind", "resource", "id"], "additionalProperties": false },
        { "properties": { "kind": { "const": "artifact" }, "path": { "type": "string", "minLength": 1 },
            "output_sha256": { "type": "string", "pattern": "^[0-9a-f]{64}$" } },
          "required": ["kind", "path", "output_sha256"], "additionalProperties": false },
        { "properties": { "kind": { "const": "observation" }, "note": { "type": "string", "maxLength": 200 } },
          "required": ["kind", "note"], "additionalProperties": false }
      ]
    },
    "provenance": {
      "type": "object",
      "properties": {
        "kind": { "enum": ["verified", "derived", "authored"] },
        "method": { "type": "string", "enum": [
          "git-diff", "git-log", "git-rev-parse", "gh-api", "diff-parse",
          "directory-rollup", "rename-pairing", "history-coupling", "nx-affected",
          "agent-reasoning" ] },
        "model_note": { "type": "string", "maxLength": 120 }
      },
      "required": ["kind"], "additionalProperties": false,
      "allOf": [ { "if": { "properties": { "kind": { "enum": ["authored"] } } },
                   "then": { "properties": { "method": { "const": "agent-reasoning" } } } } ]
    }
  },
  "properties": {
    "title": { "type": "string", "minLength": 1, "maxLength": 160 },

    "pr": {
      "type": "object",
      "properties": {
        "platform": { "enum": ["github", "gitlab", "none"] },
        "repository": { "type": "string", "pattern": "^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$" },
        "number": { "type": "integer", "minimum": 1 },
        "url": { "type": "string", "maxLength": 300 },
        "title": { "type": "string", "maxLength": 200 },
        "author_login": { "type": "string", "maxLength": 100 },
        "state": { "enum": ["open", "closed", "merged", "draft", "unknown"] },
        "base_ref": { "type": "string" }, "head_ref": { "type": "string" },
        "base_oid": { "$ref": "#/$defs/oid" }, "head_oid": { "$ref": "#/$defs/oid" },
        "merge_base_oid": { "$ref": "#/$defs/oid" },
        "mergeable": { "enum": ["mergeable", "conflicting", "unknown"] },
        "gh_merge_state_status": { "type": "string", "maxLength": 40 },
        "created_at": { "type": "string" }, "updated_at": { "type": "string" },
        "provenance": { "$ref": "#/$defs/provenance" }
      },
      "required": ["platform", "base_oid", "head_oid", "merge_base_oid", "provenance"],
      "additionalProperties": false
    },

    "collection": {
      "type": "object",
      "properties": {
        "adapter": { "const": "git-pr" },
        "notes": { "type": "array", "maxItems": 12,
          "items": { "type": "string", "maxLength": 200 } },
        "provenance": { "$ref": "#/$defs/provenance" }
      },
      "required": ["adapter", "provenance"], "additionalProperties": false
    },

    "facts": {
      "type": "object",
      "properties": {
        "diff_summary": {
          "type": "object",
          "properties": {
            "files_changed": { "type": "integer", "minimum": 0 },
            "additions": { "type": "integer", "minimum": 0 },
            "deletions": { "type": "integer", "minimum": 0 },
            "commits_count": { "type": "integer", "minimum": 0 },
            "merges_count": { "type": "integer", "minimum": 0 },
            "binary_files": { "type": "integer", "minimum": 0 },
            "renames": { "type": "integer", "minimum": 0 },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["files_changed", "additions", "deletions", "commits_count", "provenance"],
          "additionalProperties": false
        },
        "files": { "type": "array", "maxItems": 3000, "items": {
          "type": "object",
          "properties": {
            "id": { "type": "string", "pattern": "^f:.+$" },
            "path": { "type": "string", "minLength": 1 },
            "old_path": { "type": "string" },
            "status": { "enum": ["added", "modified", "deleted", "renamed", "typechange"] },
            "similarity": { "type": "integer", "minimum": 0, "maximum": 100 },
            "additions": { "type": "integer", "minimum": 0 },
            "deletions": { "type": "integer", "minimum": 0 },
            "binary": { "type": "boolean" },
            "directory": { "type": "string" },
            "has_hunks": { "type": "boolean" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["id", "path", "status", "additions", "deletions", "directory", "provenance"],
          "additionalProperties": false } },
        "commits": { "type": "array", "maxItems": 400, "items": {
          "type": "object",
          "properties": {
            "id": { "type": "string", "pattern": "^c:[0-9a-f]{40}$" },
            "oid": { "$ref": "#/$defs/oid" },
            "author_name": { "type": "string", "maxLength": 100 },
            "authored_at": { "type": "string" },
            "subject": { "type": "string", "maxLength": 200 },
            "body_excerpt": { "type": "string", "maxLength": 600 },
            "files": { "type": "array", "maxItems": 200, "items": { "type": "string" } },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["id", "oid", "author_name", "authored_at", "subject", "provenance"],
          "additionalProperties": false } },
        "focus_files": { "type": "array", "maxItems": 20, "items": {
          "type": "object",
          "properties": {
            "path": { "type": "string" },
            "old_path": { "type": "string" },
            "status": { "enum": ["added", "modified", "deleted", "renamed", "typechange"] },
            "truncated": { "type": "boolean" },
            "hunks": { "type": "array", "maxItems": 40, "items": {
              "type": "object",
              "properties": {
                "header": { "type": "string", "maxLength": 200 },
                "old_start": { "type": "integer", "minimum": 0 },
                "old_lines": { "type": "integer", "minimum": 0 },
                "new_start": { "type": "integer", "minimum": 0 },
                "new_lines": { "type": "integer", "minimum": 0 },
                "lines": { "type": "array", "maxItems": 400, "items": {
                  "type": "object",
                  "properties": {
                    "t": { "enum": ["+", "-", " "] },
                    "o": { "type": "integer", "minimum": 0 },
                    "n": { "type": "integer", "minimum": 0 },
                    "x": { "type": "string", "maxLength": 500 }
                  },
                  "required": ["t", "x"], "additionalProperties": false } } },
              },
              "required": ["old_start", "old_lines", "new_start", "new_lines", "lines"],
              "additionalProperties": false } },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["path", "status", "truncated", "hunks", "provenance"],
          "additionalProperties": false } },
        "gh": {
          "type": "object",
          "properties": {
            "reviews": { "type": "array", "maxItems": 200, "items": {
              "type": "object",
              "properties": {
                "id": { "type": "string" },
                "author_login": { "type": "string", "maxLength": 100 },
                "state": { "enum": ["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED", "PENDING"] },
                "submitted_at": { "type": "string" },
                "body_excerpt": { "type": "string", "maxLength": 600 },
                "provenance": { "$ref": "#/$defs/provenance" }
              },
              "required": ["id", "author_login", "state", "provenance"],
              "additionalProperties": false } },
            "comments": { "type": "array", "maxItems": 300, "items": {
              "type": "object",
              "properties": {
                "id": { "type": "string" },
                "author_login": { "type": "string", "maxLength": 100 },
                "body_excerpt": { "type": "string", "maxLength": 800 },
                "provenance": { "$ref": "#/$defs/provenance" }
              },
              "required": ["id", "author_login", "provenance"], "additionalProperties": false } },
            "checks": { "type": "array", "maxItems": 100, "items": {
              "type": "object",
              "properties": {
                "id": { "type": "string" },
                "name": { "type": "string", "maxLength": 120 },
                "bucket": { "enum": ["pass", "fail", "pending", "skipping", "cancel"] },
                "workflow": { "type": "string", "maxLength": 120 },
                "provenance": { "$ref": "#/$defs/provenance" }
              },
              "required": ["id", "name", "bucket", "provenance"], "additionalProperties": false } },
            "review_decision": { "enum": ["APPROVED", "CHANGES_REQUESTED", "REVIEW_REQUIRED", "none"] }
          },
          "additionalProperties": false
        },
        "coupling": { "type": "array", "maxItems": 60, "items": {
          "type": "object",
          "properties": {
            "path_a": { "type": "string" }, "path_b": { "type": "string" },
            "co_changes": { "type": "integer", "minimum": 2 },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["path_a", "path_b", "co_changes", "provenance"], "additionalProperties": false }
        }
      },
      "required": ["diff_summary", "files"],
      "additionalProperties": false
    },

    "interpretation": {
      "type": "object",
      "properties": {
        "executive_summary": {
          "type": "object",
          "properties": {
            "text": { "type": "string", "minLength": 40, "maxLength": 1200 },
            "risk_level": { "enum": ["minimal", "low", "medium", "high", "critical"] },
            "review_effort": { "type": "integer", "minimum": 1, "maximum": 5 },
            "merge_readiness": { "enum": ["no_concerns_found", "needs_review", "changes_required"] },
            "evidence": { "$ref": "#/$defs/evidence" },
            "fact_refs": { "type": "array", "maxItems": 30, "items": { "type": "string" } },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["text", "provenance"], "additionalProperties": false
        },
        "narrative": { "type": "array", "maxItems": 60, "items": {
          "type": "object",
          "properties": {
            "commit_oids": { "type": "array", "minItems": 1, "maxItems": 10,
              "items": { "$ref": "#/$defs/oid" } },
            "phase_label": { "type": "string", "maxLength": 80 },
            "text": { "type": "string", "minLength": 20, "maxLength": 600 },
            "evidence": { "$ref": "#/$defs/evidence" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["commit_oids", "text", "provenance"], "additionalProperties": false } },
        "file_intents": { "type": "array", "maxItems": 80, "items": {
          "type": "object",
          "properties": {
            "path": { "type": "string", "minLength": 1 },
            "intent": { "type": "string", "minLength": 10, "maxLength": 400 },
            "evidence": { "$ref": "#/$defs/evidence" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["path", "intent", "provenance"], "additionalProperties": false } },
        "walkthrough": { "type": "array", "maxItems": 30, "items": {
          "type": "object",
          "properties": {
            "step": { "type": "integer", "minimum": 1 },
            "title": { "type": "string", "maxLength": 120 },
            "text": { "type": "string", "minLength": 20, "maxLength": 600 },
            "paths": { "type": "array", "maxItems": 6, "items": { "type": "string" } },
            "finding_ids": { "type": "array", "maxItems": 6, "items": { "type": "string" } },
            "evidence": { "$ref": "#/$defs/evidence" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["step", "title", "text", "provenance"], "additionalProperties": false } },
        "findings": { "type": "array", "maxItems": 60, "items": { "$ref": "#/$defs/finding" } },
        "risk": {
          "type": "object",
          "properties": {
            "overall": { "enum": ["low", "typical", "high", "very_high"] },
            "areas": { "type": "array", "maxItems": 8, "items": {
              "type": "object",
              "properties": {
                "area": { "enum": ["verification", "impact", "rollback", "security",
                                   "data-integrity", "performance", "compatibility", "operability"] },
                "level": { "enum": ["low", "medium", "high"] },
                "text": { "type": "string", "maxLength": 400 },
                "evidence": { "$ref": "#/$defs/evidence" }
              },
              "required": ["area", "level", "text"], "additionalProperties": false } },
            "regression_analysis": { "type": "string", "maxLength": 1200 },
            "rollback_notes": { "type": "string", "maxLength": 600 },
            "evidence": { "$ref": "#/$defs/evidence" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["overall", "provenance"], "additionalProperties": false
        },
        "verification": {
          "type": "object",
          "properties": {
            "commands": { "type": "array", "maxItems": 20, "items": {
              "type": "object",
              "properties": {
                "name": { "type": "string", "maxLength": 200 },
                "exit_code": { "type": "integer" },
                "output_sha256": { "type": "string", "pattern": "^[0-9a-f]{64}$" },
                "note": { "type": "string", "maxLength": 200 }
              },
              "required": ["name", "exit_code"], "additionalProperties": false } },
            "coverage_notes": { "type": "string", "maxLength": 800 },
            "not_reviewed": { "type": "array", "maxItems": 100, "items": { "type": "string" } },
            "evidence": { "$ref": "#/$defs/evidence" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["provenance"], "additionalProperties": false
        },
        "architecture_delta": {
          "type": "object",
          "properties": {
            "before": { "$ref": "#/$defs/moduleMap" },
            "after":  { "$ref": "#/$defs/moduleMap" },
            "changed_node_ids": { "type": "array", "maxItems": 60, "items": { "type": "string" } },
            "text": { "type": "string", "maxLength": 800 },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["before", "after", "provenance"], "additionalProperties": false
        },
        "dependency_impact": {
          "type": "object",
          "properties": {
            "added": { "type": "array", "maxItems": 100, "items": { "type": "string", "maxLength": 120 } },
            "removed": { "type": "array", "maxItems": 100, "items": { "type": "string", "maxLength": 120 } },
            "affected_projects": { "type": "array", "maxItems": 100, "items": { "type": "string" } },
            "evidence": { "$ref": "#/$defs/evidence" },
            "provenance": { "$ref": "#/$defs/provenance" }
          },
          "required": ["provenance"], "additionalProperties": false
        },
        "open_questions": { "type": "array", "maxItems": 20,
          "items": { "type": "string", "minLength": 10, "maxLength": 300 } }
      },
      "required": ["executive_summary"],
      "additionalProperties": false
    },

    "budget": {
      "type": "object",
      "properties": {
        "payload_bytes": { "type": "integer", "minimum": 0 },
        "focus_bytes": { "type": "integer", "minimum": 0 },
        "truncated_sections": { "type": "array", "maxItems": 20, "items": { "type": "string" } }
      },
      "required": ["payload_bytes"], "additionalProperties": false
    }
  },
  "required": ["title", "pr", "collection", "facts", "interpretation", "budget"],
  "additionalProperties": false,

  "$defs+finding": {
    "type": "object",
    "properties": {
      "id": { "type": "string", "pattern": "^F-[0-9]{3}$" },
      "title": { "type": "string", "minLength": 10, "maxLength": 160 },
      "detail": { "type": "string", "minLength": 10, "maxLength": 600 },
      "severity": { "enum": ["critical", "major", "minor", "info"] },
      "confidence": { "enum": ["high", "medium", "low"] },
      "status": { "enum": ["open", "confirmed", "addressed", "acknowledged"] },
      "areas": { "type": "array", "maxItems": 4, "items": { "enum": [
        "correctness", "security", "data-integrity", "performance",
        "maintainability", "stability", "accessibility", "tests" ] } },
      "evidence": { "$ref": "#/$defs/evidence" },
      "fact_refs": { "type": "array", "maxItems": 10, "items": { "type": "string" } },
      "suggestion": { "type": "string", "maxLength": 300 },
      "provenance": { "$ref": "#/$defs/provenance" }
    },
    "required": ["id", "title", "detail", "severity", "confidence", "status", "evidence", "provenance"],
    "additionalProperties": false
  },
  "$defs+moduleMap": {
    "type": "object",
    "properties": {
      "nodes": { "type": "array", "maxItems": 40, "items": {
        "type": "object",
        "properties": {
          "id": { "type": "string", "minLength": 1 },
          "label": { "type": "string", "minLength": 1, "maxLength": 64 },
          "kind": { "enum": ["app", "lib", "tool", "infra", "e2e", "external", "module"] },
          "changed": { "type": "boolean" }
        },
        "required": ["id", "label", "kind"], "additionalProperties": false } },
      "edges": { "type": "array", "maxItems": 80, "items": {
        "type": "object",
        "properties": {
          "from": { "type": "string" }, "to": { "type": "string" },
          "relation": { "enum": ["added", "removed", "unchanged"] },
          "provenance": { "$ref": "#/$defs/provenance" }
        },
        "required": ["from", "to", "relation"], "additionalProperties": false } },
      "boundaries": { "type": "array", "maxItems": 10, "items": {
        "type": "object",
        "properties": {
          "id": { "type": "string", "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$" },
          "label": { "type": "string", "maxLength": 64 },
          "wraps": { "type": "array", "minItems": 2, "items": { "type": "string" } }
        },
        "required": ["id", "label", "wraps"], "additionalProperties": false } },
      "layout": {
        "type": "object",
        "properties": {
          "algorithm": { "const": "elk-layered" },
          "options": { "type": "object", "additionalProperties": true, "required": [] }
        },
        "required": ["algorithm", "options"], "additionalProperties": false }
    },
    "required": ["nodes", "edges", "layout"], "additionalProperties": false
  }
}
```

(The two `"$defs+…"` blocks are `$defs.finding` and `$defs.moduleMap`; flattened here for readability — the real schema nests them under `$defs`.)

Semantic checks beyond AJV (in `parsePrWalkthroughPayload`, mirroring `validateBoundaryReferences` of codebase-map): finding-id uniqueness; walkthrough `step` uniqueness/strictly ascending; moduleMap edge endpoints must exist in its own nodes; architecture `changed_node_ids` ⊆ after-nodes; boundaries wrap known nodes (reuse the boundary rules verbatim); evidence `line_end ≥ line_start`; `budget.payload_bytes` recomputed and compared by the adapter.

### Relationship provenance (no fabricated code relationships)

Every code relationship in the payload lives in exactly one of:

- `facts.focus_files[].hunks` — verified (parsed diff);
- `architecture_delta.*.edges[].provenance` — each edge names its `method`: `git-diff`/`nx-affected` for derived edges, `agent-reasoning` for inferred ones. The renderer renders inferred edges dashed with an "inferred" label — an inferred edge cannot masquerade as a measured one because the enum is per-edge and closed;
- `facts.coupling` — derived with `method: "history-coupling"`, always labeled "correlation, not causation" in the UI legend.

There is no schema location where a relationship can exist without a `provenance.method`, and `agent-reasoning` edges are visually distinct. That is the anti-fabrication design: not "trust the agent", but "make every relationship carry its measurement name".

---

## 9. Renderer UX composition (`pr-walkthrough-html`)

Follows the codebase-map renderer precedent exactly: string-template serialization, inline `<style>`, `script#va-metadata` + `script#va-payload` (canonical-JSON with `<` escaped), vanilla JS runtime in one inline `<script>`, ELK layout pre-computed at build time (for architecture maps), no fetch/no storage/no external anything; all UI strings English (`lang="en"`).

### 9.1 Section layout (single scroll page, sticky header, left TOC on ≥ 1100px)

1. **Header** — title; identity chips from `pr` (repo#n as text, base…head short oids, state, draft flag); stat strip rendered **only from `facts.diff_summary`** (files, +adds −dels, commits, checks pass/fail counts); provenance legend (three chips: Verified / Derived / Authored with distinct shapes: filled dot / outlined dot / hollow square — color never the sole carrier).
2. **Overview** — executive summary text (badged Authored) beside a "at a glance" panel (risk level, review effort 1–5, merge readiness enum, top-3 findings by severity), open questions list (explicit "what this walkthrough could not determine").
3. **Commit timeline** — verified commit list (oid, author, date, subject) with authored narrative entries interleaved by `commit_oids` anchors; quote probing guarantees displayed quotes match the cited text.
4. **Directory impact** — derived rollup table (directory, files, +/−, dominant status) with inline bar glyphs; sortable, keyboard-accessible (`aria-sort`); acts as the drill-down entry into files.
5. **Architecture before/after** (when `architecture_delta` present) — two ELK-rendered SVG maps (positions pre-computed at build), toggle Before/After/Overlay; `changed` nodes highlighted; `relation: added|removed` edges drawn solid/dashed-crossed; `agent-reasoning` edges dotted with tooltip "inferred — not measured". Keyboard: arrow-key pan + +/− zoom alternative to pointer gestures (WCAG 2.5.7).
6. **Dependency impact & blast radius** — added/removed dependency lists (from package-lock/package.json file facts; derived), affected projects table (nx-affected when present, else omitted with a collection note — never an invented list).
7. **Findings** — grouped severity → confidence; each card: title, detail, severity/confidence/status badges, area tags, evidence list; click/Enter opens the **evidence drawer** (see 9.2) showing each ref's probe receipt ("commit 8b3fc2e — verified in history", "file at head:812–840 — verified, intersects hunk #2", "command `pnpm vitest run` — agent-reported, exit 0", "observation — unanchored"). Count of unanchored-claim warnings surfaced at group level.
8. **Risk & regression** — overall level + up to 8 area rows (Linear-style), regression analysis text, rollback notes — all badged Authored with their evidence links.
9. **Tests & verification** — gh checks table (Verified; bucket chip), agent-run commands with exit codes (clearly split: CI-verified vs agent-reported), `not_reviewed` list (Qodo-style coverage honesty), coverage notes.
10. **Reviewer walkthrough** — numbered steps; each step links to paths + findings; J/K (and arrow keys) step through; Enter jumps to the file's hunk view or the finding; a progress indicator ("step 3 of 12"). This is the Linear-Guides analogue.
11. **Files & diffs** — full file table (status/directory filters, local-only "viewed" checkboxes, count chips); rows with `has_hunks` expand inline unified diff (focus files); rows without show "hunks not embedded — outside focus budget" honestly. Diff lines carry +/− glyphs, tinted backgrounds with AA contrast, and `old/new` line numbers; deleted/added state never encoded by color alone.
12. **Footer** — collection notes (adapter notes: gh unavailable, diff fallback used, truncations), generator version, provenance legend repeat, trust-model one-liner ("Verified facts were collected by the git-pr adapter; authored sections are AI interpretation and must be judged as claims.").

PR/commit URLs render as plain text (never anchors) — the HTML validator forbids external hrefs; copying is on the reviewer.

### 9.2 Shared interaction primitives (new module `src/renderers/html-runtime/`, compiled into each renderer's output — single source, per-artifact bytes, zero runtime deps)

| Primitive                    | Responsibility                                                                        | WCAG notes                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `dom.ts`                     | element factory, textContent-only setters, attr escape reuse                          | no innerHTML anywhere (mXSS surface stays zero-by-construction) |
| `drawer.ts`                  | side panel with `role="dialog"`, `aria-modal`, focus trap, Escape close, focus return | 2.4.3, 2.5.3                                                    |
| `chips.ts`                   | severity/confidence/provenance/status badges                                          | distinct glyph shapes per state                                 |
| `tabs.ts`                    | ARIA APG tabs (before/after/overlay)                                                  | roving tabindex, arrow keys                                     |
| `table.ts`                   | sortable table, `aria-sort`, keyboard header activation                               | 2.1.1                                                           |
| `filter.ts`                  | filter chips + live count (`aria-live="polite"`)                                      | 4.1.3                                                           |
| `keynav.ts`                  | shortcut registry (/, j, k, Enter, Escape), `:focus-visible`-only styling             | 2.1.1, 2.4.7                                                    |
| `drawer`/`keynav`            | target size ≥ 24×24 px on all controls                                                | 2.5.8                                                           |
| pan/zoom (architecture maps) | wheel + pointer drag **plus** arrow-key/+−-key alternative                            | 2.5.7                                                           |

The codebase-map renderer keeps its inline runtime for now; migrating it onto this module is a later, separate change (not W1 scope). a11y statement: the target is WCAG 2.2 AA — color contrast ≥ 4.5:1 for text (severity colors chosen on white per the Ecoma dataviz palette, verified in the ui-foundation contrast tooling precedent), visible focus (2.4.11/2.4.13 via focus-visible outlines), no content flash/motion (reduced-motion trivially satisfied), headings hierarchy h1→h2 per section, all tables with `th scope`, no time limits, `prefers-reduced-motion` respected by the single transition (opacity only).

Visual language: identical to the existing codebase map (system-ui, flat colors, 1px slate borders, white background, `color-scheme: light`) — no gradients, glassmorphism, or decorative animation (explicit constraint; matches Linear Method's "simple first, then powerful").

---

## 10. Evidence / provenance mapping (capability → source)

| Capability (mission list)                     | Payload location                                                                                                                                                         | Provenance                                                                                                               | Primary data source                |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| PR overview + executive summary               | `interpretation.executive_summary` + `facts.diff_summary` + `pr`                                                                                                         | authored + verified                                                                                                      | git rev-parse/log + gh pr view     |
| Changed files & directory impact map          | `facts.files` + derived `directory` rollups (renderer-side computation over verified rows is also acceptable; rollups in payload are `derived/method: directory-rollup`) | verified + derived                                                                                                       | git diff --name-status/--numstat   |
| Before/after architecture visualization       | `interpretation.architecture_delta`                                                                                                                                      | authored nodes/edges carry per-edge provenance (`nx-affected`/`git-diff` when measured, `agent-reasoning` when inferred) | agent + optional nx affected       |
| Dependency impact & blast radius              | `interpretation.dependency_impact` (+ `facts.files` manifest diffs)                                                                                                      | derived from manifest file facts + authored affected-list                                                                | git diff of manifests; nx affected |
| Commit timeline & development narrative       | `facts.commits` + `interpretation.narrative`                                                                                                                             | verified + authored (quote-probed)                                                                                       | git log                            |
| Code flow / data flow changes                 | `architecture_delta` edges + `file_intents`                                                                                                                              | per-edge provenance; flow claims are authored + evidence-linked                                                          | agent over hunks                   |
| Important code changes with source navigation | `facts.focus_files` hunks + `file_intents` + files table                                                                                                                 | verified hunks + authored intents                                                                                        | git diff -U3                       |
| Review findings by severity & confidence      | `interpretation.findings`                                                                                                                                                | authored, mandatory evidence, status/confidence enums                                                                    | agent over facts                   |
| Risk assessment & regression analysis         | `interpretation.risk` (areas enum ≤ 8)                                                                                                                                   | authored, evidence-linked                                                                                                | agent                              |
| Test coverage & verification evidence         | `facts.gh.checks` (verified) + `interpretation.verification` (agent-reported commands + `not_reviewed`)                                                                  | verified + agent-reported, visually separated                                                                            | gh pr checks + agent runs          |
| Reviewer-oriented walkthrough                 | `interpretation.walkthrough`                                                                                                                                             | authored, path/finding refs probed                                                                                       | agent                              |
| Animated video walkthrough (later phase)      | new renderer pair `(pr-walkthrough, mp4)` reusing hyperframes; out of W1 scope                                                                                           | —                                                                                                                        | —                                  |

---

## 11. Proposed core deltas (exact, minimal)

All files below are read-only for W1; these are proposed diffs, not applied changes.

1. **`src/domain/types.ts`** — extend the `SourceRef` union:
   ```ts
   | {
       kind: 'git-pr';
       base: string;
       head: string;
       interpretation: string;
       repository?: string;
       prNumber?: number;
     }
   ```
   Add to `ArtifactTypeEntry`: `readonly requiredSourceTypes?: readonly string[]` (additive, optional; no existing entry changes behavior).
2. **`src/domain/registry.ts`** — no change needed (the new field rides on `ArtifactTypeEntry`).
3. **`src/domain/build.ts`** — after adapter load: if `entry.requiredSourceTypes` is defined and `adapterOutput.provenance.sourceType` is not in it, emit error finding `VA-SOURCE-TYPE-DISALLOWED` (mirrors the existing error-finding abort path; keeps the invariant "this type's facts must come from this collector" at build time, not convention).
4. **`src/commands/validate.ts`** (+ shared check function in `domain/artifact-files.ts` or `commands/shared.ts`) — validate-time mirror of (3): a sidecar whose `artifact_type` declares `requiredSourceTypes` must list ≥ 1 matching `sources[].source_type`, else error `VA-SOURCE-TYPE-DISALLOWED`. This is the durable gate for artifacts found in the wild (a hand-built inline payload plus a doctored build is already out of threat model, but a plain inline build must not _validate_).
5. **`src/domain/codes.ts`** — add: `VA-WALK-EVIDENCE-COMMIT`, `VA-WALK-EVIDENCE-FILE`, `VA-WALK-EVIDENCE-LINE`, `VA-WALK-EVIDENCE-HUNK`, `VA-WALK-EVIDENCE-GH`, `VA-WALK-EVIDENCE-ARTIFACT`, `VA-WALK-EVIDENCE-COMMAND`, `VA-WALK-QUOTE-MISMATCH`, `VA-WALK-UNKNOWN-FACT-REF`, `VA-WALK-FOCUS-UNKNOWN`, `VA-WALK-FOCUS-DOWNGRADED` (warning), `VA-WALK-UNANCHORED-CLAIM` (warning), `VA-WALK-PAYLOAD-OVERSIZE`, `VA-WALK-GIT-GH-DIVERGENCE`, `VA-SOURCE-TYPE-DISALLOWED`.
6. **`src/commands/build.ts`** — accept `--source-type git-pr` with `--base`, `--head`, `--interpretation` (required trio), optional `--repository`, `--pr`; reject positional source for this type (mirror nx-graph handling); compose the SourceRef.
7. **`src/index.ts`** — register `prWalkthroughArtifactType` (`requiredSourceTypes: ['git-pr']`), `gitPrSourceAdapter`, `prWalkthroughHtmlRenderer`; reuse `htmlOutputValidator` (no new validator).
8. **New files (adapter-layer, no core changes)**:
   - `src/domain/types/pr-walkthrough.ts` — schema + `parsePrWalkthroughPayload` + fixtures + `PR_WALKTHROUGH_AUTHORING_REF`;
   - `src/sources/git-pr.ts` — collector + probe suite + diff parser (`src/sources/git-diff-parse.ts`, fixture-tested);
   - `src/renderers/pr-walkthrough-html.ts` — renderer;
   - `src/renderers/html-runtime/*.ts` — shared primitives (§9.2);
   - `tests/git-pr.test.ts` — integration test against a fixture git repo created in a temp dir (real `git` + `git init` fixture; per repo test policy this is an integration test: real infrastructure, isolated, reproducible);
   - `tests/pr-walkthrough-build.test.ts` — end-to-end build/validate on the fixture repo.
9. **`.agents/skills/visual-artifacts/SKILL.md`** — new workflow section: Step 2b "PR walkthrough": (a) run the collector first — the agent never hand-writes facts; (b) author the interpretation file against `tools/cli/visual-artifacts/docs/design/pr-walkthrough.md` (authoringRef) with every claim evidence-cited; (c) build with `--source-type git-pr …`; (d) validate; (e) reader check; hard rules: never build `pr-walkthrough` through `inline` (it will fail validation by design), never edit generated artifacts, treat authored sections as claims when reading.
10. **`tools/cli/visual-artifacts/docs/design/pr-walkthrough.md`** (new authoring reference) + **`docs/design/contracts.md`** (append a payload-schema section + the trust-model paragraph; per Documentation Ownership, contracts.md stays the owner of shared contracts).

Dependency budget: **zero new runtime dependencies**. Alternatives considered: `octokit` (rejected — `gh` CLI is already authenticated, subprocess matches the nx-graph precedent, keeps repo data out of the Node heap); a unified-diff npm parser (e.g. `diff` / `parse-diff`) (rejected — one bounded parser with fixtures is ~120 lines and we control truncation semantics; per workspace discipline, never add a dependency for a few lines); mermaid/ELK-in-browser (rejected — ELK is already a build-time dep and runs in Node, browser rendering stays pre-computed SVG; mermaid violates determinism/size and would need sink waivers).

---

## 12. Large-PR payload size strategy (recap)

- **Layer 1 (always)**: one summary row per changed file (≤ 3000 rows; beyond that the adapter emits a collection note and requires narrowing `base..head` — a 5000-file PR is not a review unit, per Google small-CL guidance).
- **Layer 2 (focus)**: hunks only for ≤ 20 focus files, ≤ 40 hunks/file, ≤ 400 lines/hunk, per-file ≤ 16 KiB, global ≤ 256 KiB; agent steers via `focus_requests`, adapter caps and warns.
- **Layer 3 (prose)**: authored strings carry hard maxLengths (executive summary 1200 chars, findings 60 × 600, narrative 60 × 600, steps 30 × 600).
- **Hard cap**: canonical payload ≤ 768 KiB ⇒ `VA-WALK-PAYLOAD-OVERSIZE` error, build aborts (fail closed, no silent truncation of a "verified" block — silent truncation is the failure mode we criticized in §2).
- **Renderer honesty**: every truncated scope is listed in `budget.truncated_sections` and shown in the footer; files outside focus show "not embedded" instead of a fake diff.

## 13. Determinism and validation recap

- Payload contains no wall clock; `collected_at` + command receipts live in `sidecarPatch` (e.g. `{ walkthrough: { collected_at } }` — renderer-defined patch keys are already allowed by the sidecar ownership contract F10).
- Byte-identity: same repo/PR state + same interpretation file + same generator version ⇒ byte-identical output (ELK pre-layout, canonical JSON, sorted arrays).
- Drift: new commit, new review, or check-state change ⇒ fingerprint change ⇒ `; drift: git-pr` in build output — the Graphite "PR versions" idea, build-time edition.
- Output validation: existing html gates apply unchanged (canonical CSP, sink scan, external refs, metadata binding, sidecar hash). Payload content (diff text, gh bodies, authored prose) is untrusted input flowing into `serializeEmbeddedJson` (F1 `</script>` breakout protection) and `textContent`-only DOM construction — the mXSS residual is disclosed as today.

---

## 14. Risks, limits, open questions

**Top risks**

1. **Interpretation truthfulness is only partially checkable.** Probes verify existence/consistency (commits, files-at-oid, hunk intersection, quotes, fact refs) but cannot verify that "this adds a null check" describes what the hunk does. Mitigations: provenance chips, mandatory evidence, unanchored warnings, `model_note`, sidecar binding, and a renderer that never lets authored text borrow verified styling. Residual disclosed in footer + skill. (Highest-impact residual: wrong _explanation_ attached to _real_ evidence.)
2. **git/gh divergence and environment fragility.** The worktree may lack the PR head (unfetched branch) or base (shallow clone); gh may be unauthenticated or rate-limited. Mitigations: oid cross-check (`VA-WALK-GIT-GH-DIVERGENCE`), `gh pr diff` fallback with a collection note, explicit "checks unavailable" states, IO failures as exit 2 with precise messages — never a silently partial "verified" block.
3. **Payload bloat on genuinely large PRs.** Budgets fail closed rather than degrade silently, which means a 4000-line mechanical refactor PR can refuse to build at default focus. Mitigations: `focus_requests`, directory-level rollups, per-file budgets, env override — plus the honest position that such PRs should be split (Google small-CL), which the artifact can say in its overview.

**Limits**

- GitHub-first collection. GitLab MR collection (same schema, `platform: "gitlab"`, collector via `glab`/REST) is schema-ready but not designed in detail here — open question for a later workstream.
- Monorepo blast radius via `nx affected` requires an Nx workspace at `workspaceRoot`; standalone repos get dependency facts from manifests only.
- No live re-check: the artifact is a snapshot; freshness is the reviewer's job (sidecar `created_at` + drift on rebuild). Deliberate.
- Author email/login privacy: commit author names and gh logins are public-by-nature repo data; still, only names/logins are included, no emails (git `%an` not `%ae`).

**Open questions for review**

1. `requiredSourceTypes` enforcement placement: build-time only (cheap) vs build + validate (durable)? Proposal: both; cost is ~20 lines total.
2. Should `facts.files` rows be capped at 3000 or computed from a byte budget instead? (Row cap is simpler; byte budget is fairer across long paths.)
3. Do we want the coupling mining (history co-change) in v1 or deferred with `nx-affected` to phase 2? (Leaning: defer both; v1 ships with facts/narrative/findings/risk/walkthrough/hunks only.)
4. Architecture before/after in v1 or phase 2? (Leaning: phase 2 — it needs the agent to author module maps well, and the renderer needs the ELK overlay mode; shipping v1 without it keeps the first slice small.)
5. Interpretation file schema versioning: reuse `payloadSchemaVersion` machinery with a separate version field inside the interpretation file (`interpretation_schema_version: 1`)? (Leaning: yes, own field, validated by the adapter.)

## 15. Phasing

- **W1/v1 (this proposal)**: type + collector + probes + schema + renderer sections 1–4, 7–12 (no architecture maps, no coupling, no nx-affected), skill + contracts docs, fixture-repo integration tests.
- **Phase 2**: `architecture_delta` (ELK overlay), `coupling` mining, nx-affected blast radius, GitLab collector.
- **Phase 3**: `(pr-walkthrough, mp4)` video renderer via hyperframes — an animated narrative over the same payload (the payload already contains the ordered walkthrough steps; the video renderer consumes steps + hunks as scene inputs). Trust model carries over: only verified blocks may appear unqualified; authored narration must carry the authored badge in-frame.
- **Later**: migrate codebase-map renderer onto `html-runtime` primitives; shared evidence-schema extraction with the report type once W2 lands.

## 16. Test plan sketch (per repo test policy)

- Unit (colocated `*.test.ts`, file-isolated): diff parser (`git-diff-parse.test.ts` — fixtures with renames, binary, hunks, CRLF, truncated hunk); `parsePrWalkthroughPayload` semantic checks; interpretation-file schema rejection cases; budget computations.
- Integration (`tests/`): `git-pr.test.ts` — builds a fixture repo in a temp dir (deterministic commits via fixed `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE`, `gitEnv()`), runs the collector against it; asserts facts, probe findings on corrupted interpretation (dangling commit, wrong line range, quote mismatch), divergence error, oversize error.
- E2E-adjacent: `tests/pr-walkthrough-build.test.ts` drives the real `build()` → html validator → sidecar on the fixture repo; validate/inspect round-trip.
- Renderer: deterministic-bytes test (two renders ⇒ identical Uint8Array), a11y smoke assertions in DOM (roles present, headings ordered), and the standard html-validator failure fixtures per gate.

## 17. Source URL index

GitHub: docs.github.com/en/pull-requests/get-started/about-pull-requests · /pull-requests/reference/pull-request-reviews · /pull-requests/how-tos/review-pull-requests/reviewing-proposed-changes-in-a-pull-request · /pull-requests/how-tos/review-pull-requests/reviewing-stacked-pull-requests · /copilot/how-tos/copilot-agents/use-copilot-code-review · /copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/code-review · /code-security/how-tos/manage-security-alerts/manage-code-scanning-alerts/triage-alerts-in-pull-requests · github.blog/changelog/2026-12-09-filter-comments-by-severity-in-copilot-code-review-ga/ · raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.json

GitLab: docs.gitlab.com/user/project/merge_requests/ · …/merge_requests/changes/ · …/merge_requests/widgets/ · …/merge_requests/reports/ · …/merge_requests/reviews/ · …/merge_requests/duo_in_merge_requests/ · …/application_security/sast/ · …/analytics/merge_request_analytics/ · …/ci/review_apps/ · …/api/merge_requests/ · …/api/merge_request_approvals/ · …/api/discussions/

Graphite: graphite.dev/docs/llms.txt · /docs/pr-page-overview · /docs/ai-reviews · /docs/ai-review-comments · /docs/graphite-merge-queue · /docs/use-pr-inbox · /docs/pull-request-versions · /docs/best-practices-for-reviewing-stacks · /docs/mergeability-status-check · /docs/get-started

CodeRabbit: docs.coderabbit.ai/guides/code-review-overview.md · /pr-reviews/walkthroughs.md · /pr-reviews/review-style.md · /pr-reviews/formal-verification.md · /pr-reviews/status-check.md · /management/plans.md · /overview/architecture.md (content not fetched — unverified)

Greptile: greptile.com/docs/how-greptile-works/graph-based-codebase-context.md · /docs/introduction.md · /docs/code-review/first-pr-review.md · /docs/code-review/review-tiers.md · /docs/api-reference/run-a-review.md

Qodo/PR-Agent: docs.pr-agent.ai/commands/describe/ · /commands/review/ · /core-abilities/compression_strategy/ · github.com/qodo-ai/pr-agent (README + pr_agent/settings/configuration.toml)

Linear: linear.app/docs/github-integration · /docs/reviews · /method/introduction · /quality

DX/research: getdx.com/dx-core-4/ · /sdlc-analytics/ · docs.getdx.com · google.github.io/eng-practices/review/developer/small-cls.html · microsoft.com/en-us/research/publication/expectations-outcomes-and-challenges-of-modern-code-review/ · research.google/pubs/modern-code-review-a-case-study-at-google/ (SmartBear/Cisco numbers unverified — canonical page 404 as of 2026-12-10)
