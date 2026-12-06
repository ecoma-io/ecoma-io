# JavaScript / pnpm lane

Scope: the pnpm workspace rooted at the repo root. The root `package.json`
is currently the only JS manifest — every JS dependency is a root
devDependency. If per-project `package.json` files appear, re-check each
command's workspace semantics before trusting this file.

## Facts

- The pnpm version is pinned by the `packageManager` field in
  `package.json`; never invoke a different pnpm.
- The lockfile is workspace-wide and lives at the root; `pnpm audit` and
  `pnpm outdated -r` from the root cover every project in the workspace.
- `pnpm-workspace.yaml` owns the supply-chain controls this lane must
  never bypass: the strict `minimumReleaseAge` window when it is
  non-zero (fresh releases are invisible to resolution — read the
  current value there before leaning on it; this file intentionally
  does not restate it), the transitive-vuln `overrides` list, and the
  `allowBuilds` script allowlist.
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
   carries the fix, propose an override — overrides are gated (see
   SKILL.md). An override is a
   patch, not furniture — prune-check every pass (SKILL.md
   "Supply-chain defense")
   and follow the existing selector style in `pnpm-workspace.yaml`.
3. **`pnpm audit --fix`**: use only as a scoped fallback. It defaults to
   method `override` and can silently add both overrides and
   `minimumReleaseAgeExclude` entries; prefer `--fix update` when a fix
   method is wanted, and review the `pnpm-workspace.yaml` diff before
   committing either.
4. **Majors (upgrade pass, gated)**: `pnpm up -r --latest <pkg>` ignores
   and rewrites manifest ranges. Read the release notes / migration
   guide first; one target at a time on its own branch.

## Traps

- If a supposedly-available fix does not resolve AND the release-age
  window is currently non-zero, suspect release age — schedule a
  revisit; never force a version or hand-edit the lockfile.
- If `pnpm up` fails to resolve (peer conflicts — `autoInstallPeers` is
  on), restore the lockfile and manifests from git and retry targeted;
  never hand-edit resolution.
- An upgrade that introduces new dependency build scripts makes pnpm
  ask; allowing a new script is a gate item — review what the script
  does before extending `allowBuilds`.

## Verify

- `pnpm install --frozen-lockfile` succeeds (CI installs frozen; a
  locally green but desynced workspace fails after the fact).
- `git diff pnpm-workspace.yaml` reviewed: no un-gated override,
  exclusion, or allowlist entry appeared.
- `nx affected -t lint,typecheck,test`, then `nx run-many` before
  finishing (AGENTS.md owns these rules).

Commit scope: `deps` (`chore(deps):` routine, `fix(deps):` security).
