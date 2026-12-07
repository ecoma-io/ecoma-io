# Toolchain binaries lane

Scope: external binaries pinned in `toolchain.yaml` (scanners, linters,
formatters, CI helpers) and installed under `./.toolchains/` by the
toolchain-manager. These pins are supply-chain boundaries on their own:
every version in that file is a checksum-verified execution of
third-party code that every other lane then trusts.

## Facts

- `toolchain.yaml` is the single source of truth; the manifest's own
  header documents per-tool checksum sourcing rules (release checksum
  files vs GitHub-API asset digests for releases without checksums, and
  why the venv kind has no checksum boundary). Read the header before
  editing; follow its per-tool sourcing pattern exactly.
- The toolchain-manager is the only writer/verifier:
  `pnpm exec tsx tools/cli/toolchain-manager <command>` from the repo root —
  `validate` (manifest), `install` (checksum-verified download),
  `check` (installed vs manifest), `list` (versions + status),
  `sync-schemas` (JSON schemas pinned to tool versions), `which`.
- Scanner pins define the coverage of the whole pipeline: bumping
  osv-scanner or trivy changes what the next scan can see.

## Update procedure

1. Pick the target version from the tool's official releases. Every
   toolchain pin bump is gated (see SKILL.md) — ask first, even for
   scanners.
2. Update the manifest entry: version, asset URLs, sha256 checksums
   (sourced per the header rules), and the version-comment in the
   header that documents where each checksum came from. For tools with
   `schemas`, check whether the schema URL needs the new tag.
3. `toolchain-manager validate`, then `install`, then `check` — all must
   pass clean.
4. Re-run what the tool gates on:
   - A scanner bump (osv-scanner, trivy) → full re-scan of the
     workspace (SKILL.md inventory commands). Expect a finding DELTA
     from both DB and tool changes; triage the delta in the same pass
     and record each survivor's decision — do not carry old verdicts
     over a tool change.
   - A lint/format tool bump → the owning projects' `lint` targets
     across the workspace (`nx run-many -t lint`).
5. Adding a NEW tool is an entry addition only — the manifest header
   states the install engine must not be modified for a new tool; if it
   seems you need an engine change, that is an architectural decision,
   not dep maintenance.

Commit scope: `deps` (`chore(deps): bump trivy to <x.y.z>`). PR body
lists the checksum sourcing for every changed pin.
