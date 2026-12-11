---
name: strategic-domain-design
description: 'Run the Ecoma strategic design workflow: frame the problem, discover the domain, state the vision, classify subdomains, design bounded contexts, map the contexts and hand approved strategic knowledge to the knowledge engine. USE WHEN starting a new domain area, deciding subdomain classification, drawing or reviewing bounded context boundaries, choosing context-map patterns, or preparing the strategic baseline of a context. EXAMPLES: model the identity area for the first time, decide whether billing usage metering is core or supporting, review a contested boundary between two contexts, record why a legacy ERP is consumed through an anticorruption layer.'
---

# Strategic design lifecycle

Strategic design decides where the business differentiates (subdomains) and
where each model's language is valid (bounded contexts). It produces knowledge
artifacts through the knowledge engine — it never writes `know/` files by
hand, never approves anything, and never turns a boundary decision into a
deployment decision. One engagement produces one area's strategic knowledge;
a `know baseline` snapshot is workspace-wide, so creating it also freezes
every other context's canonical knowledge. Run the engagement before any
`libs/contexts/<context>` project exists, because boundary mistakes here
propagate into Nx tags and tooling.

Non-goals: this skill does not design aggregates (use tactical-domain-design),
does not generate code, and does not treat generated artifacts as approved
business truth. Every promotion to `approved` is a human decision executed by
the knowledge engine.

Run every CLI command from the workspace root:
`pnpm exec tsx tools/cli/knowledge/index.ts <command>`.

## Session record

There is no committed session journal: `know/` holds only typed artifacts,
proposals, manifests and CLI-owned state. Working notes — the session
report, inventories, candidate lists — live in the project's gitignored
`tmp/` directory and are disposable. Discovery writes straight into `know/`:
every decision-shaped output is registered as a proposal in the engagement
namespace (`know propose --engagement <slug>`) as soon as it exists and
unknowns register as `assumption` / `hot-spot` artifacts at the moment they
are spoken. Each checkpoint's approved set is recorded as a ratification
manifest (`know governance ratify`) as soon as those ids exist — a manifest
cannot name artifacts that are not yet registered, so early checkpoints
ratify when Step 7 promotion lands their ids, and later checkpoints ratify
at the checkpoint itself. What cannot be typed yet stays in `tmp/` and is
expected to be lost — if losing it would hurt, it is not working state, it
is knowledge, and it belongs in `know/`.

## Step 1 — Frame the problem

Entry: a named business area and a sponsor. When the area already has a
discovery document (expert interviews, findings with their own identifiers),
intake it instead of rediscovering: build a traceability matrix that maps
every finding to the stage that consumes it, decide explicitly for each
carried-in decision whether it is kept or re-derived, and tag every
carried-in statement with its epistemic status — an attribute or decision
that the matrix never reaches will silently fall out of the design. Work:

1. Write the business outcome the model must change, in one paragraph. Ask:
   what decision changes, what breaks if the model is wrong, who pays for it.
   A feature list is not an outcome — reject the framing and re-ask.
2. Map stakeholders by decision rights: who owns the outcome, who does the
   work, who must approve boundaries, who is only informed. Ask: if this
   capability were deleted tomorrow, who would stop it? The sponsor may
   delegate contested analytical calls to the analyst: each delegated
   decision is logged with status `delegated` (so the sponsor can object
   later), and the next checkpoint ratifies the delegated set in one batch
   instead of re-litigating each item.
3. Record every answer's epistemic status: fact (with a concrete instance and
   date), assumption, or open question. Unknowns are first-class output, never
   smoothed into summaries.
4. Give the outcome one measurable signal — the metric whose movement tells
   the model worked. A target not yet met stays an `assumption` candidate
   (claim, owner, resolving checkpoint); a target the sponsor commits to is a
   `business-rule` candidate — both register at Step 7 with the engagement's
   other drafts.

Exit: outcome statement passes the decision test and names its measurable
signal; every stakeholder has a decision right; facts, assumptions and open
questions are separated.
**Checkpoint 1 (human): outcome framing approved.**

## Step 2 — Discover the domain

Entry: Step 1 exit. Work (method details in
`references/discovery-methods.md`):

1. Elicit business events with the domain expert: pivotal events as facts on
   a timeline, each with a concrete instance. Record hot spots (explicit
   unknowns) as `hot-spot` candidates — they are findings, not defects.
   At Step 7, register each past pivotal event as a `pivotal-event` proposal
   owned by the engagement area slug; a projected (future) pivotal event is
   never one of them — it registers as an `assumption` whose `resolvingCheckpoint`
   names the launch checkpoint, and its `resolvedBy` may point at the
   `pivotal-event` once the event actually happens.
2. Enumerate business capabilities as verb+noun phrases grouped by value
   stream. Capabilities are discovery material only — they stay in the
   session report and never become artifacts.
3. Mine language: list every disputed term, who means what by it, and whether
   they would sign the other's definition. Homonyms (same term, different
   meaning) and synonyms (different terms, same concept) are boundary
   evidence.
4. Never infer business rules from the current UI, schema or code alone;
   code is evidence of what was built, not of what is true.

Exit: pivotal events listed with instances, capability list grouped, language
conflicts enumerated, every statement epistemic-tagged.
**Checkpoint 2 (human): discovery findings accepted.**

## Step 3 — State the domain vision

Entry: Step 2 exit. Work: draft a vision of at most five sentences that names
the core domain and what the business will not build itself. Test: does the
statement change what a team would work on next quarter? Marketing
superlatives fail the test.

Artifacts: one `domain-vision` per engagement, registered as a proposal at
Step 7 together with the rest of the engagement's drafts — approving the
vision here does not promote it, so an amended vision before registration
stays a draft rewrite instead of a supersession.
**Checkpoint 3 (human): vision approved.**

## Step 4 — Classify subdomains

Entry: approved vision. Work — execute the classification procedure per
subdomain and record evidence per answer (details and failure modes in
`references/classification.md`):

1. _Substitutability_: could an off-the-shelf product replace it without
   harming competitive position? Yes → generic.
2. _Differentiation_: if a competitor did this better tomorrow, do we lose
   customers or margin? No → not core.
3. _Volatility + specificity_: frequent business-specific change supports
   core; complexity alone never does.
4. _Investment reality_: where do the best people and the roadmap actually
   go? A classification contradicted by investment is a finding.

Artifacts: one `subdomain` per slice, each with the mandatory
`classification` spec (`tier`, `evidence`, `classifiedAt`) and a `documents`
relation to the vision. Reclassification supersedes via a new artifact and a
`replaces` edge, never by editing history.

Calibration: present the whole classification vector to the expert at once —
a distribution with more than ~40% core is presumptively miscalculated.
A slice you cannot classify with evidence stays out of `know/` as an open
question in the session report: the schema requires a tier on every
registered `subdomain`, so an unresolved slice cannot be registered without
inventing an answer.
**Checkpoint 4 (human): full classification vector approved.** Condition to
pass the checkpoint: the approved vector (tier plus the three axes and their
evidence per domain) is captured in the session report before moving
on — classification evidence that exists only in conversation must be
reconstructed later.

## Step 5 — Design bounded contexts

Entry: approved classification. Work — boundary tests and anti-patterns in
`references/context-mapping.md`:

1. Propose contexts from language clusters, policy differences, ownership,
   consistency needs and lifecycles — from Step 2 evidence, not from the
   module list.
2. Run the four-axis test per boundary (ownership/authority, consistency,
   lifecycle, policy/behavior): a boundary that fails all four is not a
   boundary. For each boundary that passes, name the expectation whose
   failure would reopen it: an evidenced expectation is an `assumption`
   candidate with a resolving checkpoint, one still missing its evidence is
   a `hot-spot` with `evidenceNeeded`.
3. Reject technical contexts (`shared`, `common`, `utils`) and check size
   both ways, phrased prospectively because aggregates do not exist yet at
   this stage: a context you cannot envision splitting into more than one
   behavior cluster is usually a split mistake; a context whose summary
   needs "and" or a slash is usually several models.
4. Subdomains and contexts are not one-to-one in either direction: one
   subdomain may need several contexts (different language or consistency
   models), and a foreign system's context may span several of your
   subdomains. Name check: a bounded context never reuses its realizing
   subdomain's name or slug — if a candidate has no language, policy,
   consistency or lifecycle axis of its own beyond the slice's, it is the
   slice's name masquerading as a model; reject it and split the subdomain
   into real contexts instead.
5. A context without story evidence for its own language is a candidate:
   keep it out of registration (the same hold-out rule as Step 4's
   unclassified slice) and record its merge or re-registration trigger in
   the session report.
6. Register per-context `term` artifacts for the language (homonyms across
   contexts are expected and visible as same-named terms in different
   contexts; a `names` relation links a term to the concept it names).
   Before Checkpoint 5, sweep the final term set against the Step 2.3 mined
   list: every homonym pair is declared with a per-context definition that
   distinguishes it and linked with a `distinct-from` relation between the
   two term artifacts; every synonym pair across contexts (different words,
   same meaning) is linked with `aligns-with` — an undeclared homonym
   surfaces later as a review finding.
7. Link every context to the subdomain it realizes with an `implements`
   relation; a context with no realizing subdomain is an orphan — register
   the subdomain it serves, reject the split, or hold both out as
   candidates when the subdomain itself lacks classification evidence (do
   not register an unevidenced subdomain to cure an orphan). Record the
   owning team in the `boundedContext.ownership` spec field — `unassigned`
   is a valid value and is itself a finding.

Artifacts: `bounded-context` per context (each with an `implements`
relation to its realizing `subdomain`), `term` per concept word.
Engagement-level artifacts (`domain-vision`, `subdomain`) use the
engagement's area slug as their `context` segment — the workspace-level slug
the sponsor names for the area (often the product or organization slug),
recorded in the session report at Step 1; per-context artifacts
use the context's slug.
**Checkpoint 5 (human): context boundaries approved.**

## Step 6 — Map the contexts

Entry: approved boundaries. Work — pattern selection and failure modes in
`references/context-mapping.md`:

1. For every pair of contexts that exchanges data or events, author one
   `context-relationship` artifact owned by the downstream context, with the
   mandatory `relationship` spec: `pattern` (closed list), optional
   `contractOwner`, `translation`, `coordination`. When the direction of an
   edge or the pattern is not settled by Step 2 evidence, walk one scenario
   across the boundary first (method in
   `references/message-flow-modeling.md`). A platform-wide fan-out edge
   (identity or audit reaching every context) registers one artifact per
   evidenced consumption pair, never one per context on the map; where no
   per-pair evidence exists, one representative artifact owned by the hub
   may stand in, it then carries no `upstream-of` edges, and it declares
   that loss in its `coordination` field.
2. The `pattern` field is single-valued, so record the dominant pattern and
   put the rest in the spec's free fields. Greenfield defaults: internal
   seams → an open host service owned by the upstream (`pattern:
open-host-service`, `contractOwner: upstream`, the customer-supplier
   collaboration named in `coordination`; the published language is the
   upstream's `term` set — an open host service without that shared term
   set is a half-pattern: register the terms or record the risk); legacy or
   external edges → `anticorruption-layer`; low-fidelity-tolerance exports
   → `conformist`; a legacy or acquired system you refuse to model gets
   `big-ball-of-mud`, recorded by the consuming side — the containment
   decision, revisited at the map's review cadence.
3. Shared kernel is a budgeted exception: name the exact artifact inventory
   and the coordination mode; anything unlisted is out of the kernel.
   Separate ways is a valid recorded decision (non-integration on purpose)
   and gets a `context-relationship` artifact with `pattern: separate-ways`
   so the decision survives into the baseline instead of living only in the
   session report.
4. Link contexts with `upstream-of` edges (source serves target) and record
   the map's review cadence in each relationship's `coordination` field —
   an unreviewed map past its recorded cadence is a finding to raise at the
   next checkpoint. When a context is merged, dissolved or renamed, every
   edge and term touching it is re-derived explicitly and a dropped edge is
   a recorded decision — a restructure after the adversarial review re-opens
   Step 7 for the affected surface. Wire the map into the graph: `references`
   relations from the relationship artifact to the upstream `term` artifacts,
   and a `verification` artifact with a `verifies` relation to the
   relationship once an automated contract suite covers the edge.
5. Before Checkpoint 6, run an edge-completeness sweep: every context has at
   least one relationship artifact (an exchange or a separate-ways
   decision) — a context with none is either a discovery gap or a missing
   separate-ways decision, and a silent silo is a review finding.

Artifacts: `context-relationship` per evidenced edge (per pair; see item 1
for fan-outs) plus `upstream-of` relations
between the bounded contexts.
**Checkpoint 6 (human): context map approved.**

## Step 7 — Adversarial review, then register and baseline

Entry: all drafts exist. Work:

1. Run the `adversarial-analysis` skill against the candidate baseline.
   Strategic probes: which claimed core subdomain survives the substitution
   test? Which boundary would merge if one team owned both sides? Which
   pattern was chosen by default rather than by evidence? Every finding
   amends a draft or is recorded as an accepted risk.
2. Register every approved draft with `know propose` — candidates held out
   in Step 5 stay out — then run `know validate` and
   `know graph` as a schema gate — proposals' relations are not resolved,
   so a green pre-promotion run proves little about the final graph. A past
   pivotal event leaves the report as a `pivotal-event` proposal carrying
   its `reshapes` edge to the bounded context it reshaped — the edge is
   part of the artifact, not an afterthought. At
   engagement scale, register through the knowledge-engine's sanctioned
   scripted loop (one `propose` per file, resumable by existing proposal
   file); the gate stays this batch-level validate and graph.
3. The human promotes approved artifacts (knowledge-engine promotion
   procedure), then ratifies the promoted set with `know governance ratify`
   (this is also where earlier checkpoints' approved ids land, because
   ratify cannot name ids that are not yet registered), then creates the
   strategic snapshot with `know baseline create <name>` and adopts it —
   `know baseline adopt <name> --by <the human who decided to adopt>`.
   After promotion re-run `know validate` and `know graph` — both must be
   clean over canonical artifacts.

Exit (completion criteria):

1. `know validate` exits 0; `know graph` resolves every relation.
2. Every subdomain carries a classification with evidence; at least one
   generic and a minority of core, or an explained exception.
3. Every approved context has its term set; every integration edge has a
   context-relationship artifact.
4. Every past pivotal event carries its `reshapes` edge; every open question
   and assumption from Steps 1–6 is either resolved in an artifact or
   registered as an `assumption` / `hot-spot` artifact still visible as
   unresolved — no unknown got silently dropped.
5. `know baseline verify --adopted` exits 0.

Hard rules:

- Never auto-approve: proposals only; promotion and adoption are human acts.
- Never turn a context boundary into a deployment boundary — contexts are
  model boundaries; services are a separate decision with separate evidence.
- Capabilities and hypotheses stay in the session report; only promoted
  knowledge becomes artifacts.
- Never write `know/` canonical files by hand — proposals through the CLI.
- Do not weaken a check to make a session pass.

Handoff: the approved strategic baseline is the entry condition for
tactical-domain-design, which works inside one approved bounded context.
Deployment-unit composition is a separate decision owned by
`service-design`, which consumes this same baseline; never encode services
in strategic artifacts.
