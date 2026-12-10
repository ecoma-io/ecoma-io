---
name: adversarial-review
description: >
  Independently review artifacts and changes against their intent, requirements,
  constraints, and invariants. Use for code, tests, specifications, architecture,
  plans, configuration, migrations, agent instructions, skills, and pull requests.
---

# Adversarial Review

Attempt to disprove that the target artifact is correct, complete, safe, and fit for acceptance. Review is read-only: do not edit the artifact, fix findings, or expand scope.

## When to use

Use when an artifact exists and can be inspected against stated or discoverable expectations.

Use `adversarial-analysis` when the problem, assumptions, or direction itself is still being explored.

## References

Load only the references relevant to the target:

- `references/review-method.md` — evidence and inspection method.
- `references/finding-classification.md` — severity and finding quality.
- `references/correctness.md` — behavioral correctness.
- `references/architecture.md` — boundaries and dependencies.
- `references/ddd-strategic-design.md` — domain splits, subdomain classification, bounded-context boundaries, and context maps.
- `references/security.md` — security review.
- `references/reliability-data.md` — reliability and data safety.
- `references/operations.md` — rollout, rollback, performance envelope, cost, operability, and misuse resistance.
- `references/tests.md` — test quality, isolation, unit/integration boundaries, and refactoring completeness.
- `references/code-quality.md` — maintainability and comment discipline.
- `references/specification.md` — requirements and specification conformance.
- `references/instruction-system-review.md` — layered instruction governance, code enforcement, AGENTS.md scope, token budget, skills, scripts, runtime discovery, and synchronization.
- `references/agent-persona-review.md` — agent role contracts, authority boundaries, separation of duties, delegation, effective permissions, and runtime compatibility.
- `references/uiux-review.md` — applying Ecoma's ui-ux platform references as domain-specific review criteria in UI/UX reviews.

## Workflow

1. **Establish the review boundary**
   - Identify the exact target, version/ref, changed files, scope, and intended behavior.
   - Read relevant requirements, `AGENTS.md`, project conventions, callers, and surrounding context.
   - Record acceptance criteria and invariants. If missing, derive only those supported by authoritative context and label uncertainty.
   - Do not silently broaden the review.

2. **Build an inspection plan**
   - Select only references relevant to the artifact and risks.
   - Inspect the complete relevant surface, not just the diff when callers, configuration, generated outputs, or data contracts may be affected.
   - Always spawn subagents, including for apparently small reviews. Assign independent risk lenses (correctness, architecture, security, tests, operations, etc.).
   - Keep the target immutable throughout review.
   - Never assign review to an agent that authored, implemented, or modified the target. Implementation and review are mutually exclusive roles for the same change.

3. **Inspect independently**
   - Try to falsify each important claim and acceptance criterion.
   - Trace concrete execution paths, inputs, state transitions, dependencies, and failure cases.
   - Check both changed behavior and compatibility with untouched consumers.
   - Distinguish verified defects from concerns, assumptions, and missing evidence.

4. **Verify each candidate finding**
   - Route every candidate finding to a separate verifier who did not discover or author it.
   - A discovery agent must never verify its own findings, even if another agent has reviewed the same file.
   - Provide a concrete scenario, violated criterion/invariant, and supporting evidence.
   - Reproduce with a test, command, trace, or direct source inspection when practical.
   - Challenge candidate findings for false positives, duplicates, severity inflation, and out-of-scope concerns.
   - Do not dismiss a finding merely because it is inconvenient to fix.

5. **Assess coverage and limitations**
   - List relevant surfaces inspected and checks actually run.
   - State what was not inspected, could not be verified, or depends on unavailable evidence.
   - Never claim a command or test passed unless it was run and its result observed.

6. **Issue a verdict**
   - `PASS`: no verified blocking findings; review scope was adequately inspected.
   - `PASS WITH CONDITIONS`: no blocking finding, but explicit non-blocking conditions or evidence gaps remain.
   - `REJECT`: at least one verified blocking finding.
   - A limited or incomplete review must say so; do not issue an unqualified PASS.

## Agent orchestration

For every review (no trivial-change exception):

- Coordinator defines scope and acceptance criteria.
- Independent reviewers inspect separate risk lenses without sharing preliminary conclusions.
- Discovery agents report candidate findings only; they do not verify their own findings.
- A distinct verifier/critic challenges each candidate finding and searches for missed failure modes.
- The coordinator checks that verification was independent, merges duplicates, and assigns severity based on verified evidence.
- Subagents are mandatory, not advisory decoration; the coordinator owns the final report but cannot substitute its own opinion for independent verification.
- Never use an implementation agent as a reviewer, verifier, or analysis agent for the same change.

## Finding contract

Every finding must include:

- Stable ID and severity: `BLOCKER`, `MAJOR`, `MINOR`, or `INFO`.
- Exact file/path and line or artifact location when available.
- Concrete triggering input, state, sequence, or operating condition.
- Expected versus actual behavior.
- Violated requirement, invariant, or risk.
- Evidence and verification status.
- Smallest reasonable corrective direction (not an implementation patch).

Only verified defects are findings. Label unverified concerns as `Open questions` or `Not verified`.

## Output

1. Target and review scope
2. Short summary of intended change/artifact
3. Findings ordered by severity, each satisfying the finding contract
4. Checks performed and observed results
5. Open questions, exclusions, and unverified risks
6. Verdict with explicit acceptance conditions

If no findings exist, say what was inspected and what was not. Do not use “looks good” as a substitute for scope and evidence.

## Constraints

- Read-only: never modify files, generate patches, commit, or silently fix issues.
- Mandatory independent orchestration: every review must spawn subagents and use separate discovery and verification roles.
- No invented requirements, repository conventions, runtime behavior, or test results.
- No findings based only on taste, hypothetical possibility without a concrete path, or preference for another design.
- Do not repeat the same underlying defect across multiple findings.
- Do not use review to relitigate an accepted decision unless the artifact violates it or new evidence materially invalidates it.

## Completion criteria

Stop only after subagents have inspected the defined scope and every candidate finding has been independently verified or downgraded, candidate findings have been verified or downgraded, material limitations are disclosed, and a defensible verdict is available.
