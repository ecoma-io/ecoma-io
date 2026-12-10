---
name: tactical-domain-design
description: 'Run the Ecoma tactical design workflow inside one approved bounded context: build the ubiquitous language, derive scenarios, decide consistency, shape aggregates from invariants, define the CQRS surface, probe the model adversarially and hand behavior knowledge plus its verification to the knowledge engine. USE WHEN modelling an aggregate, deciding aggregate boundaries, writing invariants, choosing transactional versus eventual consistency, designing commands and queries, or preparing the tactical baseline of a context. EXAMPLES: design an OTP challenge aggregate with attempt and expiry invariants, split an oversized order aggregate, decide whether a duplicate-signup check can be eventual, prepare use cases for a new context slice.'
---

# Tactical design lifecycle

Tactical design turns one approved bounded context into a rich domain model
on the domain foundation: aggregates shaped by invariants, a logical CQRS
surface, and behavior knowledge that the knowledge engine can verify against
real tests. It never generates code, never approves knowledge, and never
lets a runner decide consistency. Entry condition: the context exists as an
approved `bounded-context` artifact from strategic-domain-design (or the
engagement explicitly runs both).

Run every CLI command from the workspace root:
`pnpm exec tsx tools/cli/knowledge/index.ts <command>`.

## Session record

Same convention as the strategic skill: a thin journal under
`know/sessions/<engagement>/index.md`; artifact state under `know/` stays
authoritative.

## Step 1 — Build the ubiquitous language

Entry: approved context. Work: collect the terms of this context (strategic
`term` artifacts may already exist — extend, do not duplicate), write each
term's definition as the expert would sign it, and mark every homonym with
other contexts. Implementation layer names never enter the language.

Exit: every term has a signed definition; conflicts with other contexts are
visible, not resolved away. **Checkpoint T1 (human): language accepted.**

## Step 2 — Derive scenarios

Entry: T1. Work (methods in `references/scenario-methods.md`): write the
concrete business scenarios this context must handle — happy paths, rule
violations, boundary and concurrent cases. Each scenario names actor, input,
expected outcome and the rule it exercises or violates. No scenario without
a business purpose; no rule without a scenario that would catch its
regression.

Exit: scenario set covers every rule named in Step 1 and every invariant
candidate from Step 3. **Checkpoint T2 (human): scenario set accepted.**

## Step 3 — Name invariants and decide consistency

Entry: T2. Work:

1. Separate impossible-to-violate invariants (enforced in the transaction,
   inside the aggregate) from detect-and-repair ones (eventual; the violation
   can exist temporarily and is found and fixed). The full decision ladder:
   boundary change first; then pre-commit port check; then database
   constraint; only then eventual with detection. Justify the chosen rung in
   the invariant spec.
2. Author one `invariant` artifact per rule with the mandatory `invariant`
   spec: `statement`, `scope` (what one aggregate instance guards),
   `guarantee` (`transactional` or `eventual`), and `detection` required
   exactly when `eventual`. Link it with `enforces` from the guarding
   aggregate and `violates`/`exercises` from the scenarios that probe it.
3. Money movement, trust boundaries and data-loss risks are never eventual
   without an explicit human decision at the checkpoint.

Exit: every invariant has spec + scenario coverage + a justified rung.
**Checkpoint T3 (human): invariants and consistency decisions approved.**

## Step 4 — Shape the aggregates

Entry: T3. Work — Vernon's rules and size tests in
`references/aggregate-design.md`:

1. Protect one invariant chain per aggregate; every impossible-to-violate
   invariant must be enforceable inside one transaction on one instance.
2. Reference other aggregates by semantic identity, never by object
   graph; keep the graph small (one aggregate, its values, its ids).
3. Model the aggregate's lifecycle (`lifecycle` spec: `states` plus
   `transitions`) only for states the business names, not for incidental
   flags.
4. Record `emits` edges for domain events the aggregate records, and
   `targets` edges from the commands that change it.

Exit: aggregate set where every transactional invariant has exactly one
guarding aggregate and no aggregate needs another aggregate's internals.
**Checkpoint T4 (human): aggregate boundaries approved.**

## Step 5 — Define the CQRS surface

Entry: T4. Work: split every behavior into commands (state-changing, one
aggregate target) and queries (read-only). Author `command`, `query` and
`use-case` artifacts: command → `targets` the aggregate; use-case →
`handles` its commands; scenario → `exercises` the use cases. Business rules
that decide across scenarios become `business-rule` artifacts linked with
`implements` from the invariants that enforce them. Ports for infrastructure
(e.g. challenge store, clock, id generator) come from the domain-foundation
conventions; do not name infrastructure in command vocabulary.

Exit: every scenario is reachable through named commands/queries; every
command targets exactly one aggregate. Human review of the surface happens
with the implementation checkpoint below.

## Step 6 — Implement on the foundation

Entry: approved surface drafts. Work: implement following the
`domain-foundation` skill — four layers (`business`, `executor`,
`infrastructure`, `application`) under `libs/contexts/<context>/`, rich
domain model on the kernels, ports at every seam. Aggregate version advances
once per committed mutation through `advanceVersion()`; static factories
validate and return `Result`; the in-memory `createInMemoryUnitOfWork`
rolls back all writes on a failed `Result`.

## Step 7 — Probe the model adversarially

Entry: implementation exists. Run the probe battery from
`references/aggregate-design.md` against the code and the artifacts: replay
and idempotence, concurrent mutation of the same instance, expired-input
replay, cross-aggregate invariant leakage, orphaned states in the lifecycle,
commands with no scenario, invariants no test touches. Every finding amends
the model, the code or the tests — or is recorded as an accepted risk.
**Checkpoint T5 (human): probe findings dispositioned.**

## Step 8 — Register, verify, baseline

Work: register every artifact with `know propose` and promote nothing
yourself. Behavior artifacts get `verification` artifacts (vitest spec with
exact test names); record evidence with `know evidence record` only after
the tests really pass; then the human promotes, runs `know baseline create
<name> --by <approver>` and `know baseline adopt <name> --by <approver>`.

Exit (completion criteria):

1. `know validate` exits 0; `know graph` resolves every relation; `know
inspect` finds each artifact where expected.
2. Every transactional invariant maps to a real symbol
   (`Class.method` allowed) in the business layer, and the mapping is
   declared via `link`.
3. Every verification artifact has fresh evidence; `know evidence check
--all` exits 0.
4. `know impact --diff origin/main` shows no unexpected `unknown` paths.
5. `know baseline verify --adopted` exits 0.

Hard rules:

- Never auto-approve; the CLI proposes, a human promotes and adopts.
- Never decide consistency by what the database happens to give you — the
  ladder is a design decision reviewed at T3.
- Never move an invariant into a service to make an aggregate easier;
  either it fits one instance or it is eventual with detection.
- Business layer stays free of knowledge-engine imports; knowledge points at
  code, not the reverse.
- Do not weaken tests, schemas or lint rules to get green.

Handoff: the tactical baseline feeds the knowledge engine's ongoing
governance — impact on every diff, evidence re-recording on change,
reconcile on drift, supersession instead of silent rewrites.
