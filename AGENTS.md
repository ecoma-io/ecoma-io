# Repository Instructions

The project is a polyglot monorepo (Go, Rust, TypeScript) managed with Nx. The entire repository is referred to as a "workspace", which contains individual projects — defined as "Nx projects" — explicitly declared via `project.json` files. Projects are organized into their own distinct directories and do not nest within one another, with the exception of the workspace itself, which serves as the root project. Ensure that the `metadata` block within each project's `project.json` is fully populated (description, purpose, responsibilities, non-responsibilities).

## Repository layout

- `.agents`: single source of truth for agent skills. `devtools install` syncs it into the generated `.claude/` and `.opencode/` mirrors — never edit the mirrors; edit `.agents/` and run the sync.
- `.opengrep`: repository-owned OpenGrep security rules, fixtures, and enforcement policy.
- `.github`: GitHub repository configuration — entry-point workflows, internal reusable
  workflows, and composite actions (Nx project `github`).
- apps: deployment units — webapp, mobile app, microservices.
  - webs: web apps
  - services: microservices
  - jobs: jobs
- know: knowledge engine artifacts — canonical artifacts, proposals, evidence
  and baselines; see the `knowledge-engine` skill. The engine is
  context-agnostic, so the directory is populated only by real knowledge.
- libs: shared libraries.
  - enginnering: libraries for internal tools
  - ui: ui libraries using for build apps or internal tools
  - foundation: sharing libraries for other projects, including the
    `business-primitives` and `executor-primitives` kernels that every context
    builds on
  - contexts: bounded contexts of the domain foundation, each split into the
    three layers `business`, `executor`, `infrastructure` as sibling Nx
    projects tagged `layer:*`; the `application` composition root lives in the
    deploying service under `apps/services` (one service may compose several
    contexts); see the `domain-foundation` skill.
- iac: infrastructure container images or IaC.
- tools: internal tooling and plugins.
- e2e: E2E test projects.

## Engineering Discipline

- Solve the whole problem with the least new code; take the first option that fully works.
- Before writing: read the task and the code it touches; list every place the change must reach (callers, tests, fixtures, config, exports) and what it could break. That is scope; extra features are not.
- Push back on any part of a request the need does not justify; name what you skip in one line.
- Prefer what exists, in order: a pattern or helper already in the codebase, the standard library or platform, an installed dependency. Never add a dependency for a few lines.
- The shortest working diff wins; a one-liner that needs decoding is not short.
- Be lazy about the solution, never about the change: finish every part the task needs, including callers, tests, and fixtures it breaks.
- Bug fix: grep every caller before editing; fix the root cause once in shared code.
- Between options of equal size, take the one correct on edge cases.
- Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility, anything the user asked for.

## Language Invariants

English everywhere except the closed list of Vietnamese surfaces below. Test titles, markdown headings, runtime string literals in `.ts`/`.js`/`.vue`/`.go`/`.rs`, and the prose (paragraphs, table cells, frontmatter) of `**/AGENTS.md` files and `.agents/{skills,agents}/**/*.md` are lint-enforced English-only: write English on the first draft and let lint catch drift.

Developer-authored comments and doc prose are Vietnamese that keeps English technical terms as-is (that is why the validator is vi-en, not vi-only): code comments/JSDoc/TSDoc in `.ts`/`.js`/`.vue`/`.go`/`.rs`, comments in yaml, toml, jsonc, Dockerfile and dotenv files, and body prose of other `.md` docs. Headings in every `.md` file stay English. The `language-policy` CLI enforces a minimum 30% Vietnamese per adjacent comment block and per markdown prose block — write Vietnamese on the first draft and let lint catch drift. Where lint cannot see — migration `COMMENT ON`, opengrep messages, branch names, issue titles — apply the rule yourself (PR titles are commitlint-validated in CI, see Ship).

Inside Vietnamese prose, issue titles, PR titles, branch names, file paths, error codes, and technical/domain terminology stay English; never translate when translation costs precision. Do not translate existing content just because this policy is new; apply on write/edit. Migration `COMMENT ON` may be rewritten in place (product not shipped; no forward-fix migration needed).

English-mandated surfaces (agent/LLM-facing text) are ignored by the `language-policy` CLI through the `ignore` globs in `language-policy.json` at the workspace root: `**/AGENTS.md`, `**/.agents/**`, `**/.github/**`, `**/.code-review/rules/**`, and the embedded LLM review-rule prompts under `tools/cli/code-review/internal/rules/docs/**` (see the AGENTS.md in that directory). Universal false positives (test files, snapshots, fixtures, locales, validator wordlists) are ignored by built-in defaults and need no config entry.

> Exemptions: (Vietnamese fine in any locale — never "fix" these): product i18n strings (`apps/**/{locales|i18n}/*`, `vi:` keys, locale labels such as `Tiếng Việt`); test fixtures/sample data simulating user content (not test titles, not assertions on dev-authored output, not dev-written `Error`/`throw`); Github issues/pr template fields shown to a person.

## Policies

### Code Comments

**Default: zero discretionary code comments.**

Agents MUST NOT add explanatory comments, regardless of perceived usefulness. Code must communicate its intent through naming, types, contracts, structure, and tests.

Forbidden:

- Explaining what code does, how it works, or why an implementation was chosen.
- Restating function, class, variable, or type names.
- Explaining business logic or domain invariants in source comments.
- TODO/FIXME/HACK notes and commented-out code.
- Historical context, authorship, implementation chronology, PR, Epic, Issues or commit references.

The ONLY discretionary source comments permitted are technical justifications attached to diagnostic suppressions.

Compiler directives, language-required documentation, and mandatory safety annotations are not discretionary comments and must follow their ecosystem requirements. Do not remove or modify them merely to satisfy this policy.

If code needs explanation, improve the code itself or update the appropriate external documentation/skills instead.

### Diagnostic Suppression

Suppressions are exceptional technical debt, not a normal implementation tool.

Resolve in this order:

1. Fix the underlying cause.
2. Refactor to satisfy the rule.
3. Use a more appropriate API, type, abstraction, or testing strategy.
4. Narrow the affected scope.
5. Suppress only when no reasonable alternative remains.

Every suppression MUST:

- Target an explicitly identified rule.
- Use the smallest possible scope.
- Include an adjacent justification explaining:
  - **Why:** Why the diagnostic cannot reasonably be resolved.
  - **Safety:** Why the suppression does not compromise correctness, security, or maintainability.
  - **Scope:** Why a narrower suppression is not possible.
- Never suppress multiple unrelated rules.
- Never expand an existing suppression without independently validating its necessity.

Production code, tests, mocks, fixtures, and tooling follow the same requirements.

Difficulty, convenience, implementation speed, and passing CI are never valid reasons for suppression.

Before completing a task, agents MUST:

- Review every added or modified suppression.
- Confirm that no unnecessary suppression was introduced.
- Report each new suppression, its location, justification, and alternatives considered.

A passing quality gate does not establish that a suppression is justified.

### Documentation Ownership

- A rule restated in another document must be marked as a restatement and name its owner; only the owner states the rule unconditionally; on conflict the owner is normative — fix a wrong rule at its owner, never in the restatement.

## Workflow

Before working in an area, invoke the relevant repository skill (authored under `.agents/skills/`).

### Explore and plan

- Use the `adversarial-analysis` skill when a decision needs to be made regarding a certain matter.
- When exploring or modelling a domain area, consult the knowledge under `know/` and invoke the `knowledge-engine` skill; record discovered domain knowledge as proposals through it.
- Before editing files that canonical knowledge maps to, run `pnpm exec tsx tools/cli/knowledge/index.ts impact --files <paths>` and treat `mustReview` as mandatory reading.
- Learn about a project's purpose, responsibilities, and non-responsibilities: `nx show project <name> --json | jq -r '.metadata'`.
- Do not look at `project.json` to find a project's targets; most of them are inferred via Nx plugins located in `tools/plugins/nx`. Instead, use `nx show project <project-name> --json | jq -r '.targets | keys[]'` to retrieve the targets, and `nx show target <project-name>:<target-name>` to view details for a specific target.

### Implement

- Apply Engineering Discipline throughout; comments follow the Code Comments policy.
- Write every scratch artifact — temporary scripts, throwaway code, research notes and other disposable files — to a gitignored `tmp/` directory inside the workspace (the workspace root's or the project's own); never write agent-authored files anywhere outside the workspace, except where an owning workflow mandates a specific path (e.g. the Ship-section `/tmp/pr-body.md` preflight).

### Test

Classify every test by what runs real — its dependency graph and execution boundary, never by filename, runner, or the word "unit". Test titles describe behavior or logic, never authorship, change history, or implementation chronology (e.g. phases, epics, issues, PRs). Tests must be repeatable, independent, and order-independent: control clocks and randomness, clean up resources, prevent shared mutable state. Follow the project's existing test tooling, naming, and organization; introduce competing test infrastructure only with justification.

- Touching a second production file, or needing real infrastructure (database, queue, cache) → not a unit test.
- Exercising another project only through its contract, types, or a contract-faithful double → still an integration test of your project; interface artifacts and test infrastructure never count as cross-project dependencies.
- Exercising two or more projects' real runtime together through their public entry points → E2E; nothing inside may be doubled.

#### Rust unit-test placement

- Rust unit tests MUST be external to production source files. A source file named `foo.rs` MUST place its unit tests in a sibling `foo_test.rs`, colocated in the same directory — never in a separate directory.
- The production source file MUST declare the external test module explicitly:

  ```rust
  #[cfg(test)]
  #[path = "foo_test.rs"]
  mod tests;
  ```

- Inline unit-test modules (`#[cfg(test)] mod tests { ... }`) and inline test functions (functions carrying a test attribute such as `#[test]`) MUST NOT appear in production source files.
- This applies to every Rust unit-test framework and test attribute — e.g. `#[test]`, `#[tokio::test]`, `#[rstest]`, `#[test_case]`, `#[quickcheck]` — not only the standard `#[test]`.
- Cargo integration tests remain in the package-level `tests/` directory and follow the integration-test policy; they are not colocated unit tests.

#### Unit

- Isolates exactly one production source file: every dependency outside that file — including other files of the same project — is replaced with a controlled test double at the file boundary.
- No real I/O: no database, network, message broker, filesystem, or real clock.
- Test public contracts and observable behavior, never incidental implementation details. Every behavior change requires tests; bug fixes require regression tests reproducing the original failure.
- Each test verifies one logical behavior with meaningful assertions; cover relevant happy paths, errors, boundaries, and state transitions. Multiple assertions are allowed for one behavior.
- Prefer clear Arrange-Act-Assert, simple setup, precise assertions, actionable failures, minimal realistic data, and parameterization only for related scenarios.
- Use coverage to identify gaps, never as a standalone target.
- The test file sits next to the file it covers; store test data in `.snapshots/<case>.snap` and `.fixtures/` beside it.

#### Integration

- Exercises one project's real internals: collaboration across two or more of its production files, or real adapters against real, isolated, reproducible infrastructure with dedicated test data. Verify persistence semantics, transactions, migrations, serialization, protocols, mappings, and integration contracts where applicable.
- NEVER mock or fake the boundary under test itself. Other projects enter only through their contracts, types, or contract-faithful doubles — e.g. consumer- and provider-side Pact tests are each integration tests of their own project; the agreement is enforced at the broker/CI, while real service-to-service flows are E2E.
- Keep the scope the smallest boundary that provides meaningful verification.
- Test files live in the project's `tests/` directory; store test data in `tests/.snapshots/<case>.snap` and `tests/.fixtures/`.

#### E2E

- Drives the real runtime of two or more projects together through their public entry points only (browser, HTTP, message bus); no internal access, no doubles of participating projects.
- Each E2E suite is its own Nx project under `e2e/`.

### Refactor

- Prefer Red-Green-Refactor for behavior changes: confirm the new test fails for the expected reason, then run the relevant tests and required checks to make it pass.
- Refactor tests along with the code, preserving the tier boundaries, isolation, placement, and data conventions defined under Test.

### Verify

- Verify with the inferred targets: `nx lint <project>`, `nx test <project>`, `nx typecheck <project>`; run `nx affected -t <target>` while iterating and `nx run-many` across the workspace before finishing. Most targets are inferred by the plugins in `tools/plugins/nx/*` and do not appear in `project.json` — read resolved configuration with `nx show project <name> --json`.
- Report actual commands and results; never claim unverified checks passed.
- Task completion also follows the Diagnostic Suppression completion criteria.

### Ship

- The `ship` and `steward` skills own the `/ship` and `/steward` command names: `.claude/settings.json` sets `CLAUDE_CODE_DISABLE_SHIP=1`, which the Claude Code host consumes to turn off its built-in commands of those names so the repo skills load instead — no repo code reads the variable.
- Commits follow Conventional Commits, enforced by commitlint: English-only, present-imperative subject, ASCII-only header. Scope policy: a pull request — and every commit inside it — belongs to exactly one Nx project, and the scope is exactly that project name; `deps` is accepted in place of `workspace` when the change touches nothing outside the workspace root. `know/**` artifacts and root workspace manifests (`package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `go.work`, `go.work.sum`, `Cargo.toml`, `Cargo.lock`) never count as a second project, and merge commits are exempt from the project check; a change spanning two projects must be split into separate pull requests. `release` stays enum-valid for future release automation only.
- Review findings never fail CI: after CI goes green (and before/at merge), fetch and adjudicate them via the `gh-pr-review-findings` skill (`devtools pr-findings <pr>`).
- PR titles are validated by the same commitlint rules in CI — write them like a commit subject. PR body must write in vietnamese
- Before `gh pr create`, preflight the draft title and body locally with the same gates CI applies (title owner: the commitlint step of `.github/workflows/_ci-validation.yaml`; body owner: the `language-policy` CLI `--pr-body-file` mode, which the CI "Check pull request body language" step and the git-guard pre-create hook both call — keep this restatement in sync with the owners). Title, from the workspace root: `echo "<title>" | pnpm exec commitlint --verbose`. Body: `pnpm exec tsx tools/cli/language-policy/index.ts --pr-body-file /tmp/pr-body.md` — REVIEW fails, empty body fails.
