# 0016 — Content checks on the artifact type entry

## Status

Accepted (2026-12-10).

## Context

Report evidence was only shape-validated: a finding could cite a file that does not exist, a line past the end of that file, or a commit that is not in the repository, and the build still succeeded. The gap was recorded as VAA-07 and as the "evidence resolution" gap in `docs/research/ecosystem-comparison.md`. Resolving evidence needs filesystem and git access, which the payload parser must not have: `parseReportPayload` is a pure function tested without I/O, and the renderer must stay input/output free so the same payload renders byte-identically.

## Decision

`ArtifactTypeEntry` gains an optional `contentChecks` list. Each check is `{ id, check(payload, context) }`, receives the validated payload plus `{ workspaceRoot }`, and returns `Finding[]`. `build` runs every check after schema validation and before rendering; any error finding aborts the build with `written: false`, exactly like an adapter or output-validator error. Content findings are also carried into a successful build's summary.

The report type registers one check, `evidence-resolution`, implemented in `src/domain/report-evidence.ts` against an injected `EvidenceProbe`. The filesystem and git implementation lives in `src/domain/evidence-probe-fs.ts`, so the decision logic stays unit-testable without I/O and the real probe is covered by integration tests.

Finding codes: `VA-REPORT-EVIDENCE-FILE-MISSING`, `VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE`, `VA-REPORT-EVIDENCE-PATH-UNSAFE`, `VA-REPORT-EVIDENCE-ARTIFACT-MISSING`, `VA-REPORT-EVIDENCE-COMMIT-UNKNOWN` (all error), and `VA-REPORT-EVIDENCE-UNREADABLE`, `VA-REPORT-EVIDENCE-COMMIT-UNVERIFIED` (warning). `url`, `command` and `observation` evidence is not resolved: URLs would need network access and commands would need execution, both of which break determinism and the trust boundary.

Evidence paths are workspace-relative. Absolute paths, `.`/`..` segments and Windows drive prefixes are rejected before any probe runs, and the probe `realpath`s each path before reading, so a symlink that resolves outside the workspace root behaves as a missing file — a hostile payload cannot make the build read outside the workspace root, including through symlinks.

## Alternatives considered

1. **Resolve inside the report renderer.** Rejected: the renderer contract is pure payload → bytes; adding I/O makes HTML determinism depend on the working tree and couples presentation to validation.
2. **Extend `parseReportPayload` with filesystem access.** Rejected: it would turn a pure domain function into one that needs a real repository, breaking the unit-test tier and the adapter-agnostic parser.
3. **A separate `validate --deep` command.** Rejected: it creates two validation states and the author would still ship a build that was never deep-validated; the gate must be on `build`.
4. **Make commit resolution an error only when git is present, warning otherwise (chosen).** A missing git binary downgrades to `VA-REPORT-EVIDENCE-COMMIT-UNVERIFIED`; a present git with a missing object is an error, because that is exactly the fabricated-evidence case the check exists for.

## Consequences

- Existing reports that cite repository-relative paths keep building; reports that cite project-relative paths (valid under the old shape-only gate) now fail and must be rewritten. Within this repository all fixtures were updated, and no shipped artifact depends on the old form.
- Shallow clones can report `VA-REPORT-EVIDENCE-COMMIT-UNKNOWN` for commits outside the clone depth; that is intentional fail-closed behaviour and is documented in `docs/design/report.md`.
- Content checks are an extension point for other types (e.g. design token drift) without another registry mechanism.
- A build now depends on the working tree for report types; the sidecar fingerprint still covers the authored payload only, so drift reporting is unchanged.
