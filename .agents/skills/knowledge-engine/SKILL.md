---
name: knowledge-engine
description: 'Operate the Ecoma knowledge engine: author approved artifacts, link them to real source, compute default-deny impact, record and check verification evidence, create and verify baselines, and reconcile code drift through proposals. USE WHEN adding or changing knowledge under know/, linking an artifact to source, checking evidence freshness, analysing the impact of a change, or reconciling drift. EXAMPLES: add an invariant artifact, link an aggregate to its source file, check impact of a diff, record evidence for a verification artifact, verify a baseline, reconcile drift.'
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

## Layout and ownership

| Path                              | Contents                         | Who writes it                                                          |
| --------------------------------- | -------------------------------- | ---------------------------------------------------------------------- |
| `know/artifacts/<context>/*.yaml` | Canonical approved artifacts     | A human, after review                                                  |
| `know/proposals/**`               | Proposed artifacts and relations | The CLI (`link`, `scan --propose`, `reconcile`), then a human promotes |
| `know/evidence/*.yaml`            | Sealed verification evidence     | The CLI (`evidence record`) only                                       |
| `know/baselines/*.yaml`           | Immutable baseline snapshots     | The CLI (`baseline create`) only                                       |

An artifact is a typed node with a semantic id `context:kind:name`, a kind
from the closed list (bounded-context, subdomain, module, aggregate, entity,
value-object, invariant, domain-event, domain-service, port, use-case, command,
query, architecture-decision, layer-contract, verification), a status
(draft/proposed/approved/deprecated), a summary, relations, source mappings and
provenance. The schema, the semantic checks and the relation types live in
`libs/engineering/knowledge-model/src/artifact.ts` — read it before authoring.

## Step 1 — Validate before and after every change

```bash
pnpm exec tsx tools/cli/knowledge/index.ts validate
```

Exit 0 means: every canonical artifact and proposal passes the JSON Schema and
the semantic checks, every relation target resolves, and no id is duplicated.
Exit 1 prints findings — fix the source YAML, never the check. Validation fails
closed: a missing `know/artifacts` directory or an unreadable file is a
finding, not an empty result. The skill's completion criteria below still apply
to every change; wire the same three checks into CI once the first baseline
exists — that gate catches corruption and staleness, it does not attest
authorship.

## Step 2 — Author or change an artifact

- The id, `kind` and `context` must agree. `<context>:aggregate:<name>`
  must be `kind: aggregate` and `context: <context>`.
- Approved artifacts require an explicit approval record
  (`provenance.approval` with `approvedBy` and `approvedAt`). Never approve
  your own proposal silently; approval is a human decision. The CLI enforces
  that nothing reaches canonical status without a record, that proposals are
  never loaded as canonical and that evidence is only recorded for an approved
  artifact — but a record is a governance claim, not a signature, so the human
  review is the diff plus the record, and an agent writing either without a
  human decision defeats the gate.
- Every `sourceMappings` entry names a `role` (unique inside the artifact), a
  repository-relative `path` and a `symbol` that is a real declaration in that
  file. A re-export is not a declaration — link the file that declares the
  symbol.
- Relations point at semantic ids and use a relation type from the closed list.
  Prefer `contains` for structural membership, `documents` for knowledge about a
  subject, `depends-on` for a runtime/logical dependency, `implements` for a
  port or layer contract, `verifies` for verification artifacts, `refines` for
  more precise knowledge and `replaces` for supersession.
- Summaries are business meaning, not restatements of the code. Never infer
  business meaning from the AST alone: scan proposals are starting points for a
  human, not approved knowledge.

Then run `validate`, `graph` and `inspect <id>`:

```bash
pnpm exec tsx tools/cli/knowledge/index.ts graph
pnpm exec tsx tools/cli/knowledge/index.ts inspect <artifact-id>
```

`graph` reports edges, unresolved relations, duplicate ids, artifacts per kind
and per context. Unresolved relations and duplicate ids are validation
findings; fix them before proceeding.

## Step 3 — Discover and link source

```bash
pnpm exec tsx tools/cli/knowledge/index.ts source scan [--propose]
pnpm exec tsx tools/cli/knowledge/index.ts link <artifact-id> --path <repo-relative-path> --symbol <Symbol> [--role <role>]
```

`source scan` reports the semantic ids declared in source (`semanticId(...)`
declarations) and, with `--propose`, writes proposals for artifacts that do not
exist yet. `link` writes a proposal that adds a source mapping plus a `refines`
relation; it is idempotent and never edits canonical artifacts. A human reviews
and promotes proposals into `know/artifacts/`.

## Step 4 — Analyse impact (default deny)

```bash
pnpm exec tsx tools/cli/knowledge/index.ts impact --files <repo-relative-path>
pnpm exec tsx tools/cli/knowledge/index.ts impact --diff origin/main
pnpm exec tsx tools/cli/knowledge/index.ts impact --artifact <artifact-id> --fail-on-impact
```

The report lists `changed` files, `affected` artifacts (direct mapping owners
plus the reverse relation closure), `mustReview` (affected invariants — the
knowledge that must be re-read and re-approved for the change),
`notPropagated` (same-context artifacts outside the closure) and `unmapped`
(changed paths with no artifact mapping). Every relation type propagates in
reverse and the traversal keeps a visited set, so the closure never depends on
edge order and cycles terminate; `mustReview` is every reachable invariant.
`notPropagated` is information, not a claim that those artifacts are unaffected —
treat an unexplained entry as worth a manual read. `unmapped` is a fail-closed signal:
silence is not "no impact". Use `--fail-on-impact` in CI to fail when
`mustReview` or `unmapped` is non-empty.

## Step 5 — Record and check verification evidence

A verification artifact declares a spec: `project` (Nx project name), `runner`
(`vitest`), `config` (vitest config path) and `testNames` (the exact test
titles, or full names). The CLI runs that project's tests, confirms the named
tests exist and passed, and seals the result.

```bash
pnpm exec tsx tools/cli/knowledge/index.ts evidence record <verification-id>
pnpm exec tsx tools/cli/knowledge/index.ts evidence check <verification-id>
```

Evidence records the artifact fingerprint, a sha256 per mapped source file, a
sha256 over the recorded test output and a sha256 over the evidence file; the
commit sha is provenance, not a freshness condition. Fingerprints normalize a
BOM, CRLF line endings, trailing whitespace and repeated blank lines, so a
platform checkout does not stale them; any other text change — including a
formatter reflow or a comment edit in an artifact — does, and requires
re-recording through `evidence record`. That conservatism is deliberate:
false staleness costs one re-record, false freshness costs a wrong proof.
`check` fails closed when
evidence is missing, when the artifact or a mapped source changed after the
evidence was recorded, when the evidence file was tampered with, or when a named
test is missing, ambiguous or failed. The seal proves local integrity against
accidental edits and re-recording; it is not a trusted signature anchor, so an
actor who can rewrite both the artifact and the evidence can recompute it.
Record evidence only after the tests really pass — never write or edit an
evidence file by hand.

## Step 6 — Baseline and reconcile drift

```bash
pnpm exec tsx tools/cli/knowledge/index.ts baseline create <baseline-name>
pnpm exec tsx tools/cli/knowledge/index.ts baseline verify <baseline-name>
pnpm exec tsx tools/cli/knowledge/index.ts reconcile
pnpm exec tsx tools/cli/knowledge/index.ts summary <baseline-name>
```

A baseline is an immutable snapshot of artifact fingerprints, source
fingerprints and evidence state. `baseline verify` reports added, removed,
changed and unresolved artifacts plus stale evidence and exits non-zero on
drift. `reconcile` compares artifacts against the real tree and writes proposals
for mapped files or symbols that no longer exist — it never edits canonical
artifacts and never approves anything. Unmapped semantic ids in source are found
by `source scan --propose`; a test name that disappeared from a verification
artifact is caught by `evidence check`, not by `reconcile`. Review every
proposal and promote only what is correct.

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
   unresolved relations and duplicate ids all clean).
2. `graph` resolves every relation and `inspect` shows the expected artifact.
3. `impact` for the changed files lists the artifacts you expect and no
   unexpected `unmapped` path.
4. Every touched verification artifact has fresh evidence from `evidence
record` and `evidence check` exits 0.
5. `baseline verify` on the current baseline is clean, or the drift is
   explained by an approved change and a new baseline was created.
