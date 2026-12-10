---
name: visual-artifacts
description: 'Build, validate, inspect and manage Ecoma workspace visual artifacts (codebase-map HTML pages, evidence-backed report HTML pages, design-token catalog HTML pages and hyperframes video MP4s) through the visual-artifacts CLI. USE WHEN creating or regenerating a codebase map or review report, generating a design-token catalog from the UI foundation, turning a hyperframes project into a video, validating or inspecting a built artifact, reading build findings, or when the user asks for a visual artifact, a codebase map, a review report, a token catalog, artifact validation, or video rendering. EXAMPLES: build a codebase map of the workspace, build an evidence-backed review report, build a design-tokens catalog from ui-foundation, validate this map.html, render this hyperframes project to mp4, inspect the sidecar of a video.'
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
- Run `list --json` to see the registered artifact types, formats and renderer
  pairs. Only what `list` reports is buildable; anything else is out of scope
  (currently: types `codebase-map`, `report`, `design-tokens` and `video`;
  formats `html` and `mp4`; pairs `(codebase-map, html)`, `(report, html)`,
  `(design-tokens, html)` and `(video, mp4)`).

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
- Choose the evidence kind honestly: `file` (with `path`, optional `line`),
  `commit` (hex sha), `command`, `url` (http/https), `artifact`, or
  `observation` (something you cannot reproduce).
- `status` is `confirmed` when reproduced, `disputed` when contradicted,
  `open` when unresolved, `resolved` only with a `resolution` explaining what
  changed. `confidence` states how strongly the evidence supports the finding.
- Never invent a finding, a file path, a commit, or a command result to make a
  report look complete. A short report with real evidence beats a long one.
- Authoring reference: `tools/cli/visual-artifacts/docs/design/report.md`.

For a `design-tokens` catalog there is nothing to author — the source adapter
reads the real foundation tokens:

- Build it with `--source-type ui-foundation` (no `<source>` argument). The
  adapter reads `libs/foundation/ui-foundation/src/styles/tokens.css` from the workspace
  root and generates the payload itself, including a SHA-256 digest of the
  tokens file and WCAG 2.2 contrast ratios computed through the foundation's
  own color math.
- Do not hand-write a `design-tokens` payload: schema and semantic gates
  reject contrast entries referencing tokens the payload does not carry, and
  a hand-written digest will not match the tokens file.
- Brand tokens are intentionally outside the contrast matrix — they are
  product identity, not accessibility-verified component colors.
- Authoring reference: `tools/cli/visual-artifacts/docs/design/design-tokens.md`.

## Step 3 — Build

Pick the source type, then build:

- `inline` (default): `<source>` is a path to a JSON file shaped as an Artifact
  Model wrapper — a JSON object with three required top-level keys:
  `schema_version` (number, currently 1), `artifact_type` (registered type id
  such as `codebase-map`), and `payload` (the type's payload object; full
  schema in `tools/cli/visual-artifacts/docs/design/contracts.md`). Extra
  top-level keys are ignored, not rejected.
- `nx-graph`: no `<source>` argument; the adapter reads the live Nx workspace
  graph from the current directory — run from the repo root or the graph is
  wrong.
- `ui-foundation`: no `<source>` argument; the adapter reads
  `libs/foundation/ui-foundation/src/styles/tokens.css` from the workspace root — run
  from the repo root or the tokens file will not be found.
- `video-project`: `<source>` is a directory containing a hyperframes project
  (needs exactly one root `[data-composition-id]` element in `index.html`).
  Video builds need an explicit `--format mp4` — the default format is `html`
  and pairing it with a video source fails immediately with exit 2.

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build source.json --out map.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build report.json --out review.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-graph --out graph.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type ui-foundation --out tokens.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type video-project path/to/hyperframes-project --out clip.mp4 --format mp4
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

## Step 5 — Inspect

To see what an artifact is without validating it:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts inspect map.html [--json]
```

It prints the embedded metadata plus the sidecar summary. For an `.mp4` the
embedded metadata is always `null` (videos carry no embedded metadata); the
sidecar summary is still complete and includes the `render` block (engine,
engine version, format, fps, width, height, duration, composition id).

## Exit codes and error handling

| Exit | Meaning                                     | What to do                                                                                                                                                                                                                              |
| ---- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0`  | Success, no error findings                  | Proceed to the next step.                                                                                                                                                                                                               |
| `1`  | The command ran but reported error findings | Fix the SOURCE, then rebuild. Findings are content problems; never patch the output or the sidecar. The finding-code catalog and the narrow meaning of every code live in `tools/cli/visual-artifacts/docs/design/contracts.md`.        |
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

## Completion criteria

The lifecycle is done when all of these hold:

1. `build` reported `wrote <out>` (or you fixed the source after findings and
   rebuilt), and the output plus `<out>.va.json` sidecar exist.
2. `validate` exited 0 — or exit 1 findings were read, fixed in the source,
   and the rebuild validated clean. This applies to `.mp4` outputs too
   (mp4 validation compares the file against the sidecar `render` block).
3. `inspect` shows the expected `artifact_type`, generator version and (for
   video) the `render` block matching the source composition.
