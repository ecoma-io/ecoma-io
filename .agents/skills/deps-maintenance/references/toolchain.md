# Toolchain binaries lane

Scope: everything pinned as a tool — external binaries in
`toolchain.yaml` (scanners, linters, formatters, CI helpers) installed
under `./.toolchains/` by the devtools install command, PLUS the runtime
pins devtools does not manage (Node, Go, pnpm — see Runtime pins below).
These pins are supply-chain boundaries on their own: a binary pin is a
checksum-verified execution of third-party code that every other lane
then trusts; the venv-kind tools are the exception (see venv tools
below).

## Facts

- `toolchain.yaml` is the single source of truth for the binaries; the
  manifest's own header documents per-tool checksum sourcing rules
  (release checksum files vs GitHub-API asset digests for releases
  without checksums, and why the venv kind has no checksum boundary).
  Read the header before editing; follow its per-tool sourcing pattern
  exactly. If a NEW tool needs an install capability the engine lacks,
  that is an architectural decision to take to the user — not an entry
  edit inside a dep pass.
- `pathTool` entries (`gofmt`, `rustfmt`, `cargo-clippy`) are PATH
  lookups: devtools neither installs nor verifies them — `check`
  reports them without probing any version. A pathTool "installed"
  status means only "found on PATH".
- The devtools CLI is the only writer/verifier for managed binaries:
  `go run ./tools/cli/devtools <command>` from the repo root —
  `install` (checksum-verified parallel download; also syncs schemas,
  agent config and git hooks), `check` (installed vs manifest),
  `list` (versions + status), `which` (resolved path).
- Scanner pins define the coverage of the whole pipeline: bumping
  osv-scanner or trivy changes what the next scan can see.

## Runtime pins (not managed by devtools)

Three pins live outside `toolchain.yaml` and are owned here:

- **Node** — `.node-version`, an exact pin consumed by CI's
  `setup-node`. Node ships security releases; no scanner sees a Node
  runtime. Response: bump the pin (gate 8) and re-run the JS lane.
- **Go** — the `go` directive in `go.work`/`go.mod` is a FLOOR; CI's
  `setup-go` resolves it to the latest patch at run time. That float is
  deliberate (self-patching stdlib) but the floor still gates minor
  features and language changes. Response to a stdlib advisory: bump
  the floor (gate 8) — the floating patch makes CI pick it up
  immediately; confirm locally with the installed toolchain.
- **pnpm** — `packageManager` in `package.json`, consumed by
  `pnpm/action-setup` and every local invocation. pnpm executes
  lifecycle scripts and writes the lockfile on every dev machine, so a
  pnpm advisory is supply-chain-relevant; response: bump the pin
  (gate 8), re-run `pnpm install --frozen-lockfile`, and expect a
  `pnpm-lock.yaml` lockfile-version migration that must be reviewed
  like any lockfile diff.

Watch advisories for these three manually — no scanner covers a
runtime; a maintenance pass checks the vendors' release feeds (Node
releases, Go release history, pnpm releases) as part of inventory.

## venv tools (pip-resolved, no lockfile)

A `kind: venv` tool (currently `sqlfluff`) is a PyPI package installed
into a venv: pip resolves the ENTIRE transitive dependency tree at
install time, unpinned and checksum-free (the manifest header records
this boundary). Consequences this lane owns:

- The tree is invisible to `-r .` scans (the venv is gitignored) and to
  every lane's lockfile scanning. Scan it explicitly: locate the venv
  with `go run ./tools/cli/devtools which <tool>`, export the resolved
  set with its python's `pip list --format=freeze` into a
  `requirements.txt` in a scratch directory, and feed it to osv-scanner
  (`scan source --lockfile <scratch>/requirements.txt` — the
  requirements parser was verified against the installed osv-scanner;
  re-verify the flag shape after any scanner bump). Run this in every
  inventory and after any bump of a venv tool.
- Reinstall (cache miss — new machine, evicted CI cache) resolves a
  FRESH transitive tree with no review step. After any bump of a venv
  tool, re-freeze and re-scan; treat transitive movement as a real
  diff.
- pip has no release-age quarantine and no patch channel. A transitive
  with no fixed release can only be accepted (time-boxed) — carrying a
  fork would require changing the devtools install engine, which is an
  architectural decision, not dep maintenance.
- A vulnerability-response fix lands by bumping the top-level pin
  (gate 8) once a release carries the fix; verify the fix actually
  reached the transitive by re-freezing.

## Update procedure

1. Pick the target version from the tool's official releases (PyPI for
   venv tools). Every toolchain pin bump is gated (see SKILL.md) — ask
   first, even for scanners.
2. Update the manifest entry: version, asset URLs, sha256 checksums
   (sourced per the header rules), and the version-comment in the
   header that documents where each checksum came from. For tools with
   `schemas`, check whether the schema URL needs the new tag.
3. `go run ./tools/cli/devtools install <tool>`, then
   `go run ./tools/cli/devtools check` — both must pass clean.
4. Re-run what the tool gates on:
   - A scanner bump (osv-scanner, trivy) → full re-scan of the
     workspace (SKILL.md inventory commands). Expect a finding DELTA
     from both DB and tool changes; triage the delta in the same pass
     and record each survivor's decision — do not carry old verdicts
     over a tool change.
   - A lint/format tool bump → the owning projects' `lint` targets
     across the workspace (`nx run-many -t lint`).
   - A venv tool bump → re-freeze + re-scan the venv tree (see above).
5. Adding a NEW tool is an entry addition only; if the install engine
   itself seems to need a change, that is an architectural decision.

Commit scope: `deps` (`chore(deps): bump trivy to <x.y.z>`). PR body
lists the checksum sourcing for every changed pin; runtime-pin bumps
list the release notes that motivated them.
