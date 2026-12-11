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
engagement explicitly runs both). The steps iterate: a later step may amend
an upstream artifact — when it does, re-run the affected checkpoint with the
amendment noted; do not restart the engagement. If the model shows the
context itself must merge with or split from another context, record the
verdict in the session report and hand it back to strategic-domain-design:
`bounded-context` supersession is that skill's checkpoint decision, never an
amendment made here.

Run every CLI command from the workspace root:
`pnpm exec tsx tools/cli/knowledge/index.ts <command>`.

## Talking to the domain expert

The domain expert is a business authority, not an engineer. Throughout the
engagement — elicitation, checkpoints, risk approvals — speak the
ubiquitous language in plain business phrasing; never lean on technical
vocabulary (transaction, aggregate, eventual consistency, idempotency,
port, probe) in expert-facing prose. Translate every technical concept
into its business consequence: what it is for, what can go wrong for the
business, in what window, what catches it afterwards, and what exactly
the approval covers. A checkpoint question the expert cannot answer in
business terms is misphrased — rewrite it before asking. Technical terms
belong in the artifacts, the code and the analyst-facing parts of the
session report, not in the expert conversation.

## Session record

Same convention as the strategic skill: no committed journal — working
notes live in the project's gitignored `tmp/` directory and are disposable,
while discovery writes straight into `know/` as proposals, artifacts and
ratification manifests. Record every assumption as an `assumption` artifact
(owner plus the checkpoint expected to resolve it) and every explicit
unknown as a `hot-spot` artifact — the report in `tmp/` keeps only the
narrative, the graph carries the unknowns; at the final checkpoint (T5)
every open question and assumption is resolved or still visible — nothing
is swallowed.

## Step 1 — Build the ubiquitous language

Entry: approved context. Work: read this context's `context-relationship`
artifacts and the upstream term sets they name — their published contracts
feed the scenarios and policies of later steps. Derive candidate definitions
from the expert's stories first (the strategic session's story evidence);
question-and-answer only for the gaps the stories leave. Collect the terms
of this context (strategic `term` artifacts may already exist — extend, do
not duplicate; a changed definition for an approved term is a new proposal
plus supersession through the knowledge engine, never an in-place edit),
write each term's definition as the expert would sign it, and mark every
homonym with other contexts. Implementation layer names never enter the
language. The definition must come from the expert, not be simulated for
them: at T1 the expert corrects or signs each definition in their own words;
a definition no human has touched is an assumption and is marked as one.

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
candidate surfaced during discovery; Step 3 may add candidates, and when it
does, scenarios for them are derived before T3.
**Checkpoint T2 (human): scenario set accepted.**

## Step 3 — Name invariants and decide consistency

Entry: T2. Work:

1. Before anything is an invariant, ask what it is: a check of an input at
   the trust boundary is a validation (a Specification), a decision that
   varies across scenarios is a `business-rule` artifact, a reaction to
   another aggregate's event is a policy (Step 5's `reacts-to`/`issues`
   chain). Only rules that must hold on every committed state of one
   aggregate are invariants — forcing validations or policies into
   aggregates is how fake invariants inflate transaction scope. A boundary
   check registers as an `invariant` only when its violation cannot be
   committed: the gate sits in the transaction path before any committed
   state.
2. Separate impossible-to-violate invariants (enforced in the transaction,
   inside the aggregate) from detect-and-repair ones (eventual; the violation
   can exist temporarily and is found and fixed). The full decision ladder:
   boundary change first; then pre-commit port check; then database
   constraint; only then eventual with detection. A pre-commit check that
   reads another aggregate cannot guarantee anything under concurrency —
   pair it with the database constraint that the transaction actually
   enforces; the check is the friendly error, the constraint is the
   guarantee. Justify the chosen rung in the invariant spec's
   `enforcement` field (`boundary-change`, `pre-commit-port-check`,
   `database-constraint`, `atomic-transfer`, `eventual-detection`). One
   named rung
   covers atomic transfers: a conservation rule spanning two aggregate roots
   of the same context (debit one root, credit another, one transaction) is
   executed by a domain service, guarded by a database constraint on each
   root, and probed for conservation — one aggregate per transaction stays
   the default; this rung exists for transfers, not for general
   cross-aggregate rules.
3. Author one `invariant` artifact per rule with the mandatory `invariant`
   spec: `statement`, `scope` (what one aggregate instance guards),
   `guarantee` (`transactional` or `eventual`), and `detection` required
   exactly when `eventual`. Link it with `enforces` from the guarding
   aggregate and `violates`/`exercises` from the scenarios that probe it.
   A rule whose scope spans two contexts gets no `invariant` artifact — the
   consuming context owns it as design knowledge: record the upstream
   event's semantic id (or published-language fact) as the contract and
   hand the obligation off through the owning `context-relationship`
   artifact's `coordination` field.
4. Money movement, trust boundaries and data-loss risks are never eventual
   without an explicit human decision at the checkpoint.

Exit: every invariant has spec + scenario coverage + a justified rung.
**Checkpoint T3 (human): invariants and consistency decisions approved.**

## Step 4 — Shape the aggregates

Entry: T3. Work — Vernon's rules and house size tests in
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
`implements` from the invariants that enforce them. When a committed domain
event must trigger behavior beyond one aggregate, author a `business-rule`
artifact with `reacts-to` (the event) and `issues` (the command it issues):
that policy chain is how multi-aggregate workflows stay eventual by design
without breaking one-aggregate-per-transaction. A transition that fires on
elapsed time (a deadline, a holding period) gets a timer policy — a
scheduler issues a command, and the aggregate re-checks the deadline
condition inside its own transaction; the transition never lives in the
scheduler. A policy chain whose producing event belongs to another context
uses that event's semantic id from the context map as its contract: register
the producer's event artifact (its published contract — kind, context and
summary from the relationship artifact) as part of your closed dependency
set so the graph resolves; the producer's aggregate and implementation may
still be undesigned in their own engagement. An authorization check
that reads facts from another context (roles, memberships) is a
Specification over the upstream published language, evaluated at the trust
boundary in the command path. Ports for infrastructure
(e.g. challenge store, clock, id generator) come from the domain-foundation
conventions; do not name infrastructure in command vocabulary.

Exit: every scenario is reachable through named commands/queries; every
command targets exactly one aggregate; every policy chain's event exists and
its issued command has a use case. Human review of the surface is the T4
re-run that the iterate rule requires: the checkpoint closes only after the
reviewer approves the aggregate boundaries together with the commands and
queries that target them.

## Step 6 — Implement on the foundation

Entry: the T4-approved design — aggregate boundaries and CQRS surface.
Knowledge registration stays at Step 8, so model artifacts may still be
proposals while you implement. Work: implement following the
`domain-foundation` skill — four layers (`business`, `executor`,
`infrastructure`, `application`) under `libs/contexts/<context>/`. That
skill owns the implementation conventions (rich aggregate rules, event
lifecycle, semantic identity, transaction and port contracts); the
sentences here are pointers, not the source.

## Step 7 — Probe the model adversarially

Entry: implementation exists. Run the probe battery from
`references/aggregate-design.md` against the code and the artifacts: replay
and idempotence, concurrent mutation of the same instance, expired-input
replay, cross-aggregate invariant leakage, orphaned states in the lifecycle,
commands with no scenario, invariants no test touches, policy chains whose
event or command is orphaned. Every finding amends
the model, the code or the tests — or is recorded as an accepted risk.
**Checkpoint T5 (human): probe findings dispositioned.**

## Step 8 — Register, verify, baseline

Work, in the only order that works: register every artifact with `know
propose` and promote nothing yourself; the human promotes the closed
dependency set, because `link` and `evidence record` require canonical
approved artifacts — a proposal cannot carry a source mapping or evidence.
After promotion the agent links behavior to code: declare every invariant's
symbol mapping with `know link`, then record evidence with `know evidence
record` only after the tests really pass. Then the human ratifies the
promoted set (`know governance ratify`) so later drift classifies as owned,
and — after a human decision to adopt — runs `know baseline create <name>`
(it refuses stale evidence) followed by `know baseline adopt <name> --by
<the human who decided>`.

Exit (completion criteria):

1. `know validate` exits 0; `know graph` resolves every relation; `know
inspect` finds each artifact where expected.
2. Every transactional invariant maps to a real symbol
   (`Class.method` allowed) in the business layer, and the mapping is
   declared via `link`.
3. Every verification artifact has fresh evidence; `know evidence check
--all` exits 0.
4. `know impact --diff <freshly fetched merge base>` shows no unexpected
   `unknown` paths.
5. `know baseline verify --adopted` exits 0.

Hard rules:

- Never auto-approve; the CLI proposes, a human promotes and adopts.
- Never decide consistency by what the database happens to give you — the
  ladder is a design decision reviewed at T3.
- Never move an invariant into a service to make an aggregate easier; a
  rule either fits one instance, is a sanctioned same-context transfer
  (Step 3's transfer rung), or is eventual with detection — nothing else.
- Business layer stays free of knowledge-engine imports; knowledge points at
  code, not the reverse.
- Do not weaken tests, schemas or lint rules to get green.

Handoff: the tactical baseline feeds the knowledge engine's ongoing
governance — impact on every diff, evidence re-recording on change,
reconcile on drift, supersession instead of silent rewrites.
