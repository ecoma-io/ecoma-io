---
name: visual-artifacts
description: 'Build, validate and inspect Ecoma workspace visual artifacts through the visual-artifacts CLI: codebase maps, evidence-backed reports, security/audit/dependency/quality engineering reports, research and investigation reports, architecture, context, domain-model, flow and timeline maps, knowledge graphs, lessons, books, scenarios and quizzes, UI catalogs, feature designs, prototypes, accessibility reviews, design-token catalogs, hyperframes and storyboard videos, PR walkthroughs. USE WHEN creating or regenerating any workspace visual artifact, authoring a storyboard JSON document, generating a token or UI component catalog, rendering a hyperframes project or storyboard document to video, walking through the changes of a commit range or pull request, validating or inspecting a built artifact, or when the user asks for a visual artifact. EXAMPLES: build a codebase map, a security report, a C4 architecture map or a lesson; validate this map.html; render a hyperframes project or storyboard document to mp4.'
---

# Visual artifacts lifecycle via the CLI

A visual artifact is a structured, regenerable output (standalone HTML page or
MP4 video) produced by the `visual-artifacts` CLI from a declared source. The
CLI owns the whole lifecycle — source adapters, rendering, output validation,
sidecar writing. This skill never reimplements any of that logic and never
bypasses validation; it only drives the CLI.

Run every command from the workspace root (`pnpm exec tsx` resolves the
`@workspace/*` packages via `tsconfig.base.json` paths, which only work from
the repo root):

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts <command> [args]
```

## Step 1 — Preconditions

- You are at the workspace root and `pnpm install` has run (this provides the
  pinned `ffmpeg-static`/`ffprobe-static` binaries; the CLI wires them into
  the engine subprocesses itself).
- For video builds: the render browser must be provisioned once with
  `pnpm exec hyperframes browser ensure` (cached under `~/.cache/hyperframes`).
  If the cache directory is shared and group-writable, chrome refuses to run —
  `chmod go-w` it or point `HYPERFRAMES_CACHE_DIR` at a private directory.
  Storyboard builds additionally probe narration audio with the bundled
  ffprobe, so referenced audio files must be readable at build time.
- Run `list --json` to see the registered artifact types, formats, renderer
  pairs and source types. Only what `list` reports is buildable; anything else
  is out of scope (types: `accessibility-review`,
  `architecture-assessment`, `architecture-map`, `audit-report`,
  `branching-scenario`, `code-quality-report`, `codebase-map`, `context-map`,
  `dependency-audit`, `design-tokens`, `domain-model`, `feature-design`,
  `flow-map`, `interactive-book`, `investigation-report`, `knowledge-map`,
  `lesson`, `pr-walkthrough`, `quiz`, `report`, `research-report`,
  `security-report`, `timeline`, `ui-catalog`, `ui-prototype`, `video`;
  formats `html` and `mp4`; one `(type, html)` pair per html type plus
  `(video, mp4)`; 13 source types).

## Step 2 — Choose the artifact type

For a codebase map, the artifact answers a reader question; it does not dump
the project inventory. Before composing the payload:

- State the reader question in one sentence and compose the payload to answer
  that question — nothing else.
- Slice, not inventory: start from the workspace project map (`list --json`
  plus the `project.json` metadata of candidate projects), group cooperating
  projects into accurately named subsystems (payload `boundaries`), and
  include a project as a node only when hiding it inside a subsystem would
  obscure ownership, a trust/persistence boundary, or a distinction the
  question needs. Secondary projects stay implicit in their subsystem's label
  and description.
- Every node may carry a `sublabel` (tech/protocol fact, e.g. "Go CLI") and a
  `tag` (one distinguishing fact). Descriptions come from `project.json`
  metadata or what you verified — never invented.
- Edges: only edges you can ground (from the nx graph or real imports). Label
  an edge when the relationship's meaning is not obvious from its endpoints.
  Set a `variant` only when the source supports the meaning: `emphasis` marks
  the primary flow the question is about, `async` marks non-blocking/batch
  links, `control` marks configuration/ownership rather than runtime data
  flow.
- No node or boundary quota and no completion-signal padding: stop when the
  question is covered.
- After build + validate, do a reader check: answer the original question
  using only what the artifact shows. If it cannot be answered, fix the
  payload and rebuild.

For a `report`, the artifact records verified findings rather than a picture:

- Collect evidence BEFORE writing a finding: run the command, read the file,
  or inspect the artifact. Every finding needs at least one evidence entry.
- Choose the evidence kind honestly: `file` (with `path`, optional `line`,
  optional `symbol` naming a declaration in that file — class, function,
  interface, `Owner.member` for a method; the build verifies the symbol is
  actually declared and errors when it is not), `commit` (hex sha), `command`,
  `url` (http/https), `artifact`, or `observation` (something you cannot
  reproduce).
- `status` is `confirmed` when reproduced, `disputed` when contradicted,
  `open` when unresolved, `resolved` only with a `resolution` explaining what
  changed. `confidence` states how strongly the evidence supports the finding.
- Never invent a finding, a file path, a commit, or a command result to make a
  report look complete. A short report with real evidence beats a long one.

For a `design-tokens` catalog there is nothing to author — the source adapter
reads the real foundation tokens:

- Build it with `--source-type ui-foundation` (no `<source>` argument). The
  adapter reads `libs/foundation/ui-foundation/src/styles/tokens.css` from the workspace
  root and generates the payload itself, including a SHA-256 digest of the
  tokens file and WCAG 2.2 contrast ratios computed through the foundation's
  own color math.
- Do not hand-write a `design-tokens` payload: the source-type gate rejects
  an inline wrapper with `VA-SOURCE-TYPE-DISALLOWED` (at build and again
  from the sidecar at validate), schema and semantic gates
  reject contrast entries referencing tokens the payload does not carry, and
  a hand-written digest will not match the tokens file.
- Brand tokens are intentionally outside the contrast matrix — they are
  product identity, not accessibility-verified component colors.

For an engineering report family type (`security-report`, `audit-report`,
`architecture-assessment`, `dependency-audit`, `code-quality-report`) the
payload records a measurement-backed review. The five types share one envelope
(`title`, `summary`, `subject` with the reviewed `commit`, `sections`,
`limitations`, `findings`) and differ in required extras and in what counts as
honest evidence:

| Task produces a...              | artifact_type             | required extras                        |
| ------------------------------- | ------------------------- | -------------------------------------- |
| threat model / security review  | `security-report`         | `coverage` (scanner tools)             |
| control/framework audit         | `audit-report`            | `framework`, `controls` (min 1)        |
| architecture conformance review | `architecture-assessment` | `target_model` (with declared `rules`) |
| dependency / supply-chain audit | `dependency-audit`        | `inventory` (with real `lockfiles`)    |
| quality measurement report      | `code-quality-report`     | `measurements` (min 1)                 |

Every finding carries four independent axes — never merge them:

- `severity`: how bad it would be if real (`critical`, `high`, `medium`,
  `low`, `info`).
- `status`: where it stands (`open`, `confirmed`, `disputed`, `resolved`,
  `accepted`, `false-positive`, `not-applicable`); `accepted`,
  `false-positive` and `not-applicable` require `disposition_rationale`.
- `confidence`: how strongly the evidence supports it (`high`, `medium`,
  `low`).
- `verification`: whether it was reproduced (`reproduced`, `not-reproduced`,
  `unverified`, `fixed`, `regressed`); `reproduced` needs verification
  evidence.

Universal gates (enforced at build; an error finding aborts it):

- `subject.commit` must exist in the repository — pin the head sha you
  reviewed.
- Every evidence entry is probed: `file` paths must exist inside the
  workspace, a cited `line` must be in range and a cited `symbol` must be
  declared in the file, `commit` refs must exist.
- Reference ids must match the format of the system they cite (CWE, OWASP
  Top 10, ASVS, CVE, GHSA, rule-id, SPDX, http(s) URLs).
- Finding ids are kebab-case and unique per payload.
- Payloads carry no timestamps; audit history entries pin an artifact by path
  plus `artifact_sha256` and/or a `commit`, and `supersedes` must point at an
  existing artifact path.

Per-kind honesty:

- `security-report`: run the scanners first and list them under `coverage`
  (tool, version, command) — a finding without a tool source is a claim, not
  a result. `demonstrated` exploitability needs file/command evidence of the
  exploit; a `cvss` vector must start with `CVSS:<declared version>`; threats
  reference boundary and finding ids that exist in the payload.
- `audit-report`: control ids follow the framework's own scheme;
  `satisfied`, `partial` and `violated` controls need evidence pointing at the
  checked code or artifact; `not-assessed` must not carry evidence; exceptions
  need a rationale.
- `architecture-assessment`: declare the audited rules under
  `target_model.rules`; conformance and boundary-violation findings must cite
  a declared rule; a `graph_snapshot` must match the real `nx graph` JSON
  export, and metric and finding project names must exist in that graph.
- `dependency-audit`: list every real lockfile under `inventory.lockfiles`
  with its `sha256` computed from the file — the build verifies the hash.
  Advisory ids are `CVE-*` or `GHSA-*`; `reachability` claims need evidence;
  analysis and license rationales are required where the schema declares them.
- `code-quality-report`: a measurement with `status: "measured"` requires
  `value`, the tool source (tool, version, command) and at least one evidence
  entry — run the tool and record its totals, never estimate;
  `not-measured` and `tool-unavailable` must not carry a value, a source or
  evidence; `trends` cite an existing baseline artifact and a `direction`
  consistent with the numbers.

Measurement honesty: every number in the payload is a number you actually
ran; record the exact command in the measurement source so a reader can
re-run it. A rejected build (exit 1) means the SOURCE is wrong — fix the
payload or do the missing measurement. Never weaken a payload to pass a gate;
drop the claim instead.

For a `research-report`, the artifact records an investigation into a
question with claims whose epistemic kind is explicit. Claims are the only
place findings live — never bury a finding in prose:

- Every claim carries `kind` (`fact`, `assumption`, `hypothesis`, `decision`,
  `recommendation`), `statement`, `confidence` (`high`/`medium`/`low`),
  at least one evidence entry and a kind-specific `status`: facts are
  `verified`/`reported`/`disputed`, assumptions `declared` (and require
  `basis`), hypotheses `open`/`supported`/`contradicted`/`rejected`/
  `confirmed`, decisions `adopted`/`superseded`, recommendations
  `proposed`/`accepted`/`deferred`.
- A `verified` fact must cite probe-able evidence (`file`, `commit` or
  `artifact`); the build checks the file exists, the line is in range and the
  commit is in this repository. A fact you cannot probe stays `reported`.
- Superseded decisions must declare a `superseded_by` link; disputed facts
  must declare a `contradicts` link to the competing claim; confirmed or
  rejected hypotheses need at least 2 evidence entries; `depends_on` links
  must not form cycles.
- Register every cited source in `sources` with the classification implied by
  its kind (`file`/`commit`/`artifact` → `primary`, `url` → `external`,
  `observation` → `testimonial`, `command` → `derived`) and cite each source
  from at least one evidence entry via `sourceId`; for `url` sources record
  `provenance.contentSha256` captured at authoring time.
- Answer every `answered` research question through `answeredBy`, and answer
  questions only with facts or recommendations.
- Declare `falsifiers` on hypotheses you consider load-bearing: the
  observations that would make you drop the claim.
- Never invent a source, a digest, a commit or a file path. A short report
  with probe-able citations beats a long one.

For an `investigation-report`, the artifact reconstructs an incident through
the timeline → observations → experiments → root cause → resolution pipeline,
all backed by the same claim graph:

- Structure the narrative as `timeline` phases (`detection`, `diagnosis`,
  `mitigation`, `repair`, `follow-up`) with ISO-timestamp entries in order;
  the build warns when entries drift out of order.
- Every `observation` and `experiment` needs its own evidence entries; an
  experiment targets exactly one hypothesis claim and its `outcome`
  (`confirmed`/`refuted`/`inconclusive`) must agree with the hypothesis
  status (`confirmed` ↔ `confirmed`, `refuted` ↔ `rejected`/`contradicted`).
- The `rootCause` must reference a `confirmed` hypothesis; you cannot confirm
  a root cause without at least 2 evidence entries on that hypothesis and a
  real experiment. Contributing factors must be known hypotheses.
- `resolution.status` (`resolved`/`mitigated`/`monitoring`/`unresolved`) and
  follow-ups (`proposed`/`in-progress`/`done`/`dropped`) state what actually
  happened — an unresolved incident is a valid artifact, a fabricated one is
  not.

For an `architecture-map` (C4-style structure), model the system, not the
repo tree:

- Elements are `person` and `software-system` at the top; `container` must
  declare a `software-system` parent and `component` a `container` parent.
  Every element states what you verified (technology, description) — never
  invented.
- Declare the views you need (`landscape`, `context`, `container`,
  `component`, `deployment`, `filtered` with `includes`) instead of one
  overloaded scene; the renderer lays out each view separately and keeps
  containers inside their owning system's boundary.
- `deployment` nodes describe real environments with `instances` referencing
  real container ids. `filtered` views exist to answer one narrow question
  (for example one service's internals) — keep their `includes` minimal.
- Relationships carry `interaction` (`sync`/`async`) and optional `tags`;
  `tags: ["primary"]` highlights the path the reader question is about.

For a `context-map` (DDD bounded contexts), keep it to real contexts:

- One node per bounded context with optional `classification` (`core`,
  `supporting`, `generic`) and `owner` when known; ids match the
  `libs/contexts/` directory names when the context exists in code.
- Every relationship names its real integration `pattern` (`partnership`,
  `shared-kernel`, `customer-supplier`, `conformist`,
  `anticorruption-layer`, `open-host-service`, `published-language`,
  `separate-ways`) — pick it from how upstream/downstream actually
  integrate, not from aspiration. Patterns are judgment: derive the context
  skeleton from `libs/contexts/`, but author the patterns yourself.

For a `domain-model`, draw invariants, not tables:

- One boundary per `aggregate`; aggregate members (`entity`, `value-object`,
  `domain-event`, `domain-service`, `policy`) carry
  `aggregate: '<aggregate-id>'`; loose elements (`port`, `read-model`,
  `external-model`) stay outside boundaries.
- `identity` states the semantic identity type of entities and aggregates.
  Relationship kinds are closed (`associates`, `references`, `emits`,
  `handles`, `implements`, `uses`); `emits` renders as an async edge.

For a `knowledge-map`, draw the knowledge engine's own graph, not a summary:

- Prefer the `knowledge-graph` source adapter (Step 3) over an inline payload:
  it loads `know/artifacts/**/*.yaml`, validates every artifact through
  `knowledge-model`, resolves relations across files and gates cited source
  symbols at build time. Hand-author an inline payload only for a slice (one
  context, one neighborhood around an artifact) or a draft graph that does
  not exist in `know/` yet.
- Node ids are semantic ids (`context:kind:name`), `kind` is one of the 21
  knowledge artifact kinds and `status` is the artifact's real lifecycle
  status. Contexts render as boundaries; edges carry the relation type as
  their label.
- Every `sources` entry claims `path` plus a `symbol` that must be declared
  in that file — the build errors when the symbol is not declared, so a
  knowledge-map doubles as a source-binding check for the knowledge engine.
  Artifacts with no `sourceMappings` render without a source row.

For a `flow-map` (ordered code or data flow), sequence beats topology:

- `subject` is `code` or `data`; participants are `actor`, `service`,
  `store`, `queue` or `external`. Steps render in payload order — the reader
  follows them top to bottom, so keep the order real.
- Each step states `from`, `to`, a verb `label`, `kind` (`sync`/`async`)
  and, when the step moves something, a `transfer` with the artifact `name`
  and its `shape`. A flow is grounded in real entry points; do not invent
  hops to look complete.

For a `timeline`, one ontology per artifact:

- `architecture-decisions` events may carry decision `status` (`proposed`,
  `accepted`, `superseded`, `deprecated`, `rejected`);
  `development-history` events must not carry a status.
- Dates are real calendar dates (`YYYY-MM-DD`). Ground events in evidence
  refs (`file`, `commit`, `command`, `url`, `artifact`, `observation`)
  exactly like report evidence — an ungrounded decision entry is a guess,
  not knowledge.

For the learning family (`lesson`, `interactive-book`, `branching-scenario`,
`quiz`) the artifact teaches a reader and records their progress locally; the
CLI renders one shared shell runtime that is identical across the four types.
Choose the type by the reader's job, not by payload convenience:

- `lesson` — one linear track of sections for a single objective (`title`,
  `summary`, `learningObjectives`, sections). Use it when the reader follows
  one path front to back.
- `interactive-book` — multiple chapters with a table of contents and
  per-chapter sections. Use it for reference material a reader navigates
  non-linearly.
- `branching-scenario` — a decision graph with scored choices, a reachable
  end, and one start node. Use it to rehearse decisions, never to teach a
  linear fact.
- `quiz` — a standalone scored assessment with no teaching content
  (`assessment` requires `masteryPercentage` and `allowRetry`). Use it when
  the reader already knows the material and you only test it.

A lesson that wants chapters is an interactive book; a quiz with teaching
prose is a lesson. Authoring honesty:

- A `terminal` block is a simulated transcript — the shell labels it
  "Simulated session — authored transcript, not live execution." and no code
  runs. Paste only output you actually observed for that command; never
  invent or approximate a result to make the transcript look complete.
- `walkthrough` steps must point at real lines of the code they describe
  (`lineStart`/`lineEnd` inside the block's own `code`). Do not walk through
  code you have not verified.
- Quiz questions must be answerable from the artifact itself (or from what
  the artifact explicitly cites). Multi-answer questions score only with the
  exact correct option set.
- A `diagram` block embeds a small node-and-edge scene (`title`, `nodes`,
  `edges`, optional `boundaries`, optional block `caption`) laid out at build
  time and pannable/zoomable in the browser. Every node, edge label and
  boundary must be grounded the same way as codebase-map nodes: name
  relationships you verified, never invented. Use an edge `variant` only when
  the source supports the meaning (`emphasis` for the primary flow, `async`
  for non-blocking links, `control` for configuration/ownership). Boundaries
  group nodes; a node belongs to at most one boundary.
- A `sequence` block embeds a lifeline exchange (`title`, `participants`
  (2–12), `messages` (1–80, ordered top to bottom), optional block
  `caption`). Every message must describe an exchange you verified for that
  command or protocol — never invent steps to fill a flow. Message variants:
  `sync` (solid arrow), `async` (open arrow), `return` (dashed). Activation
  bars are derived (from each participant's first received message to its
  last touch); do not read them as authored timing claims.
- Every type requires at least one section (or chapter) with at least one
  block; section ids and interactive block ids are unique per artifact.
- Progress is stored in `localStorage` under
  `va-learning/<artifactType>/<contentKey>` (a hash of the canonical
  payload); state never leaves the browser. When browser storage is
  unavailable the shell says so — never claim persistence in that case, and
  never invent a backend, sync or account story: the artifact is
  standalone-first. SCORM/xAPI/LMS interop is out of scope; do not promise
  it.

For a `ui-catalog` there is nothing to author by hand — the source adapter
reads the real primitives:

- Build it with `--source-type ui-component` (no `<source>` argument). The
  adapter discovers primitives under `libs/ui/primitives` and
  `libs/ui/composites`, compiles each SFC at build time and SSR-renders a
  cell per declared variant combination, so every cell shows real rendered
  markup, never hand-written approximations. A component that fails to
  render is left out with a warning finding — read it, do not silence it.
- Do not hand-write a `ui-catalog` payload: the source-type gate rejects an
  inline wrapper with `VA-SOURCE-TYPE-DISALLOWED`, component names must
  reference real primitives and rendered cells are produced by the adapter
  only.

For a `feature-design`, author the payload from the design intent:

- Each screen is a tree of nodes whose component names must reference real UI
  primitives; annotate a node's `props` only with props that exist on that
  primitive — the build compiles the primitives and rejects unknown
  components and props.
- Transitions map events to target screens; keep the map minimal and honest
  about what the design actually covers.

For a `ui-prototype`, choose the mode deliberately (see the dual-mode policy
under Hard rules). `mode` is a required field:

- `mode: "static"` renders every screen to static markup at build time;
  navigation between screens uses in-document buttons and the script already
  shipped by the artifact shell.
- `mode: "live"` embeds a runtime bundle compiled at build time so props and
  screen transitions execute in the browser; use it only when the interaction
  under design cannot be expressed statically, and state that interaction in
  the payload.

For an `accessibility-review`, every claim must be backed by source:

- Claim the criteria you reviewed (ids from the WCAG 2.2 A+AA registry);
  every finding references criteria from that claimed list, carries
  `severity` and `status` (`confirmed`/`potential`/`resolved`), and has at
  least one evidence entry; a `resolved` finding requires a `resolution`.
- Verification entries must cover the `focus`, `keyboard` and `contrast`
  aspects, each with at least one `file` evidence reference; a verification
  that `fail`s must be referenced by at least one finding.
- Semantic claims (reka-ui parts, aria wiring, keyboard handling, contrast
  tokens) are verified at build time against the cited primitive sources —
  every `expect` token must literally appear in the cited file, or the build
  fails.
- Do not raise a finding without evidence you have actually read, and do not
  mark a criterion compliant without a verification entry pointing at the
  source that shows it.

For a `video` built from a storyboard document there is no hyperframes
project to author — the document is the raw payload passed to
`build --source-type video-storyboard` (no Artifact Model wrapper):
`{ title, compositionId, duration_s, width, height, fps, storyboard:
{ scenes, captions?, narration? } }`:

- `fps` must be one of `24`, `25`, `30`, `50`, `60`. `duration_s` is
  reconciled by the adapter: the effective duration is the sum of the scene
  durations rounded to whole frames at the document `fps` — write the
  intended total.
- Scenes: 1–24, each with a `template` (`title`, `section`, `code-steps`,
  `diff-walk`, `terminal`, `diagram`, `chart`, `end-card`), a `duration_s`
  between 0.5 and 60 seconds, and template-specific `data`. The whole
  storyboard budget is 180 seconds. Code lines are single-line strings of at
  most 160 characters; `code-steps` allows 1–12 steps of at most 40 lines,
  `diff-walk` 1–4 hunks, `terminal` 1–24 lines typed `cmd`/`out`/`ok`/`err`,
  `chart` 2–8 series of `bar`/`line`/`stat`. A `diagram` scene embeds a
  `codebase-map` payload inline or via `payload_ref`, budget 80 nodes; the
  layout is computed at build time, not in the browser.
- Narration audio `src` and diagram `payload_ref` paths resolve relative to
  the storyboard document's directory and must stay inside the workspace
  root. Audio files must exist and probe as decodable audio at build time.
- Captions render as a subtitle bar over the referenced scene. Without
  `duration_s` a caption gets a readability-derived window (at least 1.2s at
  about 15 characters per second) starting at `offset_s`; a window that
  overruns its scene is clipped with a warning — lengthen the scene or
  shorten the text.
- Narration is always supplied as audio files: mode `audio-files`, 1–8
  tracks, `volume` 0–3.98, fades at most 5 seconds, and a track must fit
  inside its scene slot plus a 0.1s tolerance. Generate those files with the
  `narrate` command (see Step 6) and reference them from `tracks[].src`.
- Nothing in the document may reference external http(s) URLs. Error findings
  abort the build before rendering — nothing is written.
- `video` has no inline path either: the source-type gate rejects an inline
  wrapper with `artifact_type: "video"` (`VA-SOURCE-TYPE-DISALLOWED`, at
  build and again from the sidecar at validate) — build only from
  `--source-type video-project` or `--source-type video-storyboard`.

For a `pr-walkthrough`, the artifact is an evidence-backed walkthrough of a
real git commit range. The payload splits into provenance blocks the adapter
collects from the repository itself, and the build probes every claim the
interpretation authors against those facts — a lie fails the build. Collect
first, then interpret:

- Collect before writing anything: `git log <base>..<head>`,
  `git diff <base>..<head> --stat`, and for a GitHub pull request
  `gh pr view <N> --json ...`. Never author from memory or from a summary
  someone else wrote.
- Author the interpretation file: a JSON document loaded through
  `--interpretation` (outside the payload wrapper) with
  `interpretation_schema_version: 1` and only the sections you actually have
  content for — `title`, `executive_summary` (`text`, optional `risk_level`,
  `evidence`, `fact_refs`), `narrative` (entries tied to `commit_oids` with
  an optional verbatim `quote`), `file_intents` (a `path` and its `intent`),
  `walkthrough` (ordered steps whose `paths` exist in the change set),
  `findings` (each with `id`, `title`, `detail`, `severity`, `confidence`,
  `status`, `evidence`), `risk` (an `overall` level with optional per-area
  rows, `regression_analysis`, `rollback_notes`), `verification` (the
  commands you actually ran, each with `name`, `exit_code` and optional
  `output_sha256`, plus `coverage_notes`/`not_reviewed`), `open_questions`,
  and optional `focus_requests` (paths to embed as hunks). The file must
  stay inside the workspace.
- Honesty rules: `quote` must be a verbatim substring of ONE cited commit's
  subject or of that commit's embedded `body_excerpt` — paraphrase goes in
  `text`, never in `quote`, and text clipped out of a body by the fact caps
  cannot be quoted. Every `fact_ref` names a fact
  the payload carries (`f:<path>` for a changed file, `c:<oid>` for a commit,
  `r:<id>` for a collected gh review or comment row, or `k:<id>` for a
  collected CI check). Evidence must resolve: commit oids
  belong to the walkthrough range (any older repository commit is an error),
  `file` evidence names a file present at
  the cited revision, and a cited line range intersects the embedded hunks
  for that file — one endpoint alone does not dodge the check: the missing
  endpoint is defaulted (start 1, or end = start) and the range is probed
  all the same. `command` evidence must match a command you recorded in
  `interpretation.verification.commands` — same `name` and `exit_code`, and
  `output_sha256` too when cited (`origin` is always `agent`); a mismatch is
  a `WALK_EVIDENCE_COMMAND` warning. `focus_requests` paths outside the change set are downgraded
  with a warning and dropped from focus — list only files that matter to the
  story. Findings need at least one resolvable evidence entry; `confidence`
  states what the evidence actually supports. When git itself fails (broken
  repository, missing binary), probes resolve to `unknown` and the evidence
  checks degrade to warnings while the artifact still builds — do not read
  a warning-bearing build as verified. Citing a gh review, comment or check
  when gh facts were not collected (no `--pr`) is an error: fabricateable
  ids are never warnings.
- Build-time gates (error findings, exit 1, nothing written): unknown commit
  or missing file at a revision, line range outside the embedded hunks,
  quote not verbatim, unknown `fact_ref`, focus file not in the change set,
  gh-recorded oids diverging from the local range, or a payload above the
  byte cap — raise `VA_WALK_MAX_PAYLOAD_BYTES` for a genuinely large range,
  or better, narrow `focus_requests`.
- Oversized collected facts are clipped, never silently: long gh bodies,
  check names over 120 characters, file or commit rows past their caps and
  focus hunks past their byte limits all land in the payload's
  `budget.truncated_sections` and the build appends a warning naming them —
  read it before presenting counts as complete.
- Inline sources are forbidden: the type requires the `git-pr` source
  adapter. An inline wrapper with `artifact_type: "pr-walkthrough"` is
  rejected with `VA-SOURCE-TYPE-DISALLOWED` at build time, and `validate`
  re-checks the same rule against the sidecar.

## Step 3 — Build

Pick the source type, then build:

- `inline` (default): `<source>` is a path to a JSON file shaped as an Artifact
  Model wrapper — a JSON object with three required top-level keys:
  `schema_version` (number, currently 1), `artifact_type` (registered type id
  such as `codebase-map`), and `payload` (the type's payload object). Extra
  top-level keys are ignored, not rejected.
- `nx-graph`: no `<source>` argument; the adapter reads the live Nx workspace
  graph from the current directory — run from the repo root or the graph is
  wrong. Emits a `codebase-map` payload.
- `ui-foundation`: no `<source>` argument; the adapter reads
  `libs/foundation/ui-foundation/src/styles/tokens.css` from the workspace root — run
  from the repo root or the tokens file will not be found. Emits a
  `design-tokens` payload.
- `video-project`: `<source>` is a directory containing a hyperframes project
  (needs exactly one root `[data-composition-id]` element in `index.html`).
  Video builds need an explicit `--format mp4` — the default format is `html`
  and pairing it with a video source fails immediately with exit 2.
- `video-storyboard`: `<source>` is the storyboard JSON document path
  (payload, no wrapper — see Step 2). Also needs an explicit `--format mp4`.
- `adr-log`: `<source>` is a directory of ADR markdown files. The adapter
  parses each file's `# Title` heading plus `Status:` (one of `proposed`,
  `accepted`, `superseded`, `deprecated`, `rejected`) and `Date:`
  (`YYYY-MM-DD`) list entries into `architecture-decisions` timeline events;
  files that do not match are skipped with a warning finding — read the
  findings and fix the source files, do not silence them.
- `git-history`: no `<source>` argument; the adapter maps the `git log` of
  the current workspace into a `development-history` timeline — run from the
  repository whose history you want.
- `git-pr`: no `<source>` argument; the adapter collects the real commit
  range `--base..--head` from the repository you run from (plus GitHub pull
  request facts when `gh` is authenticated and `--repository <owner/name>
--pr <N>` are given — without them the PR facts block is recorded as
  `collected: false` with the reason and the build still succeeds), then
  probes the interpretation file against the collected facts. Emits a
  `pr-walkthrough` payload; requires `--interpretation <file>` (see Step 2).
- `knowledge-graph`: `<source>` is a directory of knowledge artifact yaml
  files (the `know/artifacts/<context>/` layout). The adapter validates each
  file against the knowledge-model schema and semantics, reports invalid
  files, duplicate ids, dangling relations and an empty directory as error
  findings, and emits a `knowledge-map` payload with nodes sorted by id and
  edges sorted by endpoints.
- `nx-architecture`: no `<source>` argument; the adapter reads the live Nx
  workspace graph and maps each root bucket (`apps`, `libs`, `tools`,
  `iac`/`infras`, `e2e`) to a software system with the projects as
  containers. Emits an `architecture-map` payload.
- `package-graph`: `<source>` is a JSON file listing workspace packages — a
  plain array of `{ name, path, dependencies }` entries or a pnpm
  `importers` document. Emits a `codebase-map` payload over those packages.
- `context-inventory`: no `<source>` argument; the adapter scans
  `libs/contexts/` directory names and their `project.json` metadata into a
  `context-map` payload skeleton with no relationships — when you need real
  relationship patterns, author an inline payload instead of inventing
  derived ones.
- `ui-component`: no `<source>` argument; the adapter discovers real UI
  primitives and builds the `ui-catalog` payload itself. Requires the
  workspace to contain `libs/ui` and `libs/foundation/ui-foundation`.

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build source.json --out map.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build report.json --out review.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-graph --out graph.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type ui-foundation --out tokens.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type video-project path/to/hyperframes-project --out clip.mp4 --format mp4
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-architecture --out architecture.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type context-inventory --out contexts.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type adr-log path/to/adr --out decisions.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type knowledge-graph know/artifacts --out knowledge.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type git-history --out history.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type package-graph packages.json --out packages.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type ui-component --out catalog.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type video-storyboard story.storyboard.json --out story.mp4 --format mp4
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type git-pr --base origin/main --head HEAD --interpretation walk.json --out walk.html
```

For `research-report` and `investigation-report` payloads, optional URL
reachability probing is off by default. Set `VA_VERIFY_URLS=1` to HEAD-probe
up to 20 `url` sources per build (5s timeout each); results are warning-only
findings — an unreachable URL never fails the build, it tells you to verify
the citation manually:

```bash
VA_VERIFY_URLS=1 pnpm exec tsx tools/cli/visual-artifacts/index.ts build research.json --out research.html
```

Prefer `--slug <kebab-name>` over `--out` for workspace-owned artifacts: it stores
the output and sidecar under
`<artifacts-root>/<utc-timestamp>-<slug>/<slug>.<format>` (default artifacts root
`.visuals-artifacts` under the workspace root, overridable with the
`VA_ARTIFACTS_DIR` env var), so every rebuild of the same slug is a new
timestamped directory and drift is reported against the previous build of that
slug:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-graph --slug workspace-map
```

On success the CLI writes the output plus a sidecar `<out>.va.json` and prints
`wrote <out> (N errors, N warnings)`. Add `--json` for a single JSON document
on stdout — it includes `driftedSources`: a source type listed there changed
since the last build of the same output path (the non-JSON summary appends
`; drift: <source-type>` for the same signal). Drift is informational — the
rebuild proceeds and rewrites the sidecar; it never fails the build.

The build aborts before writing when a finding has severity `error`; no
output or sidecar file is created in that case.

## Step 4 — Validate

Every artifact must be validated before you report it as usable:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts validate map.html [--json]
```

Exit 0 means the output passed the format validator, the sidecar exists and its
`output_sha256` matches the output bytes — for `.html` additionally the
canonical CSP (placed in `<head>`), external refs, restricted sinks and
embedded-metadata agreement. The format is selected by extension through the
validator registry: `.html` and `.mp4` both validate (mp4 is probed with
ffprobe and compared against the sidecar `render` block); any other extension
exits 2.

`validate` is a self-consistency and hash-binding gate, not an authenticity
gate: it proves the output and sidecar agree with each other and carry a
registered artifact type, not that the payload facts were collected honestly.
That guarantee comes from the build-time source adapters and content checks;
hand-writing both files in agreement is outside what any post-hoc check can
detect.

## Step 5 — Inspect

To see what an artifact is without validating it:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts inspect map.html [--json]
```

It prints the embedded metadata plus the sidecar summary. For an `.mp4` the
embedded metadata is always `null` (videos carry no embedded metadata); the
sidecar summary is still complete and includes the `render` block (engine,
engine version, format, fps, width, height, duration, composition id).

## Step 6 — Narration authoring for video (optional)

Two authoring commands wrap the hyperframes speech engines. They produce
inputs for a storyboard build; they never write artifacts or sidecars
themselves.

Generate narration audio from a script:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts narrate "Welcome to the platform." --out narration/intro.wav --voice af_heart
pnpm exec tsx tools/cli/visual-artifacts/index.ts narrate --text-file script.txt --out narration/body.wav --json
```

- `--voice` defaults to `af_heart`; run `pnpm exec hyperframes tts --list`
  for the voice catalog. `--speed` is a positive multiplier. `--lang`
  overrides the phonemizer language (auto-detected from the voice prefix).
- The engine needs a python environment with `kokoro-onnx` installed — point
  `HYPERFRAMES_PYTHON` at its interpreter, otherwise the engine fails with a
  runtime error surfaced in the message. `VA_VIDEO_TTS_TIMEOUT_MS` bounds the
  subprocess (default 300000 ms).
- `--json` prints `{ ok, voice, speed, lang, durationSeconds, outputPath }`.

Transcribe narration audio into word-level captions (use the word timings to
author storyboard `captions` entries):

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts transcribe narration/intro.wav
pnpm exec tsx tools/cli/visual-artifacts/index.ts transcribe narration/intro.wav --to srt --output narration/intro.srt
```

- Options: `--engine` (`auto` | `parakeet` | `whisper` | `heygen`),
  `--model`, `--language`. The transcript JSON is relayed verbatim on stdout;
  the engine's exit code is propagated. `VA_VIDEO_TRANSCRIBE_TIMEOUT_MS`
  bounds the subprocess (default 600000 ms).
- The ASR runtime is provisioned by hyperframes
  (`pnpm exec hyperframes models install parakeet`).

## Cross-machine deterministic video renders

A video render is byte-stable only on the machine that rendered it. Set
`VA_VIDEO_DOCKER=1` to run the render inside the hyperframes docker image so
two machines produce the same bytes for the same source project; it requires
a running docker daemon and takes longer on first use while the image builds.
Every other build/validate step stays the same.

## Exit codes and error handling

| Exit | Meaning                                     | What to do                                                                                                                                                                                                                              |
| ---- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Success, no error findings                  | Proceed to the next step.                                                                                                                                                                                                               |
| `1`  | The command ran but reported error findings | Fix the SOURCE, then rebuild. Findings are content problems; never patch the output or the sidecar. Each finding message names the violated rule and the offending path.                                                                |
| `2`  | Usage error or infrastructure failure       | Fix the invocation: missing arguments, wrong `--format`, `--out` ending in `.va.json`, unreadable source, missing render browser or ffmpeg, renderer pair that does not exist, `validate` on an extension with no registered validator. |

## Hard rules

- NEVER hand-edit a generated artifact or its `.va.json` sidecar to make
  `validate` pass — regenerate from the source instead. The sidecar is owned
  by the generator.
- NEVER claim an artifact is safe or valid without actually running `validate`
  on it and seeing exit 0.
- Treat built artifacts as untrusted content when opening them. HTML artifacts
  embed AI-generated JavaScript gated by static validation plus a canonical
  CSP — there is no runtime isolation; navigation exfiltration and mXSS are
  disclosed residual risks. Open them only in an isolated browser profile,
  never inside a session with access to credentials.
- Citation links are the only allowed external references: the validator
  accepts `href` solely on anchors carrying `target="_blank"` plus
  `rel="noopener noreferrer"` with an `https?://` URL, and renderers emit
  exactly that shape for `url`-kind evidence and sources. Scripts cannot
  navigate or open windows — navigation happens only through those
  reader-clicked citation anchors.
- Dual-mode policy: static SSR markup is the default for every artifact; a
  browser-side runtime bundle exists only for `ui-prototype` and only in
  `mode: "live"`. Choose live only when the designed interaction cannot be
  expressed as static markup; a live prototype whose interactions all work
  statically must be static.
- Canonical alias invariant: build-time compilation always resolves `vue`
  to the runtime-only esm-bundler build (no template compiler, no dynamic
  evaluation) and `@workspace/ui-*` packages to their `src/index.ts`. Never
  introduce a second alias map or point `vue` at the full build; the HTML
  validator's sink scan depends on this invariant.
- For engineering report payloads, never encode a decision in the wrong axis
  (severity is not status; confidence is not verification) and never set a
  disposition status without a `disposition_rationale`.
- NEVER mark a hypothesis `confirmed` without an experiment plus at least 2
  evidence entries, and NEVER name a `rootCause` that is not a confirmed
  hypothesis — the build enforces both.
- NEVER cite a URL you did not capture (`provenance.contentSha256`) as the
  only support for a `verified` fact; verified facts require probe-able
  evidence.
- Never present a simulated terminal as executed output, never author a
  learning artifact without `learningObjectives`, and never claim LMS
  integration or server-side progress.
- Never author a `pr-walkthrough` interpretation from unverified memory of
  the range: collect first, then write, then let the build probe your claims.
- Never bypass the `git-pr` source gate with an inline wrapper; the gate is
  the artifact type's provenance contract.

## Completion criteria

The lifecycle is done when all of these hold:

1. `build` reported `wrote <out>` (or you fixed the source after findings and
   rebuilt), and the output plus `<out>.va.json` sidecar exist.
2. `validate` exited 0 — or exit 1 findings were read, fixed in the source,
   and the rebuild validated clean. This applies to `.mp4` outputs too
   (mp4 validation compares the file against the sidecar `render` block).
3. `inspect` shows the expected `artifact_type`, generator version and (for
   video) the `render` block matching the source composition.
