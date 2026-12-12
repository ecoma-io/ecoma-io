---
name: knowledge-engine
description: 'Operate the Ecoma knowledge engine: turn design-session outputs into typed artifacts, link them to real source, compute default-deny impact, record and check verification evidence, create and verify baselines, and reconcile code drift through proposals. USE WHEN adding or changing knowledge under know/, linking an artifact to source, checking evidence freshness, analysing the impact of a change, or reconciling drift. EXAMPLES: register a bounded-context artifact, add an invariant artifact, link an aggregate to its source file, check impact of a diff, record evidence for a verification artifact, verify a baseline, reconcile drift.'
---

# Knowledge engine lifecycle

The knowledge engine keeps domain and architecture knowledge connected to the
real source tree, tests and verification evidence. The canonical form is YAML
under `know/`, but every read, check and proposal goes through the
`know` CLI — the CLI owns schema validation, semantic validation, the
graph, impact analysis, fingerprints, evidence and baselines. This skill never
reimplements any of that logic and never bypasses a check; it drives the CLI.

Run every command from the workspace root:

```bash
pnpm exec tsx tools/cli/knowledge/index.ts <command> [args]
```

## Cold start

If `know/` does not exist yet, create the skeleton first — this is the
sanctioned first-write path:

```bash
mkdir -p know/artifacts know/proposals know/evidence know/baselines
```

`validate` fails closed on a missing `know/artifacts` directory and tells you
to come back here. Knowledge grows from proposals, not from hand-edited
canonical files, so even the first artifact enters as a proposal (Step 2).

## Layout and ownership

| Path                                         | Contents                                                                                                                                       | Who writes it                                                                                             |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `know/artifacts/<context>/*.yaml`            | Canonical approved artifacts                                                                                                                   | A human, after review                                                                                     |
| `know/proposals/<engagement>/<group>/*.yaml` | Proposed artifacts and relations, namespaced per engagement (`authored`, `links`, `reconcile`, `source-scan`; engagement defaults to `shared`) | The CLI (`propose`, `link`, `link-relation`, `source scan --propose`, `reconcile`), then a human promotes |
| `know/evidence/*.yaml`                       | Sealed verification evidence                                                                                                                   | The CLI (`evidence record`) only                                                                          |
| `know/baselines/*.yaml`                      | Immutable baseline snapshots                                                                                                                   | The CLI (`baseline create`) only                                                                          |
| `know/adoption.yaml`                         | Baseline adoption records                                                                                                                      | The CLI (`baseline adopt`) only, on a human decision                                                      |
| `know/governance/ratifications/*.yaml`       | Immutable ratification manifests naming a set of artifact ids                                                                                  | The CLI (`governance ratify`) only, on a human decision                                                   |

Working notes from design sessions never enter `know/`: they live in the
project's gitignored `tmp/` directory (see the design skills' session
record).

An artifact is a typed node with a semantic id `context:kind:name`, a kind
from the closed list (bounded-context, subdomain, module, aggregate, entity,
value-object, invariant, domain-event, domain-service, port, use-case,
command, query, architecture-decision, layer-contract, assumption, hot-spot,
pivotal-event, verification, domain-vision, context-relationship, term,
scenario, business-rule, service, infrastructure), a status
(draft, proposed, reviewed, approved, deprecated, superseded, rejected), a
summary, relations, source mappings and provenance. Kind-specific structured
specs are enforced per kind: `verification` on verification artifacts,
`invariant` (statement, scope, guarantee, detection for eventual ones,
`enforcement` rung that must be `eventual-detection` when the guarantee is
eventual) on invariants, `classification` (tier with evidence) on subdomains,
`lifecycle`
(states and transitions) on aggregates, `relationship` (pattern and
options) on context relationships, `boundedContext` (ownership; `unassigned`
is allowed and is itself a finding to resolve) on bounded contexts,
`service` (ownership; `unassigned` is allowed and is itself a finding to
resolve; runtime — `workers`, `on-prem` or `any`) on services,
`infrastructure` (capability — what the mechanism provides) on infrastructure
artifacts, `decision` (decision, decidedBy, decidedAt, alternatives each with option and
whyNot, optional acceptedRisks each with risk and optional mitigation) on
architecture decisions, `assumption` (claim, owner, resolvingCheckpoint, and
when resolved a `resolvedBy` semantic id plus `resolvedAt`) on assumptions,
`hotSpot` (question, owner, evidenceNeeded, optional blocks) on hot
spots and `pivotalEvent` (statement, occurredAt as an ISO date, instance,
significance) on pivotal events — only events that already happened; a
projected pivotal event registers as an `assumption` whose `resolvedBy` may
point at the `pivotal-event` once it materializes. `supersededBy` names the replacing
artifact and is required exactly when `status` is `superseded` — replacement
is a new artifact plus a `replaces` edge, never an in-place rewrite of
approved content. The schema, the semantic checks and the relation types live
in `libs/engineering/knowledge-model/src/artifact.ts` (graph-level rules in
`graph.ts`) — read them before authoring; the authoring procedure is this
skill.

## Step 0 — Intake from design sessions

Discovery methodology is owned by the design skills, not by this one:
`strategic-domain-design` runs problem/solution-space discovery,
`tactical-domain-design` runs modeling inside one approved context and
`service-design` runs deployment-unit composition. This
skill converts their session outputs into artifacts — a discovery run of its
own would duplicate their work and compete with their decisions.

Turn the design-session outputs into artifacts in this order, never
inferring business meaning from the AST alone:

1. One `bounded-context` per context, plus `subdomain` (problem-space slice)
   or `module` (code-structure grouping) where the shape is clear.
2. `aggregate`, `value-object`, `invariant`, `domain-event`, `domain-service`,
   `port` — the model itself.
3. `use-case`, `command`, `query` — the CQRS surface.
4. `architecture-decision` and `layer-contract` when a decision or boundary
   was actually made.
5. `assumption` (expert-marked uncertainty with a resolving checkpoint) and
   `hot-spot` (open question with the evidence needed to settle it) as soon
   as the session marks them — they are first-class knowledge, not residue
   in a working report. An assumption's `resolvingCheckpoint` and a
   ratification manifest's `--checkpoint` share one naming convention,
   `<engagement-slug>:<checkpoint-name>`, so a reader can see which manifest
   is expected to resolve the assumption; the join is by convention only —
   no command checks the format or matches the two.
6. `pivotal-event` for past events only — one per engagement-level boundary
   reshaping, with a concrete instance and date, registered with the
   engagement's other proposals; a projected pivotal event belongs to item 5
   as an `assumption` instead.
7. `service` and `infrastructure` when the `service-design` skill ran — one
   `service` per deployment unit, with `composes` relations to the bounded
   contexts it composes, `reaches` (`via` transport) relations to peer
   services behind network seams, `requires` relations to the infrastructure
   mechanisms it depends on, and the composition architecture decision from
   the same session.
8. `verification` last, and only with a real test spec (Step 5).

Granularity rules: one `bounded-context` per context; a `subdomain` is a
problem-space slice and a `module` is a structural grouping inside it — do not
mix the two vocabularies for the same thing. Stop the session when every
invariant touching a trust boundary, money movement or data-loss risk is
captured; remaining unknowns become `assumption` or `hot-spot` artifacts, not
guesswork artifacts. Evidence fields are self-contained: they cite durable
sources (documents, systems, people with dates) or carry the content inline —
a pointer into gitignored working notes is not evidence.

Write each candidate as a draft YAML (Step 2) and register it with
`know propose`; nothing from the session enters `know/` unreviewed.

## Step 1 — Validate before and after every change

```bash
pnpm exec tsx tools/cli/knowledge/index.ts validate
```

Exit 0 means: every canonical artifact and every proposal passes the JSON
Schema and the semantic checks, and each set has no internal duplicate ids.
Exit 1 prints findings — fix the source YAML, never the check. Scope limits
you must know: relation resolution runs over canonical artifacts only, and
duplicate detection runs within each set but never across sets — a proposal
may share an id with the canonical artifact it refines (`link` does that by
design), and a single leftover proposal copy after an incomplete promotion is
invisible to `validate` (only two leftover copies of one id collide).
Canonical artifacts must therefore never depend on a target that
exists only as a proposal. Validation fails closed: a missing `know/artifacts`
directory or an unreadable file is a finding, not an empty result.

CI runs the gates (in `.github/workflows/_ci-validation.yaml`) on affected
pull-request runs: `validate`, `baseline verify --adopted` and `impact
--diff <merge-base> --review-scoped` — the review-scoped mode fails on
`mustReview` and `mustReverify` and ignores `unknown`. There is no
`--latest` fallback: until a baseline is adopted (a human decision, Step 6),
`baseline verify --adopted` fails in CI, so adopt before opening pull
requests that touch `know/`. Knowledge goes first and code
follows: discovery is independent of implementation, so an `unknown` changed
path is undiscovered backlog, not a violation — `--fail-on-impact` as-is
denies everything outside the map and would fail every pull request,
including knowledge-only ones, so it stays a manual option while
`--review-scoped` is the CI gate. The gate catches
corruption and staleness, it does not attest authorship.

## Step 2 — Author or change an artifact

Write a draft YAML with the full artifact (id, kind, title, context, summary,
relations, sourceMappings); `provenance` is optional because `propose` forces
the proposal envelope (`status: proposed`, `origin: authored`, your
`--author`, today's date, `approval: null`) — an authored proposal can never
carry an approval record. Then register it:

```bash
pnpm exec tsx tools/cli/knowledge/index.ts propose --file <draft.yaml> [--author <name>] [--engagement <slug>]
```

`propose` validates the draft with the same schema and semantic checks as
`validate` and refuses to write anything invalid. Re-running with an edited
draft overwrites the proposal for the same id. Proposals live under
`know/proposals/<engagement>/<group>/` — groups `authored`, `links`,
`reconcile` and `source-scan`; `--engagement` defaults to `shared`, so
parallel engagements register drafts without contending for one directory.
There is no retract command:
to discard a mistaken draft, delete every proposal file carrying that id
under `know/proposals/**` — the canonical set is untouched and `validate`
stays clean. At engagement scale (hundreds of drafts), a scripted loop of
one `propose` per file is the sanctioned registration path: each call is
independent and idempotent per id, a resumable run skips drafts whose
proposal file already exists, and the gate stays the batch-level `validate`
and `graph` after the loop completes. Artifact rules:

- The id, `kind` and `context` must agree. `<context>:aggregate:<name>`
  must be `kind: aggregate` and `context: <context>`.
- Every `sourceMappings` entry names a `role` (unique inside the artifact), a
  repository-relative `path` and a `symbol` that is a real declaration in that
  file — a top-level declaration or a qualified `Class.method` member. A
  re-export is not a declaration — link the file that declares the symbol.
  `propose` trusts the draft here; `link` is what enforces it, with a
  TypeScript AST for `.ts`, `.mts` and `.cts` and word-boundary matching for
  other extensions (including `.tsx`, Go, Rust); `reconcile` re-checks the
  symbol on drift, while `evidence` and `baseline create` re-check only the
  file path and hash — a renamed symbol inside an unchanged file passes both.
  Verify the symbol by reading the file yourself.
- Relations point at semantic ids and use a relation type from the closed
  list. Prefer `contains` for structural membership, `documents` for
  knowledge about a subject, `depends-on` for a runtime/logical dependency,
  `implements` for a port, layer contract, capability or business rule,
  `verifies` for verification artifacts, `refines` for more precise
  knowledge and `replaces` for supersession. The directed edges added for
  design workflows are `upstream-of` (bounded context serves another),
  `enforces` (aggregate enforces an invariant), `emits` (aggregate records a
  domain event), `targets` (command changes an aggregate), `reacts-to`
  (rule reacts to an event), `issues` (rule issues a command), `violates`
  and `exercises` (scenario probes an invariant or walks a use case),
  `handles` (use case handles a command), `names` (term names a
  concept), `aligns-with` / `distinct-from` (shared-language alignment:
  two terms across context boundaries mean the same thing or are an
  intentional homonym) and `reshapes` (pivotal event anchors the bounded
  context it reshaped), `composes` (a service composes a bounded context),
  `reaches` (a service calls another service over the network, with `via`
  naming the transport — `tcp`, `http`, `service-binding` or `queue`) and
  `requires` (a service depends on an infrastructure mechanism).
  Graph-level rules apply: `verifies` only from
  verification artifacts, `replaces` only within one kind and acyclically,
  `upstream-of`
  only between bounded contexts, `reshapes` only from a pivotal event to a
  bounded context, `composes` only from a service to a bounded context,
  `reaches` only from a service to a service and always with `via`,
  `via` belongs on no relation other than `reaches`,
  `requires` only from a service to an infrastructure artifact,
  `names` only from term artifacts and only
  to model concepts, `aligns-with` and `distinct-from` only between term
  artifacts from two different contexts, and `supersededBy` must be answered
  by a
  `replaces` edge on the successor; an assumption's `resolvedBy` must point
  at an artifact that exists in the graph. Relations may carry per-relation
  `provenance` (origin `authored`/`generated`/`derived`, author, recordedAt)
  — the CLI stamps what it writes, drafts are stamped on `propose`, and an
  unstamped relation inherits the artifact's provenance.
- Summaries are business meaning, not restatements of the code.

Then run `validate`, `graph` and `inspect <artifact-id>`:

```bash
pnpm exec tsx tools/cli/knowledge/index.ts graph
pnpm exec tsx tools/cli/knowledge/index.ts inspect <artifact-id>
```

`graph` reports edges, unresolved relations, duplicate ids, artifact counts
per kind (`byKind`) and per context (`byContext`) and exits non-zero when
canonical findings, unresolved relations or duplicate ids exist. `inspect`
searches canonical artifacts first, then proposals, and marks which one it
found (`source: canonical` or `source: proposal`).

## Promoting a proposal

Promotion is a human decision executed as: copy the proposal file into
`know/artifacts/<context>/`, set `status: approved` and fill
`provenance.approval` (`approvedBy`, `approvedAt`), delete **every** proposal
file carrying that artifact id under `know/proposals/**` (`authored/`,
`links/`, `reconcile/` and `source-scan/` can each hold one; duplicate
detection is per set, so one forgotten copy sits next to the canonical
artifact without a finding — only a second leftover copy collides), then
re-run `validate` and
follow the completion criteria. Promote a closed dependency set — an artifact
plus the peers its canonical relations target — before running `validate`:
canonical relation resolution never reaches across into a proposal, so
half-promoting a set produces unresolved-relation findings. Never approve your
own proposal silently; approval is a human decision, and the record is a
governance claim, not a signature — the human review is the diff plus the
record, and an agent writing either without a human decision defeats the gate.
Executing the decision is not the decision: once a human ratifies a named set
of artifact ids (one recorded approval covers the batch), the mechanical steps
above — copying, stamping the approval, deleting proposal copies — may be run
by an agent or a script, with `validate` as the gate afterwards. Record the
ratification itself as a manifest (below) so the batch approval is auditable
and the baseline gate can classify later drift as owned.

## Ratification manifests

```bash
pnpm exec tsx tools/cli/knowledge/index.ts governance ratify <name> --ids <id,id,...> --checkpoint <checkpoint> --by <name> [--engagement <slug>] [--note <text>]
pnpm exec tsx tools/cli/knowledge/index.ts governance verify
```

A ratification manifest is the immutable record of one human approval: a
named set of artifact ids, the checkpoint that produced them, the approver,
the date and the repository commit `ratify` ran on. `ratify` refuses an
existing name (manifests are never rewritten), an id that exists neither
canonically nor as a proposal, an id named twice inside one set, and a
workspace without a real commit. One id is ratified by exactly one manifest —
a second `ratify` naming an already-ratified id is a `governance verify`
finding; a superseding decision registers a new set with new ids. `governance
verify` fails closed on malformed manifests, a name that does not match its
file name, cross-manifest overlap and an id that exists neither canonically
nor as a proposal — the guard against deleting a ratified artifact without a
superseding decision: while any finding exists the ratified
set is empty and no drift counts as owned. `validate` audits the manifests
too, so a broken manifest fails the same run as a broken artifact.

## Step 3 — Discover and link source

```bash
pnpm exec tsx tools/cli/knowledge/index.ts source scan [--propose] [--engagement <slug>]
pnpm exec tsx tools/cli/knowledge/index.ts link <artifact-id> --path <repo-relative-path> --symbol <Symbol> [--role <role>] [--engagement <slug>]
pnpm exec tsx tools/cli/knowledge/index.ts link-relation <artifact-id> --type <relation-type> --target <target-id> [--engagement <slug>]
```

`source scan` has a fixed scope: it reports semantic ids declared in
`libs/contexts` and `libs/foundation` only, in `.ts`/`.mts`/`.cts` files only
(apps, services, jobs, tools, e2e and non-TypeScript languages are not
scanned). With `--propose` it writes proposals for artifacts that do not exist
yet. `link` writes a proposal that adds a source mapping to a copy of the artifact;
the proposal carries the artifact's own relations and nothing else. `link` is
idempotent: the
exact same path, symbol and role is a no-op, the same path and symbol with a
different role updates that role, and the proposal's `createdAt` stays stable
across re-links. `link` never edits canonical artifacts and requires the
artifact to exist in `know/artifacts`. `link-relation` is the counterpart for
relations: it writes a proposal that appends one relation (with `generated`
provenance) to a copy of an existing artifact, enforces the guarded pair
rules up front (`upstream-of` between two bounded contexts, `reshapes` from
a pivotal event to a bounded context, `composes` from a service to a bounded
context, `reaches` from a service to a service and only with `--via`,
`requires` from a service to an infrastructure artifact), and is idempotent
on the same type and
target. Both write into the engagement namespace from `--engagement` (default
`shared`). A human reviews and promotes proposals
into `know/artifacts/`.

## Step 4 — Analyse impact (default deny)

```bash
pnpm exec tsx tools/cli/knowledge/index.ts impact --files <repo-relative-path>
pnpm exec tsx tools/cli/knowledge/index.ts impact --diff origin/main
pnpm exec tsx tools/cli/knowledge/index.ts impact --artifact <artifact-id> --fail-on-impact
```

`--files` takes a comma-separated list of repository-relative paths. The
report lists `changed` files, `affected` artifacts (direct mapping owners
plus the reverse relation closure), `mustUpdate` (direct mapping owners — their
source changed, so the knowledge must be re-read and updated),
`mustReview` (affected invariants — the knowledge that must be re-read and
re-approved for the change), `mustReverify` (affected verification artifacts —
their evidence must be re-recorded), `notPropagated` (same-context artifacts
outside the closure, excluding `bounded-context` roots), `unaffected`
(artifacts in untouched contexts) and `unknown` (changed paths with no
artifact mapping). Every artifact also gets an explicit `outcomes` entry
(`must-update`, `must-review`, `must-reverify`, `affected`, `unreviewed`,
`unaffected`). Affected and unreviewed artifacts also carry a `tiers` entry
when their context realizes a classified subdomain (via `implements`; a
changed `subdomain` reports its own tier; several tiers on one context
collapse to the core tier) — display only, the gate never reads it. Every
relation type propagates in reverse and the traversal
keeps a visited set, so the closure never depends on edge order and cycles
terminate; `mustReview` is every reachable invariant.

`--diff <revision>` is a two-dot diff of `<revision>` against the current
working tree, and untracked files are always included in `changed`. If the
named revision is stale (other branches merged into it since), files that
changed on the far side of the revision pollute `changed` and `unknown` —
in CI, diff against a freshly fetched merge base of the target branch, not a
long-lived branch head.

`notPropagated` is information, not a claim that those artifacts are unaffected
— treat an unexplained entry as worth a manual read. `unknown` is a
fail-closed signal: silence is not "no impact". In CI the gate runs
`--review-scoped` against a freshly fetched merge base (Step 1); reserve
`--fail-on-impact` for surfaces where the map provably covers every changed
path. Impact,
like relation resolution, reads canonical artifacts only: proposals
contribute nothing to the graph, so before the first promotion an impact run
reports `unknown` for every changed path — clean output there proves
nothing about proposal coverage.

## Step 5 — Record and check verification evidence

A verification artifact declares a spec: `project` (Nx project name), `runner`
(`vitest`), `config` (vitest config path) and `testNames` (the exact test
titles, or full names). `evidence record` requires the verification artifact to
exist in `know/artifacts` with `status: approved` — propose, promote, then
record; a proposal cannot carry evidence. The CLI runs
`vitest run --config <config>` at the workspace root — the scoping lives
entirely in the config file; `project` is recorded as provenance, not used to
scope the run. It confirms the named tests exist and passed, and seals the
result.

```bash
pnpm exec tsx tools/cli/knowledge/index.ts evidence record <verification-id>
pnpm exec tsx tools/cli/knowledge/index.ts evidence check <verification-id>
pnpm exec tsx tools/cli/knowledge/index.ts evidence check --all
```

Evidence records the artifact fingerprint, a sha256 per mapped source file, a
sha256 over the recorded test output and a sha256 over the evidence file; the
commit sha is provenance, not a freshness condition. Fingerprints normalize a
BOM, CRLF line endings, trailing whitespace and repeated blank lines, so a
platform checkout does not stale them; any other text change — including a
formatter reflow or a comment edit in an artifact — does, and requires
re-recording through `evidence record`. That conservatism is deliberate:
false staleness costs one re-record, false freshness costs a wrong proof.
`check` (or `check --all` for every verification artifact) fails closed when
evidence is missing, when the artifact or a mapped source changed after the
evidence was recorded, when the evidence file was tampered with, or when a
named test is missing, ambiguous or failed. The seal proves local integrity
against accidental edits and re-recording; it is not a trusted signature
anchor, so an actor who can rewrite both the artifact and the evidence can
recompute it. Record evidence only after the tests really pass — never write
or edit an evidence file by hand.

## Step 6 — Baseline, adopt and reconcile drift

```bash
pnpm exec tsx tools/cli/knowledge/index.ts baseline create <baseline-name> [--by <creator>]
pnpm exec tsx tools/cli/knowledge/index.ts baseline verify <baseline-name>
pnpm exec tsx tools/cli/knowledge/index.ts baseline verify --latest
pnpm exec tsx tools/cli/knowledge/index.ts baseline verify --adopted
pnpm exec tsx tools/cli/knowledge/index.ts baseline adopt <baseline-name> --by <adopter>
pnpm exec tsx tools/cli/knowledge/index.ts baseline status
pnpm exec tsx tools/cli/knowledge/index.ts reconcile
pnpm exec tsx tools/cli/knowledge/index.ts summary <baseline-name>
```

A baseline is an immutable snapshot of artifact fingerprints, source
fingerprints and evidence state; `baseline create` refuses to overwrite an
existing name and refuses to run while canonical knowledge has findings,
duplicate ids, unresolved relations, graph semantic findings or stale
evidence. The creator is recorded on the baseline (`--by`, default
`agent`). `baseline verify` reports added, removed and changed artifacts,
stale evidence and a `problems` list (unresolved relations and graph
semantic findings), and exits non-zero on drift; it also detects any
hand-edited canonical artifact — its fingerprint no longer matches the
recorded one — and `--latest` verifies the newest baseline by creation time.
Drift whose ids are named by a valid ratified manifest is _owned drift_: it
is reported under `ownedDrift` and does not fail verification, while
`added`, `removed` and `changed` carry only drift no manifest covers. Stale
evidence, validation problems and manifests with findings are never ownable —
manifest findings make every drift unowned, so a broken manifest re-arms the
gate instead of opening it.

Adoption is the governance act that names one verified baseline as the
active reference: `baseline adopt` verifies first and refuses a failing
baseline, requires an explicit `--by` adopter, and appends a record to
`know/adoption.yaml`; the last record wins and `baseline status` shows it
next to the latest baseline. `baseline verify --adopted` verifies the
adopted baseline — once adoption exists, this is the CI gate (with
`validate`; impact gates review-scoped per Step 1). The change flow on drift: fix the
code or propose knowledge corrections, get them approved, re-record
evidence, `baseline create` a new snapshot and adopt it. Adopting a
different baseline is how the active reference moves; baseline files
themselves are never rewritten.

Supersession is the sanctioned exception to "canonical files are never
hand-edited": the old artifact is edited in place only to set `status:
superseded` and `supersededBy`, the replacement is a new artifact with a
`replaces` edge, and the old artifact's content is otherwise untouched.
This is also how an `assumption` resolves: when the checkpoint it named
arrives, register the artifact that answers it (for a projected pivotal
event, the `pivotal-event` artifact — promote it first, because `resolvedBy`
may only point at a canonical id), propose a replacement `assumption` whose
`resolvedBy` names that id, supersede the old one, and ratify the new ids.
That edit immediately stales the adopted baseline, so the flow continues
with `baseline create` and `baseline adopt` — a supersession that stops
before the new baseline is unfinished.

`reconcile [--engagement <slug>]` compares artifacts against
the real tree and writes proposals for mapped files or symbols that no longer
exist — it never edits canonical artifacts and never approves anything.
Unmapped semantic ids in source are found by `source scan --propose`; a test
name that disappeared from a verification artifact is caught by
`evidence check`, not by `reconcile`. Review every proposal and promote only
what is correct.

## Hard rules

- Never auto-approve knowledge, relations or baselines. The CLI proposes; a
  human approves.
- Never silently modify approved knowledge during reconciliation, and never
  hand-edit `know/evidence` or `know/baselines` — regenerate through
  the CLI.
- Never infer business meaning from the AST alone; scan and reconcile output is
  a proposal.
- Keep the business layer free of knowledge-engine imports. Knowledge points at
  code, not the reverse.
- Do not loosen a check to make a run pass; fix the YAML or the source.

## Completion criteria

A knowledge change is done when:

1. `validate` exits 0 with no findings (canonical artifacts, proposals,
   duplicate ids and canonical relation resolution all clean).
2. `graph` resolves every relation and `inspect` shows the expected artifact
   from the expected source.
3. `impact` for the changed files lists the artifacts you expect and no
   unexpected `unknown` path.
4. Every touched verification artifact has fresh evidence from `evidence
record` and `evidence check` exits 0.
5. `baseline verify --adopted` (or `--latest` when nothing is adopted yet)
   is clean, or the drift is explained by an approved change and a new
   baseline was created and adopted.
