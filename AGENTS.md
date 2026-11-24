# Repository Instructions

The project utilizes a polygot monorepo architecture (golang, rust, typescript), managed with Nx. The entire repository is referred to as a "workspace," which contains individual projects—defined as "Nx projects"—explicitly declared via `project.json` files. Each directory functions as an Nx project; ensure that the `metadata` block within its `project.json` is fully populated (including description, purpose, responsibilities, and non-responsibilities). Projects are organized into their own distinct directories and do not nest within one another, with the exception of the workspace itself, which serves as the root project.

## Repository layout

- apps: Deploment unit like webapp, mobileapp, microservices
- libs: Share libaries
- tools: Internal tooling/plugins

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

English everywhere except the closed list of Vietnamese surfaces below. File content (docs, comments, runtime strings, test titles, migration `COMMENT ON`, Semgrep messages) is lint-enforced: write English on the first draft and let lint catch drift. Where lint cannot see — branch names, PR/issue text — apply the rule yourself.

Vietnamese is allowed only in human-facing prose: body prose of `.md` docs except `AGENTS.md` and `**/skills/**/*.md`, code comments/JSDoc/TSDoc, issue and PR bodies/comments. Headings in every `.md` file stay English. Inside Vietnamese prose, issue titles, PR titles, branch names, file paths, error codes, and technical/domain terminology stay English; never translate when translation costs precision. Do not translate existing content just because this policy is new; apply on write/edit. Migration `COMMENT ON` may be rewritten in place (product not shipped; no forward-fix migration needed).

> Exemptions: (Vietnamese fine in any locale — never "fix" these): product i18n strings (`apps/**/{locales|i18n}/*`, `vi:` keys, locale labels such as `Tiếng Việt`); test fixtures/sample data simulating user content (not test titles, not assertions on dev-authored output, not dev-written `Error`/`throw`); Github issues/pr template fields shown to a person.

## Code Comments Invariants

- **Default to no comments.** Prefer clear naming, types, structure, and tests over comments.
- Add a comment only when it preserves important information that cannot be expressed clearly in code: non-obvious domain invariants, design rationale, external constraints, or non-local hazards.
- Explain **why** or **what must remain true**, never restate what the code does or how it works.
- Never document change history, authorship, or implementation chronology. Do not write comments such as "added", "updated", "moved", "refactored", "previously", or references to PRs, commits, or AI agents. Use Git history for that information.
- Do not add redundant comments, redundant docstrings, commented-out code, or vague TODO/FIXME notes. TODO/FIXME must identify a concrete action and reference a tracked issue.
- When modifying code, verify nearby comments and remove or correct anything stale, misleading, or no longer necessary.

> Before adding a comment, ask: "Would a future maintainer learn something important here that they cannot reasonably infer from the code?" If not, do not write it.

## Unit Testing Invariants

- Test public contracts and observable behavior, never incidental implementation details. Every behavior change requires tests; bug fixes require regression tests reproducing the original failure.
- Each test verifies one logical behavior with meaningful assertions. Cover relevant happy paths, errors, boundaries, and state transitions. Multiple assertions are allowed for one behavior.
- Tests must be repeatable, independent, and order-independent. Control clocks, randomness, and external state; clean up resources and prevent shared mutable state.
- Keep the unit under test real. Prefer lightweight collaborators, fakes, and stubs; mock only necessary boundaries. Use minimal, realistic data and parameterize only related scenarios.
- Prefer clear Arrange-Act-Assert, simple setup, precise assertions, and actionable failures. Comments explain only non-obvious constraints; never restate code or narrate implementation or change history.
- Use coverage to identify gaps, never as a standalone target. Prioritize regression protection, refactoring resilience, fast feedback, and maintainability. Follow existing test tooling, naming, and organization; introduce competing infrastructure only with justification.
- In every project and language, store test data in dot-directories next to the code under test: `.snapshots/<case>.snap` for recorded expected outputs; `.fixtures/` for static inputs (e.g. vendored schemas, sample payloads). Titles describe behavior or logic, never authorship, change history, or implementation chronology (e.g. phases or epics). Each unit test file will be located in the same place as the file it covers, and it will isolate only that file.

## Workflow

### General Invariants

- Always use the relevant one before working in its area (harness của bạn đã được cài đặt để nhận diện các skill trong repo)

### Expolore - Analysis - Planing

- Use skill adversarial-analysis when need to decide a problem or
- Use `nx show project home  --json | jq -r '.metadata'` when need to know more about project (purpose, responsibilities, and non-responsibilities)

### Implemation

### Refactoring

- Prefer Red-Green-Refactor for behavior changes. Confirm regression tests fail for the expected reason; run relevant tests and required checks. Report actual commands and results; never claim unverified checks passed.
- Refactor tests along with the code, keeping the co-location and isolation required under Unit Testing Invariants.

### Verify - Review

- Verify with the inferred targets: `nx lint <project>`, `nx test <project>`, `nx typecheck <project>`; run `nx affected -t <target>` while iterating and `nx run-many` across the workspace before finishing. Most targets are inferred by the plugins in `tools/plugins/nx/*` and do not appear in `project.json` — read resolved configuration with `nx show project <name> --json`.

### Shiping

- Commits follow Conventional Commits, enforced by commitlint: English-only, present-imperative subject, ASCII-only header, scope = the Nx project the change belongs to (or `release`/`deps`).
