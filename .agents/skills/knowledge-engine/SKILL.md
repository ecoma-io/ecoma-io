---
name: knowledge-engine
description: 'Operate the Ecoma knowledge engine: discover and model a domain area, author approved artifacts, link them to real source, compute default-deny impact, record and check verification evidence, create and verify baselines, and reconcile code drift through proposals. USE WHEN exploring or modelling a domain area, adding or changing knowledge under know/, linking an artifact to source, checking evidence freshness, analysing the impact of a change, or reconciling drift. EXAMPLES: model a bounded context for the first time, add an invariant artifact, link an aggregate to its source file, check impact of a diff, record evidence for a verification artifact, verify a baseline, reconcile drift.'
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

| Path                              | Contents                         | Who writes it                                                                     |
| --------------------------------- | -------------------------------- | --------------------------------------------------------------------------------- |
| `know/artifacts/<context>/*.yaml` | Canonical approved artifacts     | A human, after review                                                             |
| `know/proposals/**`               | Proposed artifacts and relations | The CLI (`propose`, `link`, `scan --propose`, `reconcile`), then a human promotes |
| `know/evidence/*.yaml`            | Sealed verification evidence     | The CLI (`evidence record`) only                                                  |
| `know/baselines/*.yaml`           | Immutable baseline snapshots     | The CLI (`baseline create`) only                                                  |
| `know/adoption.yaml`              | Baseline adoption records        | The CLI (`baseline adopt`) only, on a human decision                              |

An artifact is a typed node with a semantic id `context:kind:name`, a kind
from the closed list (bounded-context, subdomain, module, aggregate, entity,
value-object, invariant, domain-event, domain-service, port, use-case,
command, query, architecture-decision, layer-contract, verification,
domain-vision, context-relationship, term, scenario, business-rule), a status
(draft, proposed, reviewed, approved, deprecated, superseded, rejected), a
summary, relations, source mappings and provenance. Kind-specific structured
specs are enforced per kind: `verification` on verification artifacts,
`invariant` (statement, scope, guarantee, detection for eventual ones) on
invariants, `classification` (tier with evidence) on subdomains, `lifecycle`
(states and transitions) on aggregates and `relationship` (pattern and
options) on context relationships. `supersededBy` names the replacing
artifact and is required exactly when `status` is `superseded` — replacement
is a new artifact plus a `replaces` edge, never an in-place rewrite of
approved content. The schema, the semantic checks and the relation types live
in `libs/engineering/knowledge-model/src/artifact.ts` (graph-level rules in
`graph.ts`) — read them before authoring; the authoring procedure is this
skill.

## Step 0 — Discover the domain

A _discovery session_ is an adversarial-analysis run over a domain area using
the method in `.agents/skills/adversarial-analysis/references/domain-analysis.md`
(challenge questions, glossary conflicts, scenario construction). Its outputs
are the raw material for knowledge: candidate boundaries, invariants, domain
events, scenarios, context relationships and unresolved domain questions.

Turn those outputs into artifacts in this order, never inferring business
meaning from the AST alone:

1. One `bounded-context` per context, plus `subdomain` (problem-space slice)
   or `module` (code-structure grouping) where the shape is clear.
2. `aggregate`, `value-object`, `invariant`, `domain-event`, `domain-service`,
   `port` — the model itself.
3. `use-case`, `command`, `query` — the CQRS surface.
4. `architecture-decision` and `layer-contract` when a decision or boundary
   was actually made.
5. `verification` last, and only with a real test spec (Step 5).

Granularity rules: one `bounded-context` per context; a `subdomain` is a
problem-space slice and a `module` is a structural grouping inside it — do not
mix the two vocabularies for the same thing. Stop the session when every
invariant touching a trust boundary, money movement or data-loss risk is
captured; remaining unknowns stay in the report, not as guesswork artifacts.

Write each candidate as a draft YAML (Step 2) and register it with
`know propose`; nothing from the session enters `know/` unreviewed.

## Step 1 — Validate before and after every change

```bash
pnpm exec tsx tools/cli/knowledge/index.ts validate
```

Exit 0 means: every canonical artifact and every proposal passes the JSON
Schema and the semantic checks, and each set has no internal duplicate ids.
Exit 1 prints findings — fix the source YAML, never the check. Scope limits
you must know: relation resolution and duplicate detection run over canonical
artifacts only; a proposal's relations are not resolved and a proposal may
share an id with the canonical artifact it refines (`link` does that by
design). Canonical artifacts must therefore never depend on a target that
exists only as a proposal. Validation fails closed: a missing `know/artifacts`
directory or an unreadable file is a finding, not an empty result.

Once the first baseline exists, wire exactly these three checks into CI —
`validate`, `impact --fail-on-impact` and `baseline verify` (`--latest`
before the first adoption, `--adopted` after it); the gate
catches corruption and staleness, it does not attest authorship. `baseline
create` prints this reminder (`followUps`) every time it runs, so the trigger
is the first baseline itself.

## Step 2 — Author or change an artifact

Write a draft YAML with the full artifact (id, kind, title, context, summary,
relations, sourceMappings); `provenance` is optional because `propose` forces
the proposal envelope (`status: proposed`, `origin: authored`, your
`--author`, today's date, `approval: null`) — an authored proposal can never
carry an approval record. Then register it:

```bash
pnpm exec tsx tools/cli/knowledge/index.ts propose --file <draft.yaml> [--author <name>]
```

`propose` validates the draft with the same schema and semantic checks as
`validate` and refuses to write anything invalid. Re-running with an edited
draft overwrites the proposal for the same id. Artifact rules:

- The id, `kind` and `context` must agree. `<context>:aggregate:<name>`
  must be `kind: aggregate` and `context: <context>`.
- Every `sourceMappings` entry names a `role` (unique inside the artifact), a
  repository-relative `path` and a `symbol` that is a real declaration in that
  file — a top-level declaration or a qualified `Class.method` member. A
  re-export is not a declaration — link the file that declares the symbol. The
  CLI enforces this with a TypeScript AST for `.ts`, `.mts` and
  `.cts`; for other extensions (including `.tsx`, Go, Rust) it falls back to
  word-boundary matching, so verify the symbol by reading the file yourself.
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
  `handles` (use case handles a command) and `names` (term names a
  concept). Graph-level rules apply: `verifies` only from verification
  artifacts, `replaces` only within one kind and acyclically, `upstream-of`
  only between bounded contexts, and `supersededBy` must be answered by a
  `replaces` edge on the successor. Relations may carry per-relation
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
`provenance.approval` (`approvedBy`, `approvedAt`), delete the proposal file,
then re-run `validate` and follow the completion criteria. Never approve your
own proposal silently; approval is a human decision, and the record is a
governance claim, not a signature — the human review is the diff plus the
record, and an agent writing either without a human decision defeats the gate.

## Step 3 — Discover and link source

```bash
pnpm exec tsx tools/cli/knowledge/index.ts source scan [--propose]
pnpm exec tsx tools/cli/knowledge/index.ts link <artifact-id> --path <repo-relative-path> --symbol <Symbol> [--role <role>]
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
artifact to exist in `know/artifacts`. A human reviews and promotes proposals
into `know/artifacts/`.

## Step 4 — Analyse impact (default deny)

```bash
pnpm exec tsx tools/cli/knowledge/index.ts impact --files <repo-relative-path>
pnpm exec tsx tools/cli/knowledge/index.ts impact --diff origin/main
pnpm exec tsx tools/cli/knowledge/index.ts impact --artifact <artifact-id> --fail-on-impact
```

The report lists `changed` files, `affected` artifacts (direct mapping owners
plus the reverse relation closure), `mustUpdate` (direct mapping owners — their
source changed, so the knowledge must be re-read and updated),
`mustReview` (affected invariants — the knowledge that must be re-read and
re-approved for the change), `mustReverify` (affected verification artifacts —
their evidence must be re-recorded), `notPropagated` (same-context artifacts
outside the closure, excluding `bounded-context` roots), `unaffected`
(artifacts in untouched contexts) and `unknown` (changed paths with no
artifact mapping). Every artifact also gets an explicit `outcomes` entry
(`must-update`, `must-review`, `must-reverify`, `affected`, `unreviewed`,
`unaffected`). Every relation type propagates in reverse and the traversal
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
fail-closed signal: silence is not "no impact". Use `--fail-on-impact` in CI
to fail when `unknown`, `mustReview` or `mustReverify` is non-empty.

## Step 5 — Record and check verification evidence

A verification artifact declares a spec: `project` (Nx project name), `runner`
(`vitest`), `config` (vitest config path) and `testNames` (the exact test
titles, or full names). The CLI runs `vitest run --config <config>` at the
workspace root — the scoping lives entirely in the config file; `project` is
recorded as provenance, not used to scope the run. It confirms the named
tests exist and passed, and seals the result.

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
`agent`). `baseline verify` (reports added, removed, changed and unresolved
artifacts plus stale evidence, exits non-zero on drift) also detects any
hand-edited canonical artifact — its fingerprint no longer matches the
recorded one — and `--latest` verifies the newest baseline by creation time.

Adoption is the governance act that names one verified baseline as the
active reference: `baseline adopt` verifies first and refuses a failing
baseline, requires an explicit `--by` adopter, and appends a record to
`know/adoption.yaml`; the last record wins and `baseline status` shows it
next to the latest baseline. `baseline verify --adopted` verifies the
adopted baseline — once adoption exists, this is the CI gate (with
`validate` and `impact --fail-on-impact`). The change flow on drift: fix the
code or propose knowledge corrections, get them approved, re-record
evidence, `baseline create` a new snapshot and adopt it. Adopting a
different baseline is how the active reference moves; baseline files
themselves are never rewritten.

`reconcile` compares artifacts against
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
