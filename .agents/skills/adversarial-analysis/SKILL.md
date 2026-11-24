---
name: adversarial-analysis
description: >
  Independently challenge a problem framing, hypothesis, domain model, proposal,
  architecture direction, or decision before it is accepted. Use when exploring
  what is true, whether assumptions hold, or which approach is justified.
---

# Adversarial Analysis

Determine whether the problem is understood correctly and whether a proposed direction is justified. Do not treat disagreement as a goal.

## When to use

Use for discovery, domain analysis, architecture exploration, technical strategy, design alternatives, and consequential decisions.

Do not use to inspect whether an existing artifact conforms to explicit acceptance criteria; use `adversarial-review`.

## Workflow

1. **Frame the question**
   - State the decision or question, desired outcome, scope, constraints, and decision owner.
   - Separate known facts, assumptions, inferences, proposals, and open questions.
   - Identify what evidence would change the conclusion.

2. **Explore independently**
   - Always spawn subagents. A single-agent analysis is invalid, including apparently small tasks.
   - Give each agent the same problem statement but different lenses or explicit hypotheses.
   - Require each agent to work before seeing other agents' conclusions.
   - Do not assign analysis to an agent that implemented, is implementing, or will implement the proposal under analysis.

3. **Attack the reasoning**
   - Assign a separate challenger/verifier agent to test material claims and candidate conclusions.
   - An agent that discovered a claim, risk, or candidate finding must never verify that same item.
   - Challenge the problem framing, assumptions, evidence quality, causal claims, constraints, and omitted stakeholders.
   - Construct counterexamples and failure scenarios.
   - Identify what must be true for each proposed approach to work.
   - Distinguish a disproven claim from an unverified claim.

4. **Compare alternatives**
   - Include the status quo and the option to do nothing when relevant.
   - Evaluate alternatives against the same decision criteria.
   - Make trade-offs, reversibility, costs, dependencies, and long-term consequences explicit.
   - Do not invent precision or scores unsupported by evidence.

5. **Synthesize**
   - Reconcile evidence, not personalities.
   - Preserve material disagreement and unresolved uncertainty.
   - State the strongest case against the recommended direction.
   - Recommend a direction only when the evidence supports one; otherwise state what information or experiment is needed.

6. **Record the outcome**
   - Produce a concise analysis report.
   - If a decision is made, record its rationale, constraints, rejected alternatives, and revisit triggers.
   - Do not silently turn proposals into decisions.

## Agent orchestration

Every analysis must use a coordinator and independent subagents:

- Assign distinct lenses (e.g. domain, technical feasibility, operational risk, alternative approach), plus an independent challenger/verifier lane.
- Avoid asking every agent the same generic question.
- Do not let agents edit the source proposal or each other's findings. Analysis is read-only with respect to the artifact being analyzed.
- The coordinator coordinates and synthesizes. Verification must be performed by an agent who did not originate the claim; the coordinator must not self-verify a claim it originated.
- A synthesis agent may challenge the combined result, but must not replace missing evidence with consensus.
- Implementation agents must remain separate from analysis and review roles; do not reuse them as analysts, challengers, or verifiers.

## Engineering constraints

When analyzing code changes or engineering proposals, apply repository conventions as constraints, not preferences:

- A refactor includes affected tests; assess whether tests must be refactored to preserve repository conventions and behavioral coverage.
- Unit tests isolate exactly one production file. Collaboration across two or more production files, or exercising dependencies outside the file instead of isolating them, is integration testing.
- Integration tests belong in the project's `tests/` directory.
- Source comments explain current behavior, durable rationale, invariants, hazards, or external constraints only. Do not add chat history, implementation chronology, PR/issue/epic references, phase labels, or task status to code comments.

## Evidence rules

- Label material statements as **Fact**, **Assumption**, **Inference**, **Proposal**, **Decision**, or **Open Question**.
- Cite repository paths, source documents, tests, measurements, or external sources where applicable.
- State the basis and confidence of inferences.
- Treat absence of evidence as uncertainty, not proof of absence.
- Do not manufacture a counterargument merely to appear adversarial.

## Output

1. Question and decision context
2. Facts, assumptions, and open questions
3. Strongest arguments for and against each viable approach
4. Counterexamples, risks, and trade-offs
5. Recommendation or explicit reason no recommendation is justified
6. Evidence gaps, experiments, and decision/revisit conditions

## Completion criteria

Stop when:

- Multiple independent subagents have completed their assigned analysis and a separate agent has challenged material claims.
- The problem and decision boundary are explicit.
- Material assumptions have been challenged.
- Viable alternatives have been compared on consistent criteria.
- Material claims have evidence or are marked uncertain.
- Remaining disagreement and unknowns are visible.
- The recommendation is justified, or the next evidence-gathering step is defined.

Do not continue debating after new rounds stop changing the evidence or decision.
