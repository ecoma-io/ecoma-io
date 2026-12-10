# JavaScript / pnpm lane

Scope: the pnpm workspace rooted at the repo root. The root `package.json`
is the only manifest carrying dependencies — every JS dependency is a
root devDependency. Dependency-free `package.json` files exist under
`tools/plugins/nx/*`; they are NOT workspace members (`pnpm-workspace.yaml`
declares no `packages:`), so nothing in this file covers them. If one ever
gains a dependency, re-check each command's workspace semantics before
trusting this file.

## Facts

- The pnpm version is pinned by the `packageManager` field in
  `package.json`; never invoke a different pnpm. That pin is a runtime
  pin owned by the toolchain lane (`references/toolchain.md`) — this
  lane never bumps it.
- The lockfile is workspace-wide and lives at the root; `pnpm audit` and
  `pnpm outdated -r` from the root cover every project in the workspace.
- `pnpm-workspace.yaml` owns the supply-chain controls this lane must
  never bypass: the strict `minimumReleaseAge` window when it is
  non-zero (fresh releases are invisible to resolution — read the
  current value there before leaning on it; this file intentionally
  does not restate it), the transitive-vuln `overrides` list, the
  `patchedDependencies` map (see Patching below), and the `allowBuilds`
  script allowlist.
- CI posture divergence: CI installs with
  `pnpm install --frozen-lockfile --trust-lockfile`
  (`.github/actions/setup-project`) — `--trust-lockfile` skips pnpm's
  lockfile-vs-supply-chain-policy verification pass (release age,
  trust policy, exotic-subdependency blocking). The local frozen
  install this lane mandates is therefore the STRONGER check; a
  locally green workspace can only get weaker in CI, never stronger.
  Do not add `--trust-lockfile` to local verify commands.
- Browser binaries for Playwright are downloaded by `playwright
install` at CI test time. The browser build is selected by the
  locked npm package (pinned transitively), but the download itself
  carries no checksum — a test-only surface, accepted unless browser
  binaries ever leave CI.
- Scanner coverage: `pnpm audit` (npm advisory DB) and osv-scanner (OSV
  DB) are the JS sources of truth. Trivy is a weak JS signal at best —
  see SKILL.md's scanner facts. Scanner disagreement between the two JS
  DBs is normal; triage the union per finding.
- `pnpm outdated` exits non-zero when outdated packages exist — that is
  the expected signal, not an error. `--long` surfaces deprecation
  notices; a deprecated package is a replacement decision — replacing a
  dependency is gated (see SKILL.md) — not a bump.

## Lockfile maintenance

- `pnpm-lock.yaml` is the workspace's integrity substrate: every entry
  carries an integrity hash that pnpm verifies against the registry
  tarball on install. It is generated output — never hand-edit; the
  only writers are pnpm commands.
- Review the lockfile diff like code, not like noise: every hunk must
  trace to a manifest change or a deliberate `pnpm up`. A changed
  tarball URL or registry host inside the lockfile is a supply-chain
  alarm — stop and investigate; it is never a routine hunk.
- The lockfile is a multi-document file. A scanner or script that
  reads only the first document sees a truncated dependency set and
  will under-report — parse the whole file or use tooling that does.
- An install failure on integrity mismatch is a stop signal. Never
  bypass it with `--force` or cache deletion — investigate the registry
  entry first.
- `pnpm audit signatures` verifies registry signatures of installed
  packages — run it in the pass verify (clean = exit 0).
- `pnpm dedupe` collapses version fan-out when the lockfile accumulates
  duplicate majors of one package; run it as its own lockfile-only
  change, then re-verify — dedupe changes resolution for every
  dependent.
- pnpm ships more supply-chain controls than this repo currently uses
  (registry naming, exotic-subdependency blocking, trust-policy
  checks). When evaluating a new control, read `pnpm-workspace.yaml`
  and the installed pnpm's own docs — adopting a new control is a
  gated decision, not a routine edit.

## Update ladder

1. **In-range bumps (maintenance pass)**: `pnpm up -r` blanket, or
   targeted `pnpm up -r <pkg>[@<version>]`. These respect existing
   manifest ranges and `minimumReleaseAge`.
2. **Transitive vulnerability**: prefer bumping the direct dependency
   whose range can resolve to the fixed transitive; if no direct release
   carries the fix, propose an override (version forcing) or a patch
   (content fix) — both are gated (see SKILL.md). An override is a
   patch, not furniture — prune-check every pass (SKILL.md
   "Supply-chain defense") and follow the existing selector style in
   `pnpm-workspace.yaml`.
3. **`pnpm audit --fix`**: use only as a scoped fallback. It defaults to
   method `override` and can silently add both overrides and
   `minimumReleaseAgeExclude` entries; prefer `--fix update` when a fix
   method is wanted, and review the `pnpm-workspace.yaml` diff before
   committing either.
4. **Majors (upgrade pass, gated)**: `pnpm up -r --latest <pkg>` ignores
   and rewrites manifest ranges. Read the release notes / migration
   guide first; one target at a time on its own branch.

## Patching

pnpm's native patch flow is this lane's patch channel (SKILL.md
"Dependency patching"). Command shapes below were verified against the
installed pnpm; re-read `pnpm help patch` and `pnpm help patch-commit`
before the first real patch.

- **Create**: `pnpm patch <pkg>@<resolved-version>` extracts the exact
  resolved package into an edit directory outside the workspace; edit
  it there, then `pnpm patch-commit <dir>` writes the patch file under
  `patches/` and registers it under `patchedDependencies` in
  `pnpm-workspace.yaml`. Both files are committed and reviewed — the
  patch diff is a security artifact (SKILL.md), minimal and
  line-explained.
- **Gate**: creating, rebasing, or removing a patch is gate 4 — same
  table as overrides, because a patch is an override that carries code.
- **Rebase**: when the dependency's resolution moves to a version the
  patch was not made against, pnpm refuses the patched install — that
  loud failure is the rebase signal, never bypassed. Rebase with
  `pnpm patch --ignore-existing <pkg>@<new-version>` (clean extraction,
  no prior patch applied), re-apply the fix, `pnpm patch-commit`, and
  re-review the whole diff against the new upstream content.
- **Prune**: every maintenance pass, for each entry in
  `patchedDependencies`, check the upstream tracker recorded with the
  patch; if an adoptable fixed release exists, remove the patch entry
  and the patch file, bump the dependency to the fixed version, and
  verify — in the same change. A patch that outlives its advisory is a
  stale fork of upstream code we forgot we own.
- **Patch vs override**: an override forces resolution (right when a
  fixed version exists somewhere in range); a patch fixes content
  (right when no release carries the fix). Prefer the smallest
  mechanism; never both on the same package without stating why.
- **Override prune-check**: an inert override (no requirement any more
  resolves inside its match range) emits no signal — every resolved
  version sitting at or above the forced target proves the
  mitigation, not obsolescence, and the lockfile still shows the
  override-rewritten ranges while the entry is binding. The
  definitive test is a trial branch: remove the entry, run
  `pnpm install --lockfile-only`, and diff the lockfile — an unchanged
  resolution proves the entry prunable, and it is then removed in the
  same change (gate 4). The prune-check reads as "resolved world is
  still at target" every pass; the trial test runs when the user
  asks for a prune.
- A patched package must still pass integrity verification: the frozen
  install applies the patch, so `pnpm install --frozen-lockfile`
  succeeding after a patch change is part of verify.

## Traps

- If a supposedly-available fix does not resolve AND the release-age
  window is currently non-zero, suspect release age — schedule a
  revisit; never force a version or hand-edit the lockfile.
- If `pnpm up` fails to resolve (peer conflicts — `autoInstallPeers` is
  on), restore the lockfile and manifests from git and retry targeted;
  never hand-edit resolution.
- An upgrade that introduces new dependency build scripts makes pnpm
  ask; allowing a new script is a gate item — review what the script
  does before extending `allowBuilds`. For packages already allowed
  whose install script downloads executables (e.g. `ffmpeg-static`),
  review the fetched URL on every bump — the script ships inside the
  integrity-verified tarball, but the binary it downloads does not.

## Verify

- `pnpm install --frozen-lockfile` succeeds (CI installs frozen; a
  locally green but desynced workspace fails after the fact).
- Every entry in `patchedDependencies` still corresponds to a live
  finding state ("patched"), and its patch file applies.
- `git diff pnpm-workspace.yaml` reviewed: no un-gated override,
  exclusion, allowlist entry, or patch registration appeared.
- `nx affected -t lint,typecheck,test`, then `nx run-many` before
  finishing (AGENTS.md owns these rules).

Commit scope: `deps` (`chore(deps):` routine, `fix(deps):` security).
