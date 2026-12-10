# W4 — Architecture & Codebase Visualization: research + design proposal (Stage A)

Status: proposal only. No implementation, no file modifications. This document is the single
scratch deliverable of workstream W4 (2026-12-10).

## 0. Scope, method, inputs

Mission: design the architecture/codebase diagram artifact family for the Ecoma visual-artifacts
platform, covering 13 diagram kinds (DDD Context Map, System Context, C4 Context/Container/
Component, Domain Model Map, aggregate/relationship maps, Codebase Map, Dependency Map, Code
Flow, Data Flow, Integration Map, Deployment Map, Development Historical Path, Architecture
Decision Timeline), under the platform-owner hard rule: **do not force all diagrams into one
generic graph schema**; preserve each diagram's semantic model while sharing layout, rendering
and interaction primitives.

Method note: the WebSearch/WebFetch backends were rate-limited/unavailable for most of this
session, so research was done by fetching primary sources directly (READMEs and documentation
pages via `curl`, GitHub REST search) and reading them; every citation below is a URL fetched
on 2026-12-10 unless marked otherwise.

Repo inputs read (this worktree):

- `tools/cli/visual-artifacts/src/domain/types.ts` — core contracts (SourceRef, SourceAdapter,
  Renderer, OutputValidator, ArtifactTypeEntry).
- `tools/cli/visual-artifacts/src/domain/types/codebase-map.ts` — payload schema v2, boundary
  semantic validation, registry entry.
- `tools/cli/visual-artifacts/src/renderers/codebase-map-html.ts` — THE precedent: elkjs layout
  at build time, embedded positioned payload, vanilla-JS/SVG runtime (pan/zoom/search/legend
  filter/selection drawer), canonical CSP.
- `tools/cli/visual-artifacts/src/sources/nx-graph.ts` — live Nx graph → payload adapter, incl.
  `project.json` metadata description enrichment.
- `tools/cli/visual-artifacts/src/validators/html.ts` — hard HTML gates.
- `tools/cli/visual-artifacts/src/domain/{registry,build,schemas,html,canonical,artifact-model,
versions,codes}.ts`, `src/commands/build.ts`, `src/index.ts`, `index.ts`.
- `tools/cli/visual-artifacts/src/architecture.test.ts` — the layering test (domain must not
  import adapters/commands; adapters must not import commands).
- `tools/cli/visual-artifacts/docs/architecture.md`, `docs/design/contracts.md`,
  `docs/design/domain-model.md`, `docs/inspiration-research.md` (Archify/Floorplan/Project-map/
  CodeBoarding/Understand-Anything deep review with verified verdicts), `docs/decisions/0006`.
- `.agents/skills/visual-artifacts/SKILL.md` — authoring workflow.
- Workspace state: `apps/webs/*` (5 sites), `libs/{engineering,ui,foundation}`, `tools/*`,
  `infras/containers/postgresql`; no `libs/contexts/` yet (documented convention exists via the
  domain-foundation skill); `elkjs 0.12.2` in root `package.json` (line 66) and lockfile.
- Note: the mission referenced `src/renderers/html-document.ts`; no such file exists — HTML
  composition today lives inline in `codebase-map-html.ts` (`serializeDocument`), which is
  exactly the duplication the shared-primitives module must remove.

## 1. Market comparison

Summary table (semantic model / authoring UX / layout / interaction / limitations), then notes.

| Tool                                                                                              | Semantic model                                                                                                                                                                                                                                                                                                                 | Authoring UX                                                                                                             | Layout                                                                                                                                                                            | Interaction                                                                                        | Key limitations for us                                                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Structurizr (DSL)                                                                                 | **Model/view split**: one model (person, softwareSystem, container, component, deploymentNode, infrastructureNode, relationship with technology/tags/properties) + many views (systemLandscape, systemContext, container, component, filtered, dynamic, deployment, custom, image) with include/exclude, autoLayout, animation | DSL text; workspace extends; `!adrs`/`!decisions` import ADRs into the model                                             | autoLayout per view (no manual pinning in DSL)                                                                                                                                    | Structurizr web UI (separate service)                                                              | Web UI is a service; DSL parser is a separate language to validate; interaction lives outside the artifact                                                                                                        |
| C4-PlantUML                                                                                       | C4 abstractions as PlantUML macros/stereotypes; dynamic + deployment + sequence diagrams                                                                                                                                                                                                                                       | PlantUML text macros                                                                                                     | PlantUML layout engine (+ `Lay_*`/`L_WITH` arrangement macros)                                                                                                                    | Static SVG/PNG                                                                                     | Static output, no interactivity; PlantUML server or local jar; layout fights author                                                                                                                               |
| LikeC4                                                                                            | C4-inspired but **customizable specification**: user-defined element/relationship kinds, arbitrary nesting; separate **deployment model** (deploymentNode kinds, `instanceOf`, relationship inheritance); views with rule predicates (include/exclude), dynamic views, diff/validation, model API                              | DSL (.c4); VSCode LSP; `likec4 start/build`; MCP server; React/web-component/Vite embedding; exports Mermaid/D2/PlantUML | **Graphviz** auto-layout per view (direction, rank/node distance, spline/ortho routing, rank constraints); manual edits limited (VSCode); "Graph" physics mode flattens hierarchy | Interactive views, drill-down between views, details popups                                        | Runtime viewer is a web app (React), not standalone-artifact friendly; manual layout limited; Graphviz routing quirks (routes through unrelated groups, label overlap)                                            |
| D2                                                                                                | Generic diagram scripting: objects, containers, connections, shapes, icons, SQL tables, sequence/flowchart shapes — **no architecture semantics**                                                                                                                                                                              | Text DSL, watch mode, JS/Go libs                                                                                         | Pluggable: dagre (default), ELK, TALA (their own, architecture-tuned); layout-specific features gated (near-to-object, locked positions, per-container direction = TALA only)     | Static SVG (+ animated/sketch/terminal themes)                                                     | Semantics-neutral: C4 discipline is the author's job; no model/view split; interactivity absent                                                                                                                   |
| Mermaid (flowchart + architecture-beta)                                                           | Flowchart (nodes/edges/subgraphs) and `architecture-beta` (groups/services/edges/junctions with icon sets)                                                                                                                                                                                                                     | Text DSL in markdown                                                                                                     | Flowchart: dagre-like; **architecture-beta: manual port-based layout (T/B/L/R edges) + `align row/column` directives** — no auto-layout                                           | Static                                                                                             | architecture-beta still beta since v11.1.0; layout labor falls on author; no validation of architectural meaning                                                                                                  |
| CodeBoarding                                                                                      | LSP static analysis → components (LLM-named) → `analysis.json` (architecture, components, relationships, source references); nested component diagrams                                                                                                                                                                         | Fully automated from repo + model provider; bring-your-own `analysis.json`                                               | Own renderer, nested expandable components                                                                                                                                        | Web/editor exploration, PR review against architecture diffs                                       | Depends on LLM naming (violates our no-LLM-critical-path rule); platform/web centered, not a regenerable standalone artifact                                                                                      |
| Cartograph (cloudshipai/cartograph)                                                               | **None** — LLM generates Mermaid text per prompt for 7 fixed diagram kinds (architecture, dataflow, sequence, class, state, er, dependency)                                                                                                                                                                                    | OpenCode plugin; "generate an architecture diagram of this codebase" prompts; local web UI + WebSocket live updates      | Mermaid renderers                                                                                                                                                                 | Web UI expand/collapse, view source                                                                | No typed intermediate, no schema validation, non-deterministic (LLM-authored), network-local server; the anti-pattern we must not copy                                                                            |
| Understand-Anything lineage (Egonex-AI/Understand-Anything; public forks labolado/, JasonJarvan/) | Codebase → knowledge graph/dashboard; fingerprints + SKIP/PARTIAL/FULL staleness tiers; 4-tier LLM-JSON acceptance (sanitize → alias-normalize → autoFix → validate+drop)                                                                                                                                                      | Agent-authored JSON accepted via validation pipeline                                                                     | Dashboard/tree views                                                                                                                                                              | Dashboard search/chat                                                                              | Repo's own deep review (`docs/inspiration-research.md`) documents the gap between claims and wired behavior; LLM-authored structure                                                                               |
| IcePanel                                                                                          | SaaS **living model**: domains, systems, flows (C4-based), 572k+ systems documented; model → many diagrams                                                                                                                                                                                                                     | Interactive GUI editor (manual layout), real-time collaboration, flows                                                   | Manual (editor)                                                                                                                                                                   | Rich (zoom, drill, flows, comments)                                                                | SaaS, closed, GUI-first — wrong authoring model for agents; not standalone/regenerable                                                                                                                            |
| Archimap                                                                                          | No definitive "Archimap" architecture-diagram AI tool could be identified: GitHub search yields `ericferon/glpi-archimap` (GLPI/draw.io architecture maps), `streletskiy/archimap` (OSM-based, unrelated), `MuhammadRehanRasool/archimaps` (folder-structure prompts). Treat as low-signal/unresolved                          | —                                                                                                                        | —                                                                                                                                                                                 | —                                                                                                  | Dropped from further comparison                                                                                                                                                                                   |
| Code-city lineage                                                                                 | SeeSoft (1992) → CodeCity / "Software systems as cities" (Wettel & Lanza, 2008–2011) → modern successors (Understand-Anything, CodeBoarding) map code metrics onto 3D city metaphors                                                                                                                                           | Automated from repo                                                                                                      | Custom                                                                                                                                                                            | IDE/web viewers                                                                                    | Metaphor over semantics; nothing here matches a standalone, schema-gated artifact. (usi.ch project page and paper mirrors were Cloudflare-blocked during this session; lineage verified via the successors above) |
| Gource (acaudwell/Gource)                                                                         | Version-control history as animated tree (commits, actors, files)                                                                                                                                                                                                                                                              | CLI over git log                                                                                                         | Custom physics                                                                                                                                                                    | Video output                                                                                       | Video only; no schema, no validation; useful as the _inspiration_ for a Development Historical Path artifact, not as infrastructure                                                                               |
| Archify (in-repo research)                                                                        | 13 schemas sharing `common.schema.json` $defs; typed JSON IR → ajv → renderer → delivery gates                                                                                                                                                                                                                                 | Agent writes typed JSON IR                                                                                               | Build-time geometry (reversal history: declared auto-layout a "dead end", then shipped it)                                                                                        | Viewer + guided views (removed wholesale in v3, rebuilt differently) — capability churn documented | Carrying cost of many types is real; the repo's adoption-verdict table already rejected multi-type expansion without named consumers                                                                              |

Sources: <https://docs.structurizr.com/dsl/language> , <https://c4model.com/> ,
<https://github.com/plantuml-stdlib/C4-PlantUML> (README) , <https://likec4.dev/> ,
<https://likec4.dev/dsl/views/layout/> , <https://likec4.dev/dsl/deployment/model/> ,
<https://d2lang.com/tour/layouts/> , <https://mermaid.js.org/syntax/architecture.html> ,
<https://github.com/CodeBoarding/CodeBoarding> (README) ,
<https://github.com/cloudshipai/cartograph> (README) , <https://www.icepanel.io/> ,
<https://github.com/acaudwell/Gource> ,
GitHub REST search results for `archimap`, `cartograph diagram`, `understand anything codebase`,
`architecture diagrams from code AI`, `codecity software visualization` (api.github.com,
fetched 2026-12-10), plus in-repo `docs/inspiration-research.md` and `docs/architecture.md`.

## 2. Synthesis — what to adopt, what to avoid

Adopt:

1. **Model/view split** (Structurizr, LikeC4): one semantic model, many views computed from it.
   This is the only known answer to "13 diagram kinds" without 13 schemas.
2. **Typed JSON IR + strict field-precise validation** (Archify, CodeBoarding's validator
   discipline, our own existing ajv pipeline): the artifact payload stays the single contract.
3. **Build-time layout, embedded positions** (our existing codebase-map; LikeC4 does the same in
   its build; archify's reversal proves runtime layout is a trap): elkjs stays build-time only
   (project.json non-responsibility already says this).
4. **Deployment as a second layer referencing the logical model** (Structurizr
   deploymentNode/instances; LikeC4 deployment model with `instanceOf` and relationship
   inheritance): C4 deployment fidelity without duplicating element identity.
5. **Provenance/evidence on every element** (CodeBoarding `analysis.json` source references;
   Floorplan two-tier fingerprints; our sidecar): AI-authored content must stay grounded.
6. **ADR integration at model level** (Structurizr `!adrs`/`!decisions`): an Architecture
   Decision Timeline is a first-class citizen, derivable from `docs/decisions/*.md`.

Avoid:

1. **LLM-authored diagram text as the contract** (Cartograph, Understand-Anything): no schema,
   no determinism, no validation. Our agents write payloads, and ajv gates them.
2. **One generic graph schema** (D2, Mermaid): semantics collapse into author discipline; the
   owner's hard rule rejects it anyway.
3. **Runtime layout / physics modes** (LikeC4 Graph mode, Gource): non-deterministic, CSP-hostile
   (Worker/ban list), unnecessary when layout is precomputed.
4. **Manual layout write-back** (project-map Arrange, IcePanel): breaks byte-identity and adds an
   untrusted-input sink — already rejected in `docs/inspiration-research.md` adoption verdicts.
5. **Type-count growth without consumers** (Archify's 13 schemas): every type costs schema +
   renderer + fixtures + tests + docs. Collapse first, defer with triggers.

## 3. Taxonomy decision

### 3.1 The test

Two kinds share an artifact type iff their **semantic model** (element vocabulary, edge
vocabulary, invariants, and the interactions those invariants demand) is the same object — not
merely renderable by the same engine. Surface aesthetics never decides.

### 3.2 Result: 13 kinds → 6 types (1 kept, 5 new)

| Mission diagram kind                                                            | Artifact type                                            | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codebase Map                                                                    | **`codebase-map`** (existing, unchanged)                 | Workspace module graph: nodes = nx projects with root-derived kinds, edges = static/implicit deps, boundaries = named subsystems. Already shipped at schema v2. Do not break it.                                                                                                                                                                                                                                                                                                                                     |
| Dependency Map                                                                  | **`codebase-map`** (same type, different source adapter) | The dependency map _is_ the workspace graph object: directed dependency edges between named units. Package/file-level scoping is a **source-adapter** concern (new adapter can emit `external` nodes + `kind: static \| implicit` edges), not a schema fork. No new type.                                                                                                                                                                                                                                            |
| System Context; C4 Context/Container/Component; Deployment Map; Integration Map | **`architecture-map`** (new)                             | One C4-like model (person / software-system / container / component; deployment nodes + instances; relationships with technology/sync-async/tags) + **views** (`system-landscape`, `system-context`, `container`, `component`, `deployment`, `filtered`). This is the Structurizr/LikeC4 lesson: the model/view split is the only coherent home for these five kinds. Integration Map is a _filtered view_ over cross-system relationships with contract annotations; a standalone type is deferred (trigger below). |
| DDD Context Map                                                                 | **`context-map`** (new)                                  | Distinct strategic-DDD semantics: bounded contexts + the nine relationship patterns (partnership, shared-kernel, customer-supplier, conformist, anticorruption-layer, open-host-service, published-language, separate-ways). C4 cannot express patterns; codebase-map cannot express organizational meaning. First-class edge vocabulary, first-class legend/filter.                                                                                                                                                 |
| Domain Model Map; aggregate/relationship maps                                   | **`domain-model`** (new)                                 | Tactical-DDD model: aggregates, entities, value objects, domain events, invariants; aggregate membership as a structural edge kind. An aggregate map is the same model viewed through `aggregate` membership — one type.                                                                                                                                                                                                                                                                                             |
| Code Flow; Data Flow                                                            | **`flow-map`** (new)                                     | One semantic object: a directed graph of participants and **typed transfers** with **ordered steps**. Code flow uses the call/condition vocabulary; data flow uses the store/stream/transform vocabulary. Same invariants (endpoint existence, step ordering), same interactions (step player, path highlight). One schema, two `subject` values.                                                                                                                                                                    |
| Architecture Decision Timeline; Development Historical Path                     | **`timeline`** (new)                                     | One semantic object: time-ordered entries with typed links and evidence. `ontology: architecture-decisions` carries status + supersedes chain; `ontology: development-history` carries actors + touched components. Discriminated `oneOf` branches, not a blob.                                                                                                                                                                                                                                                      |

Net: registry grows from today's `{codebase-map, video}` to `{codebase-map, video,
architecture-map, context-map, domain-model, flow-map, timeline}` (plus whatever W1/W2 land).
All five new types render to `html` only in their first iteration.

### 3.3 Rejected alternatives

- **One generic `graph` type** with arbitrary node/edge attributes: owner's hard rule; also the
  D2/Mermaid failure mode — semantics become author discipline, legends become lies.
- **One type per diagram kind (13 types)**: repeats Archify's carrying cost; most kinds share
  invariants (C4 views, flows) and would fork renderer code that must stay identical.
- **`dependency-map` as a new type**: forks node/edge semantics of codebase-map for zero new
  meaning. A new _source adapter_ (external/package scope) achieves it additively.
- **Sequence-diagram type for Code Flow**: UML lifelines need a different renderer and semantics
  (ordered messages on participant axes). The platform's visual language is layered graphs; the
  `flow-map` steps mechanism covers ordered narrative. Revisit only with a named consumer.
- **`context-map` as architecture-map tags**: DDD patterns are relational, not decorative; the
  legend and filter must distinguish `anticorrelation-layer` from a generic "depends on".
- **Splitting `timeline` into `decision-log` + `history-path`**: deferred-split instead — both
  are "temporal records with typed links + evidence"; the shared lane/axis/link runtime is one
  implementation. Trigger to split: either ontology needs its own renderer or more than two
  ontology-only fields.
- **Standalone `integration-map` now**: contract-level semantics (endpoints, channels, payload
  schemas) deserve their own model, but this repo has no contract source yet (no OpenAPI/
  AsyncAPI/proto artifacts). Deferred; trigger: first such source exists. Interim: architecture-map
  relationships carry `technology` + `tags` and a `filtered` view scopes to integration edges.

### 3.4 What `codebase-map` remains

`codebase-map` stays exactly what it is: the **workspace project graph** (v2 schema, node kinds
`app|lib|tool|infra|e2e|external`, edge kinds `static|implicit`, boundaries, variant
`emphasis|async|control`). It is the "how is this repo organized and what depends on what"
artifact. It does **not** become the C4 model, does not gain runtime semantics, and does not
absorb context/domain/flow vocabulary. Possible future additive v3 (external package nodes,
`kind: dev` edge) is noted but not part of this proposal — no consumer named yet.

## 4. Per-type semantic models (AJV-style sketches)

Conventions shared with the existing schema style: draft 2020-12, closed objects
(`additionalProperties: false`), string length caps like codebase-map v2, ids kebab-case, no
deep nesting beyond two levels, cross-references validated in the type's domain parse function
(the `parseCodebaseMapPayload` boundary pattern), deterministic authoring order enforced by
semantic validation where it matters. All types embed the shared evidence contract (4.0).

### 4.0 Shared evidence contract — `src/domain/types/evidence.ts`

```ts
export type EvidenceKind =
  'file' | 'symbol' | 'commit' | 'decision' | 'url' | 'command';

export interface EvidenceRef {
  readonly kind: EvidenceKind;
  readonly label: string; // 1..64 chars, short human chip text
  readonly ref: string; // verifiable locator: path, path#symbol, sha, DEC-id, URL, command
}
```

```jsonc
"EVIDENCE_ITEMS": {
  "type": "array", "maxItems": 8, "items": {
    "type": "object",
    "properties": {
      "kind": { "type": "string", "enum": ["file","symbol","commit","decision","url","command"] },
      "label": { "type": "string", "minLength": 1, "maxLength": 64 },
      "ref":   { "type": "string", "minLength": 1, "maxLength": 200 }
    },
    "required": ["kind","label","ref"], "additionalProperties": false
  }
}
```

Rendering rule (shared runtime): chips are **text, never links** — the CSP leaves top-level
navigation open (disclosed residual), so the artifact must not add a click-out channel.
Consumers: every W4 type; W1 (PR walkthrough: `file`/`commit` chips), W3 (research: `url`/`file`
citations), W5 (learning: `decision`/`file` references).

### 4.1 `architecture-map` (C4-like, model/view split)

```ts
export type ArchitectureElementKind =
  'person' | 'software-system' | 'container' | 'component';

export interface ArchitectureElement {
  readonly id: string;
  readonly kind: ArchitectureElementKind;
  readonly label: string; // 1..64
  readonly description?: string;
  readonly technology?: string; // 1..48
  readonly tags?: readonly string[]; // e.g. ["external","legacy","layer:application"]
  readonly parent?: string; // container -> software-system; component -> container
  readonly evidence?: readonly EvidenceRef[];
}

export interface ArchitectureRelationship {
  readonly from: string;
  readonly to: string;
  readonly label?: string; // 1..64
  readonly technology?: string; // protocol/contract: "HTTPS/JSON", "NATS subject x"
  readonly kind: 'sync' | 'async';
  readonly tags?: readonly string[]; // e.g. ["integration"]
  readonly evidence?: readonly EvidenceRef[];
}

export interface DeploymentNodeDef {
  // flat tree via parent (Structurizr/LikeC4 semantics)
  readonly id: string;
  readonly kind: 'deployment-node' | 'infrastructure-node';
  readonly label: string;
  readonly technology?: string;
  readonly parent?: string;
  readonly instances?: readonly {
    readonly instanceOf: string;
    readonly tags?: readonly string[];
  }[];
}

export type ArchitectureViewKind =
  | 'system-landscape'
  | 'system-context'
  | 'container'
  | 'component'
  | 'deployment'
  | 'filtered';

export interface ArchitectureViewRule {
  readonly ids?: readonly string[];
  readonly kinds?: readonly ArchitectureElementKind[];
  readonly tags?: readonly string[];
  readonly descendantsOf?: string; // element id
}

export interface ArchitectureView {
  readonly id: string;
  readonly kind: ArchitectureViewKind;
  readonly title?: string;
  readonly scope?: string; // required for container/component views
  readonly include?: ArchitectureViewRule;
  readonly exclude?: ArchitectureViewRule;
  readonly layout: CodebaseMapLayoutShape; // same shape as codebase-map v2 layout
}

export interface ArchitectureMapPayload {
  readonly title: string;
  readonly elements: readonly ArchitectureElement[];
  readonly relationships: readonly ArchitectureRelationship[];
  readonly deployment?: readonly DeploymentNodeDef[];
  readonly views: readonly ArchitectureView[]; // 1..8
}
```

Semantic invariants (domain parse function): unique element ids; `parent` chains valid, acyclic,
depth ≤ 3; relationship endpoints exist; every view id unique; `container`/`component` views
require `scope` with matching kind; include/exclude references resolve; deployment `instanceOf`
targets exist and each deployed element appears at most once per environment tree; deployment
relationships are inherited from the logical model (renderer derives instance edges — no
duplicate authoring, matching LikeC4's relationship inheritance); adapter emits a **warning**
finding when `views.length > 8` or `elements.length > 300` (HTML size guard), and build still
succeeds.

Not included (deliberate): custom element/relationship specification (LikeC4), perspectives,
implied-relationship inference rules, themes, image views, health checks, dynamic views (owned
by `flow-map`), workspace `extends`/`!include` (multi-file authoring), free-text style language
(styling comes from the shared theme + tags).

### 4.2 `context-map` (DDD)

```ts
export type ContextPattern =
  | 'partnership'
  | 'shared-kernel'
  | 'customer-supplier'
  | 'conformist'
  | 'anticorruption-layer'
  | 'open-host-service'
  | 'published-language'
  | 'separate-ways';

export interface ContextNode {
  readonly id: string;
  readonly label: string; // 1..64
  readonly description?: string;
  readonly domain?: string; // grouping label (legend/filter), like group
  readonly kind: 'bounded-context' | 'domain' | 'team' | 'external';
  readonly tags?: readonly string[];
  readonly evidence?: readonly EvidenceRef[];
}

export interface ContextRelationship {
  readonly from: string;
  readonly to: string;
  readonly pattern: ContextPattern;
  readonly label?: string; // e.g. "contracts via published events"
  readonly evidence?: readonly EvidenceRef[];
}

export interface ContextMapPayload {
  readonly title: string;
  readonly contexts: readonly ContextNode[];
  readonly relationships: readonly ContextRelationship[];
  readonly layout: CodebaseMapLayoutShape;
}
```

Invariants: unique ids; relationship endpoints exist; pattern legend is rendered from the
pattern enum itself (no author-supplied meanings).

### 4.3 `domain-model`

```ts
export type DomainConceptKind =
  | 'aggregate'
  | 'entity'
  | 'value-object'
  | 'domain-event'
  | 'domain-service'
  | 'policy'
  | 'read-model'
  | 'port'
  | 'external-model';

export interface DomainConcept {
  readonly id: string;
  readonly label: string;
  readonly kind: DomainConceptKind;
  readonly description?: string;
  readonly aggregate?: string; // membership: required for entity/value-object/domain-event
  readonly invariant?: string; // 1..140, one stated invariant per concept
  readonly context?: string; // grouping label
  readonly evidence?: readonly EvidenceRef[];
}

export interface DomainRelation {
  readonly from: string;
  readonly to: string;
  readonly kind:
    | 'references'
    | 'emits'
    | 'consumes'
    | 'identifies'
    | 'correlates'
    | 'extends';
  readonly label?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface DomainModelPayload {
  readonly title: string;
  readonly concepts: readonly DomainConcept[];
  readonly relations: readonly DomainRelation[];
  readonly layout: CodebaseMapLayoutShape;
}
```

Invariants: unique ids; relations reference existing concepts; `entity`/`value-object`/
`domain-event` must carry `aggregate` and the target must be kind `aggregate`; `aggregate`
concepts must not carry `aggregate`; aggregate membership is structural (rendered as containment
group), so relations must not restate it with `extends` (semantic check).

### 4.4 `flow-map`

```ts
export type FlowSubject = 'code' | 'data';

export type FlowParticipantKind =
  | 'entrypoint'
  | 'handler'
  | 'service'
  | 'component'
  | 'store'
  | 'stream'
  | 'transform'
  | 'actor'
  | 'external';

export type FlowTransferKind =
  | 'call'
  | 'async-call'
  | 'publish'
  | 'subscribe'
  | 'read'
  | 'write'
  | 'transform'
  | 'condition';

export interface FlowParticipant {
  readonly id: string;
  readonly label: string;
  readonly kind: FlowParticipantKind;
  readonly technology?: string;
  readonly parent?: string; // containment inside a service/component
  readonly evidence?: readonly EvidenceRef[];
}

export interface FlowTransfer {
  readonly from: string;
  readonly to: string;
  readonly kind: FlowTransferKind;
  readonly label?: string; // payload/trigger description
  readonly order?: number; // integer >= 1; narrative ordering of the flow
  readonly evidence?: readonly EvidenceRef[];
}

export interface FlowStep {
  // ordered narrative lens (step player)
  readonly id: string;
  readonly label: string; // 1..64
  readonly transfers: readonly string[];
}

export interface FlowMapPayload {
  readonly title: string;
  readonly subject: FlowSubject;
  readonly participants: readonly FlowParticipant[];
  readonly transfers: readonly FlowTransfer[];
  readonly steps?: readonly FlowStep[]; // 2..24 when present
  readonly layout: CodebaseMapLayoutShape;
}
```

Invariants: unique ids; transfer endpoints exist; step transfer ids exist; `order` values unique
within the payload; `subject: data` may not use `condition` (semantic check), `subject: code` may
not use `store`/`stream`/`transform` participants (semantic check) — these are the
vocabulary-preserving guards that keep one type from becoming a blob.

### 4.5 `timeline`

```ts
export type TimelineOntology = 'architecture-decisions' | 'development-history';

interface TimelineEntryBase {
  readonly id: string;
  readonly date: string; // ISO-8601 date or date-time
  readonly title: string; // 1..96
  readonly summary?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface DecisionEntry extends TimelineEntryBase {
  readonly status: 'proposed' | 'accepted' | 'superseded' | 'deprecated';
  readonly supersedes?: readonly string[]; // entry ids
  readonly touches?: readonly string[]; // affected element/project ids
}

export interface HistoryEntry extends TimelineEntryBase {
  readonly actor?: string;
  readonly components?: readonly string[]; // touched projects/paths
  readonly count?: number; // e.g. commits aggregated into this entry
}

export interface TimelinePayload {
  readonly title: string;
  readonly ontology: TimelineOntology;
  readonly entries: readonly (DecisionEntry | HistoryEntry)[]; // discriminated by required fields
  readonly layout: {
    readonly axis: 'horizontal' | 'vertical';
    readonly scale: 'linear' | 'ordinal';
  };
}
```

Invariants: entries sorted by `date` ascending (validator enforces — determinism); `supersedes`
targets exist and point backwards in time; entry id unique; for `architecture-decisions`,
`status` required; for `development-history`, `components` required. This is the
"preserve-the-model" version of collapsing: each ontology keeps its own record shape, the
shared thing is the temporal-records renderer.

### 4.6 `codebase-map` — unchanged

Schema v2 stays; registry entry untouched; the nx-graph adapter stays the canonical source. A
new _source adapter_ (Section 6) may produce codebase-map payloads for a dependency-map slice
without touching the schema.

## 5. Shared primitives — `src/renderers/shared/`

Placement rationale: these modules are rendering, not domain (they produce HTML/JS strings and
call elkjs). `src/domain/` must not import them (layer test already forbids domain → renderers),
and every renderer (and later W1/W3/W5 HTML renderers) may. The architecture.md "no view-model
abstraction before a second format" decision (DEC-0006) is not violated: these are not a
cross-format intermediate — they are the shared HTML graph/timeline implementation for a family
of `(type, html)` pairs whose second and third consumers now exist. HTML composition leaves
`codebase-map-html.ts` and moves here (removing today's inline duplication).

Module contract (precise and minimal — six modules, no more):

```ts
// src/renderers/shared/theme.ts
export const PALETTE: Readonly<Record<string, string>>; // kind -> fill, contrast-audited
export const NEUTRALS: Readonly<Record<string, string>>;
export function themeCss(): string; // tokens, light+dark via media query
export function contrastRatio(a: string, b: string): number; // unit-test support
export function assertAA(
  foreground: string,
  background: string,
  large: boolean,
): void;

// src/renderers/shared/layout.ts
export interface LayoutNodeInput {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly parentId?: string;
}
export interface LayoutEdgeInput {
  readonly id: string;
  readonly source: string;
  readonly target: string;
}
export interface LayoutRequest {
  readonly nodes: readonly LayoutNodeInput[];
  readonly edges: readonly LayoutEdgeInput[];
  readonly algorithm: 'elk-layered'; // single engine today (elkjs 0.12.2)
  readonly options: Readonly<Record<string, string>>; // passed through; defaults owned here
}
export interface LayoutRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface LayoutResult {
  readonly rects: Readonly<Record<string, LayoutRect>>; // nodes AND parentId compounds
  readonly edgeRoutes: Readonly<
    Record<string, readonly { readonly x: number; readonly y: number }[]>
  >;
}
export function layoutGraph(request: LayoutRequest): Promise<LayoutResult>; // deterministic; throws ArtifactError on unpositioned ids
```

```ts
// src/renderers/shared/html-shell.ts
export interface ShellMetadata {
  schema_version: number;
  artifact_type: string;
  generator: string;
  generator_version: string;
  payload_schema_version: number;
}
export interface ShellDocument {
  readonly title: string;
  readonly metadata: ShellMetadata;
  readonly styles: string; // per-type css, appended after themeCss()
  readonly bodyMarkup: string; // build-time static markup (svg scenes, toolbars)
  readonly payloadJson: unknown; // embedded at #va-payload via serializeEmbeddedJson
  readonly runtimeJs: string; // from interaction/timeline runtime builders
}
export function standaloneHtmlDocument(doc: ShellDocument): string;
// Single owner of: canonical CSP head meta, F1 `<`-escaping for embedded JSON, title/attr escaping,
// `va-metadata`/`va-payload` block placement, doctype/lang="en" wrapper.

// src/renderers/shared/svg-scene.ts
export interface SceneNode {
  readonly id: string;
  readonly label: string;
  readonly sublabel?: string;
  readonly kind: string;
  readonly rect: LayoutRect;
}
export interface SceneEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly kind?: string;
  readonly variant?: string;
  readonly label?: string;
  readonly route?: readonly { readonly x: number; readonly y: number }[];
}
export interface SceneGroup {
  readonly id: string;
  readonly label: string;
  readonly rect: LayoutRect;
}
export interface GraphScene {
  readonly nodes: readonly SceneNode[];
  readonly edges: readonly SceneEdge[];
  readonly groups: readonly SceneGroup[];
}
export interface SceneView {
  readonly id: string;
  readonly label: string;
  readonly isDefault?: boolean;
  readonly scene: GraphScene;
}
export function graphSceneMarkup(views: readonly SceneView[]): string;
// Emits per-view <svg data-va-view="id"> with groups behind edges behind nodes, deterministic
// document order (payload order, sorted where the type mandates it).

// src/renderers/shared/graph-runtime.ts
export interface RuntimeLegend {
  readonly kindLabels: Readonly<Record<string, string>>;
  readonly variantMeanings?: Readonly<Record<string, string>>;
}
export interface RuntimeDrawer {
  readonly titleKey: string;
  readonly fields: readonly { readonly key: string; readonly label: string }[];
  readonly evidence: boolean;
}
export interface RuntimeSteps {
  readonly prev: string;
  readonly next: string;
  readonly position: string;
} // labels
export interface GraphRuntimeConfig {
  readonly search: {
    readonly placeholder: string;
    readonly fields: readonly string[];
  };
  readonly legend: RuntimeLegend;
  readonly drawer: RuntimeDrawer;
  readonly steps?: RuntimeSteps;
  readonly views?: readonly { readonly all: string }; // "All views" a11y label; list comes from DOM
  readonly zoom: { readonly min: number; readonly max: number };
  readonly emptyText: string;
  readonly countNoun: string; // "projects" | "elements" | "contexts" | ...
}
export function graphRuntimeScript(config: GraphRuntimeConfig): string;
// CSP-safe inline JS: pan/zoom, '/' search over declared payload fields, legend kind/variant
// filters, selection drawer (+ evidence chips), hover/selected highlight + dim, view tabs,
// optional step player. Uses only textContent/setAttribute/classList — no sink-list APIs.

// src/renderers/shared/timeline-runtime.ts
export interface TimelineRuntimeConfig {
  readonly axisLabels: { readonly time: string; readonly entries: string };
  readonly detailFields: readonly {
    readonly key: string;
    readonly label: string;
  }[];
  readonly evidence: boolean;
}
export function timelineSceneMarkup(
  payload: TimelinePayload,
  width: number,
): string; // axis + entry cards, deterministic placement
export function timelineRuntimeScript(config: TimelineRuntimeConfig): string; // filter by status/component, supersedes-chain highlight, entry detail
```

Renderer composition per type (all `(typeId, 'html')` pairs):

```text
payload (schema-validated) ──▶ map to LayoutRequest + legend/drawer config
   ──▶ layoutGraph ──▶ graphSceneMarkup ──▶ standaloneHtmlDocument({ payloadJson: positioned payload + runtime config, runtimeJs: graphRuntimeScript(cfg) })
```

Cross-workstream reuse: W1 (PR walkthrough) gets `standaloneHtmlDocument`, `EvidenceRef` schema
fragment, `graphRuntimeScript` (walkthrough = steps over a flow/scene), `layoutGraph` if it shows
a changed-surface graph; W3 (research reports) gets the shell + evidence chips (citations);
W5 (learning) gets the step player and timeline scene. None of them need to touch elkjs or the
HTML gates.

## 6. Authoring UX for agents

Decision: **typed JSON payload is the only authoring surface; no DSL.** Rationale: agents write
JSON well; ajv gives field-precise errors (existing strength); a second syntax (Structurizr/
LikeC4-style DSL) buys human ergonomics we do not need and costs a parser + a second validation
surface; the "DSL-lite" idea (shorthand strings in payload, e.g. `"a -> b"` edges) is rejected —
it moves parsing into the platform and weakens error paths. The _ergonomics_ investment goes
into **derivation adapters** and skill guidance instead.

Auto-derivation vs hand-authoring, per diagram kind (today = this worktree's state):

| Kind                                                                    | Source                                 | Derivable today?                                                       | Strategy                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Codebase Map                                                            | `nx-graph` adapter (exists)            | yes                                                                    | unchanged                                                                                                                                                                                                                                                                                                     |
| Dependency Map                                                          | new `package-graph` source adapter     | partial                                                                | Same nx graph run, emitting external package nodes (`kind: external`) for named consumers; dev/peer scoping only if nx exposes it — otherwise omit, never invent                                                                                                                                              |
| C4 container view                                                       | new `nx-architecture` source adapter   | partial                                                                | Map `apps/*` → containers (technology from `project.json` metadata/tags), `libs/*` → components, static deps → sync relationships; **person/actors, external systems, async classification are hand-authored additions** on top of the derived base (skill instructs: derive skeleton, then edit)             |
| C4 context / component views; Integration Map                           | same adapter + hand-authoring          | partial                                                                | Views derive from element structure; external systems and contract/technology labels are hand-authored. Filtered integration views filter `tags: ["integration"]`                                                                                                                                             |
| Deployment Map                                                          | new `iac-inventory` source adapter     | no (only `infras/containers/postgresql` exists; no topology manifests) | Hand-authored until iac programs/containers carry machine-readable topology; adapter deferred with that trigger                                                                                                                                                                                               |
| DDD Context Map                                                         | new `context-inventory` source adapter | no (no `libs/contexts/` yet)                                           | When contexts exist: nodes from directory + `project.json` metadata; **patterns are judgment — hand-authored, never derived**                                                                                                                                                                                 |
| Domain Model Map                                                        | none                                   | no                                                                     | Hand-authored; the `domain-foundation` skill can emit the payload alongside the code                                                                                                                                                                                                                          |
| Code Flow / Data Flow                                                   | none                                   | no                                                                     | Hand-authored from code reading (this is exactly the skill's reader-question workflow)                                                                                                                                                                                                                        |
| ADR Timeline (`timeline` ontology `architecture-decisions`)             | new `adr-log` source adapter           | yes                                                                    | Parse `docs/decisions/*.md` fixed convention (`# DEC-XXXX: title`, `Status: ...`, `Supersedes: DEC-YYYY`); entries carry `decision` evidence chips (file path + commit of the decision doc); files not matching the convention produce a **warning** finding `VA-ADR-UNPARSED` and are skipped, never guessed |
| Development Historical Path (`timeline` ontology `development-history`) | new `git-history` source adapter       | yes                                                                    | `git log --date=iso-strict --no-renames --numstat` (via `@workspace/process` `run()`, env-safe, timeout like nx-graph); aggregate touched paths → projects by mapping against nx project roots; deterministic bucketing (ISO week × project)                                                                  |

Adapter plumbing: every new adapter is a registry entry; `inline` stays the fallback for all
hand-authored payloads. No new CLI commands; `build --source-type <id>` gains values.

## 7. Multiple-layout & multi-view support plan

Key platform constraint discovered: the HTML validator forbids fragment-only hrefs and relative
paths (`contracts.md` external-ref scan) — **cross-document navigation is impossible inside a
validated artifact**. Therefore multi-view artifacts must be **single documents**: the payload
carries `views[]`, each view's layout is precomputed at build time, and the runtime switches
between per-view `<svg data-va-view>` groups.

- **Overview → drill-down** (`architecture-map`): views ordered coarse → fine
  (`system-landscape`/`system-context` → `container` → `component`; `deployment` parallel);
  runtime tabs + breadcrumb; clicking an element that appears in a deeper view offers the jump
  (focus by element id, no href). `codebase-map` keeps its single-view model (boundaries are its
  own drill-down).
- **Per-view layout**: each view carries its own `layout {algorithm, options}` (same shape as
  codebase-map v2); a context view typically runs `elk.direction: DOWN`, container views `RIGHT`.
- **Layout switching** (same view, alternative algorithms): rejected for now — it doubles HTML
  size and build time for rare value. Deferred option: `alternativeLayouts` on a view with a
  runtime toggle, precomputed. Trigger: a named author need.
- **No runtime layout**: elkjs stays Node-only (project.json non-responsibility keeps holding);
  runtime only toggles precomputed scenes; `prefers-reduced-motion` respected (no animated
  transitions beyond opacity).
- **Determinism**: views serialized in payload order; each `layoutGraph` call deterministic;
  byte-identity claim extends unchanged (same source + generator + elkjs version ⇒ identical
  bytes).
- **Size guard**: adapter warning findings at `views > 8` / `elements > 300` per view (4.1);
  guard rails, not hard errors.

## 8. Proposed core deltas (exact)

Shared core files are read-only for this workstream; their changes are proposals, listed
verbatim so the implementation stage can apply them.

1. `src/domain/types.ts` (read-only — proposal):
   - extend `SourceRef`: add `{ kind: 'adr-log'; path: string } | { kind: 'git-history' }` (plus
     whatever adapters land with W1/W2).
   - extend `SourceAdapter` with optional `readonly sourceArgument: 'none' | 'file' | 'directory'`
     so the CLI can validate positionals from the registry instead of a hardcoded list.
2. `src/domain/registry.ts` (read-only — proposal): add `export function listSourceTypes(): string[]`
   (mirror of `listValidatorFormatIds()`).
3. `src/commands/build.ts`: replace the hardcoded `'inline' | 'nx-graph' | 'video-project'` union
   with `listSourceTypes()` + per-adapter `sourceArgument` validation (removes the per-source-type
   if/else; nx-graph/video-project keep `'none'`, inline/adr-log take `'file'`).
4. `src/index.ts` (read-only — proposal): register 5 new artifact types, 5 new `(type, html)`
   renderers, and the new source adapters (`adr-log`, `git-history`, `nx-architecture`,
   `package-graph`, `context-inventory`, `iac-inventory` as they land).
5. `src/domain/codes.ts` (read-only — proposal): add `VA-ADR-UNPARSED` (warning only; adapter
   findings channel per contracts.md "Adapter findings channel"). No other new codes Stage A —
   payload semantic violations stay `ArtifactError` at parse time, matching the boundary
   precedent.
6. `src/domain/types/evidence.ts` (new): `EvidenceRef` + `EVIDENCE_ITEMS` schema fragment (4.0).
7. `src/domain/types/{architecture-map,context-map,domain-model,flow-map,timeline}.ts` (new):
   schema + parse + registry entry + fixtures each, following the `codebase-map.ts` file pattern
   (schema constant, semantic `parseXxxPayload`, `authoringRef` → contracts.md anchors).
8. `src/renderers/shared/{theme,layout,html-shell,svg-scene,graph-runtime,timeline-runtime}.ts`
   (new): the Section 5 contract; plus refactoring `codebase-map-html.ts` to consume `layout` +
   `html-shell` + `svg-scene` + `graph-runtime` (behavior-preserving; byte-identity tests are the
   gate — if byte-identity cannot be preserved in one step, do the refactor behind its existing
   snapshot tests before adding new consumers).
9. `src/renderers/{architecture-map-html,context-map-html,domain-model-html,flow-map-html,
timeline-html}.ts` (new, five files).
10. `src/sources/{adr-log,git-history,nx-architecture,package-graph,context-inventory}.ts` (new;
    `iac-inventory` deferred to its trigger). All subprocess/IO rules inherited from nx-graph
    (temp dirs, timeouts, `run()`).
11. Colocated unit tests per new module (`*_test`-equivalent: existing convention is
    `<name>.test.ts` next to source); integration tests under `tests/` per new `(type, html)`
    pair (build → validate → inspect round-trip with fixtures in `tests/.fixtures/`); shared
    module tests: layout determinism, theme AA contrast (4.5:1 body text, 3:1 large/UI), runtime
    sink-safety fixtures (extend `validators/html.test.ts` fixtures for tabs/steps/evidence DOM).
12. `docs/design/contracts.md`: normative sections per new type (payload schemas, invariants,
    layout defaults verbatim like the F8 elkjs default set). `project.json` `metadata`:
    responsibilities/non-responsibilities updated (e.g. non-responsibility "one artifact type per
    diagram kind" replaced by the taxonomy table pointer).
13. `.agents/skills/visual-artifacts/SKILL.md` (read-only — proposal): update the Step-1 catalog
    (`list --json` output), add per-type authoring guidance (reader-question discipline already
    written there generalizes: state the question, slice, ground every node/edge, never invent
    descriptions), and add the derivation-adapter usage for `adr-log`/`git-history`.
14. `package.json`: **no new runtime dependencies** (elkjs 0.12.2 present; jsdom present;
    `@workspace/process` present; git access via spawned `git`, no library).

## 9. Accessibility, aesthetics, determinism

- **WCAG 2.2 AA**: shared theme ships a contrast-audited palette with a unit test
  (`assertAA`); today's `KIND_COLORS` were never contrast-audited (white text on `#059669` sits
  below the 4.5:1 body-text threshold) — the refactor fixes this class-wide. Kind is never
  encoded by color alone (label + legend + border/slash pattern for dashed/dotted variants).
  All interactive controls (tabs, steps, legend checkboxes, drawer) are keyboard operable with
  visible `:focus-visible` rings; search input `aria-label`ed (existing precedent); drawer
  content announced via an `aria-live="polite"` region; SVG keeps `role="img"` +
  `aria-label` per view; nodes remain focusable with accessible names (label + kind).
- **Anti-slop**: restrained token set — one accent + kind hues ≤ 6, neutral grays, no gradients,
  no emoji, 8px radius scale, one typographic ramp (13/11/10px), consistent 24/56px graph
  spacing (the existing ELK defaults); light + dark via `prefers-color-scheme` with both modes
  contrast-verified; storage-free (no `localStorage` — contracts forbid storage APIs anyway).
- **Standalone-first**: everything above renders from the single HTML file; `file://` opening
  stays a test requirement (integration tests assert the existing structure contract).
- **Deterministic builds**: canonical JSON embed, sorted authoring orders enforced by semantic
  validators, fixed ELK default options (F8 default set verbatim, still owned in
  `shared/layout.ts` as the single source), no clock/randomness in renderers, `created_at` stays
  sidecar-only.

## 10. Risks and limits

1. **Per-type carrying cost / semantic-validator drift** (highest). Five new types each bring
   schema + parse invariants + renderer + fixtures + tests + docs; AJV cannot express
   cross-references, so each type carries a hand-written semantic validator that can drift from
   its schema. Mitigation: one `parseXxxPayload` per type with path-precise errors (existing
   pattern), colocated tests for every invariant, and shipping types only when a consumer asks
   (the repo's own adoption-verdict discipline). If pressure rises, the deferred-split triggers
   (3.3) and deferred types (integration-map, deployment derivation) absorb it.
2. **Derived views presenting inference as fact.** The nx graph carries static dependencies, not
   runtime semantics; auto-derived architecture/context skeletons can imply sync relationships or
   system identities that are not true. Mitigation: adapters emit only grounded fields (existing
   "omit rather than invent" rule), derived-from-nx content stays visibly minimal, skill mandates
   hand-confirmation of relationship `kind`/`technology`, evidence chips carry provenance.
3. **Shared-runtime regression risk under the CSP/sink regime.** View tabs, step players and
   evidence chips grow the single inline runtime that must forever avoid the sink list and stay
   byte-stable. Mitigation: one shared runtime implementation (never per-type copies), runtime
   unit fixtures per interaction, validator fixtures for the new DOM, and the standing rule that
   any new interaction must be expressible without fetch/eval/import/storage/navigation.

Secondary limits: elkjs is the only layout engine (no radial/force layouts; acceptable — every
W4 type is layered-graph or temporal); timeline scale is ordinal/linear only (no zoomable time
axis Stage A); payload size grows with multi-view precomputed coordinates (bounded by the 8-view
/300-element warning guard); WebSearch outage means the Archimap row rests on GitHub search
results rather than vendor documentation.

## 11. Sources

- <https://c4model.com/> — C4 model definition (hierarchical abstractions + diagram sets)
- <https://docs.structurizr.com/dsl/language> — Structurizr DSL language reference (model elements,
  deployment model, view kinds, autoLayout, styles, `!adrs`/`!decisions`)
- <https://github.com/plantuml-stdlib/C4-PlantUML> — C4-PlantUML README (diagram types,
  relationship types, layout macros)
- <https://likec4.dev/> — LikeC4 overview (specification, model, MCP, diff/validation)
- <https://likec4.dev/dsl/views/layout/> — LikeC4 layout (Graphviz autoLayout, rank constraints,
  routing limitations, Graph display mode)
- <https://likec4.dev/dsl/deployment/model/> — LikeC4 deployment model (instanceOf, inheritance)
- <https://d2lang.com/tour/layouts/> — D2 layout engines (dagre, ELK, TALA) and per-engine features
- <https://mermaid.js.org/syntax/architecture.html> — Mermaid architecture-beta (groups/services/
  edges/junctions, manual port layout, align directives)
- <https://github.com/CodeBoarding/CodeBoarding> — README (static analysis + LLM components,
  analysis.json, nested diagrams, PR review)
- <https://github.com/cloudshipai/cartograph> — README (LLM-generated Mermaid plugin, diagram
  types, live server)
- <https://www.icepanel.io/> — IcePanel (C4-based living model SaaS)
- <https://github.com/acaudwell/Gource> — version-control history visualization
- GitHub REST search (api.github.com, 2026-12-10): `archimap`, `cartograph diagram`,
  `understand anything codebase` (forks: labolado/understand-anything, JasonJarvan/
  understand-anything), `architecture diagrams from code AI` (TheAlexPG/ArchFlow,
  jquatier/squinch), `codecity software visualization`
- In-repo: `tools/cli/visual-artifacts/docs/inspiration-research.md` (Archify, Floorplan,
  project-map, CodeBoarding, Understand-Anything deep review + adoption verdicts),
  `docs/architecture.md`, `docs/design/contracts.md`, `docs/design/domain-model.md`,
  `docs/decisions/0006-renderer-composition-type-format.md`
- Unresolved/blocked: `archimap` vendor identity (GitHub search only); Wettel & Lanza
  CodeCity pages (Cloudflare challenge) — lineage cited via successors above
