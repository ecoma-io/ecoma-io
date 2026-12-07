---
name: deps-maintenance
description: "Own the dependency and supply-chain security pipeline (the vulnerability-management loop for dependencies) across six surfaces: the pnpm workspace, the Go workspace, Rust/Cargo (pre-armed), GitHub Actions pins, container base images, and pinned toolchain binaries. Three task types share one procedure — scan the union of scanners, triage by exploitation risk, execute per-surface references, verify, ship gated commits: (1) maintenance pass — in-range minor/patch everywhere, one PR only when fully green; (2) major-upgrade pass — user-requested only; (3) vulnerability response — advisory-driven, jumps the queue. USE WHEN updating dependencies, patching CVEs/GHSAs, reacting to scanner findings (pnpm audit, osv-scanner, trivy) or CI dependency alerts, maintaining lockfiles, or hardening the supply chain. EXAMPLES: 'run dep maintenance', 'a GHSA appeared in our lockfile', 'update patch versions', 'upgrade nuxt to the next major', 'lockfile is desynced', 'is our supply chain clean?'."
---

# Dependency & supply-chain security pipeline

This skill is the dependency arm of the workspace's vulnerability
management. CI scanners report findings but never block merges (only
the release gate may fail on findings, under its own severity policy —
`.github/AGENTS.md` owns that policy), so THIS pipeline is the control
that closes the loop the scanners open. The agent owns the loop end to
end; the user owns the gates.

Everything here is versionless doctrine. Pinned versions live in
`toolchain.yaml` (invoke `./.toolchains/<tool>` from the repo root);
supply-chain values live in `pnpm-workspace.yaml`; CI posture lives in
`.github/AGENTS.md`; commit, PR-language, and Nx verify rules live in
`AGENTS.md`. References under `references/` own per-surface mechanics —
this file owns the common rules and routes to them.

## Task types (never mix them in one change)

1. **Maintenance pass** — default; the user sets the cadence (a natural
   trigger is the weekly scheduled scan reporting findings,
   `scan-scheduled.yaml`). In-range minor/patch across every active
   lane, plus lockfile hygiene (dedupe/tidy). Ships as ONE PR, only
   when the whole pass is green; otherwise diagnose or roll back — a
   partial pass never ships.
2. **Major-upgrade pass** — breaking changes, high risk. ONLY on an
   explicit user request, one target at a time, own branch, full
   verification per step, never bundled with a maintenance PR.
3. **Vulnerability response** — advisory-driven (GHSA/CVE, CI alert, a
   scanner's output). FIRST STEP, before any inventory: locate the
   affected package in its lane and confirm the advisory actually
   applies to the resolved version in our lockfile — an advisory that
   does not apply is closed with that note. Then security fixes jump
   the queue regardless of semver class: an in-range fix ships
   immediately, even out of cycle; a fix needing a major, an override,
   or an acceptance is escalated through the gates below.

## Scanner facts

Three scanners, three advisory DBs, different coverage. Never declare
the workspace clean or fixed from a single scanner:

- `pnpm audit` — npm advisory DB, the whole pnpm workspace from the
  root (reads the shared lockfile). `--json` for parsing.
- `./.toolchains/osv-scanner scan source -r .` — OSV DB; covers
  `pnpm-lock.yaml`, every `go.mod`, and `Cargo.lock` (when it exists).
  Exit 1 with findings, 0 clean. Filter config `osv-scanner.toml` at
  the root, auto-loaded.
- `./.toolchains/trivy filesystem . --scanners vuln` — exits 0 even
  with findings (read the summary table, not the exit code). Sees the
  Go modules; its JS view is a weak signal at best (default runs
  suppress dev dependencies, which is all of this workspace's JS
  dependencies, and its DB misses live OSV findings). Trivy is the
  Go/container view; `pnpm audit` + osv-scanner are the JS truth.

Scanner disagreement is normal and demonstrated here. GitHub Actions
and base images have NO scanner coverage in this pipeline — they are
triaged through their references when flagged.

Capture exit codes with a redirect plus `$?`, never after a pipe —
the pipe's exit status is `tail`'s, and it will lie to you.

## Risk triage (the core judgment)

- Aggregate the union of all scanners, then dedupe: one advisory
  reported by several scanners is ONE finding carrying the richest
  evidence set, not three findings.
- Rank by exploitation risk, not severity alone: actively exploited
  (CISA KEV-listed) first, then high exploit probability (FIRST EPSS),
  then reachable from our code, then base severity (CVSS). Look up
  KEV/EPSS for every HIGH+ finding as part of triage — the lookups are
  public and current.
- Every finding ends in exactly ONE state, recorded in the pass's PR
  description: **fixed** / **accepted** (a time-boxed exception:
  reason, expiry date — never indefinite; a suppression that must
  outlive one PR is the gated `osv-scanner.toml` ignore, with reason
  and expiry) / **no fix yet** (revisit trigger recorded — findings
  without any fixed version are a real, expected shape).
- Completion criterion for any task type is a DELTA, not exit 0: no
  NEW findings, and every surviving finding has a recorded state.
  osv-scanner exiting 1 with a recorded finding is not failure.

## Supply-chain defense (checked every pass)

- **Quarantine window**: `pnpm-workspace.yaml` may set a strict
  `minimumReleaseAge` — releases younger than the configured age are
  invisible to resolution. READ the current value before relying on
  this: if it is zero (window disabled), release age explains nothing.
  When the window is active and a supposedly-available fix does not
  resolve, suspect release age; schedule a revisit, never force or
  hand-edit. Go and Cargo have no native equivalent — manually check
  publish age before adopting a security-critical new module/crate.
- **Build scripts**: pnpm runs none outside `allowBuilds`; a new
  script is a gate. Rust `build.rs` has no such gate — a new crate
  bringing one is review-worthy.
- **Integrity verification** (run in pass verify): `pnpm install
--frozen-lockfile` + `pnpm audit signatures`; `go mod verify`;
  `cargo check --locked` when the Rust lane is active. An integrity
  failure is a stop signal — never bypassed, always investigated.
- **Source vigilance**: lockfile diffs are reviewed as security
  artifacts — a changed tarball URL, registry, source, or checksum is
  an alarm, never a routine hunk. References carry per-ecosystem
  detail.
- **Trust pins**: GitHub Actions pinned to full commit SHAs
  (zizmor-enforced); toolchain binaries checksum-verified via
  devtools install; base images pinned by versioned tags. Trust
  downgrades (tag refs, unsigned sources, mutable pins) are gated.

## Gates — stop and ask the user before

| #   | Gate                                                    | Surface    |
| --- | ------------------------------------------------------- | ---------- |
| 1   | Major version bump (any lane)                           | all        |
| 2   | Dependency removal or replacement (incl. deprecated)    | all        |
| 3   | Prerelease-only or yanked-only fix target               | JS, Rust   |
| 4   | Override add, change, or removal                        | JS         |
| 5   | `minimumReleaseAgeExclude` addition                     | JS         |
| 6   | New dependency build script (`allowBuilds` extension)   | JS         |
| 7   | `osv-scanner.toml` ignore (reason + expiry, never open) | scanners   |
| 8   | Toolchain pin bump or new tool                          | toolchain  |
| 9   | GitHub Actions bump (SHA swap + comment)                | CI         |
| 10  | Base image tag bump                                     | containers |
| 11  | `replace` pointing to a non-upstream source             | Go         |

Routine in-range patch/minor bumps and lockfile-only re-resolutions
need no gate; report them in the summary.

## Routing

| Surface            | Reference                      | Entry points                                   |
| ------------------ | ------------------------------ | ---------------------------------------------- |
| pnpm workspace     | `references/javascript.md`     | `pnpm audit`, `pnpm outdated -r`, `pnpm up -r` |
| Go workspace       | `references/golang.md`         | `go list -m -u all`, `go get`, `go work sync`  |
| Rust/Cargo         | `references/rust.md`           | activates on the first `Cargo.toml`            |
| GitHub Actions     | `references/infrastructure.md` | `nx lint github` (zizmor, jactionlint)         |
| Container images   | `references/infrastructure.md` | owning project's `lint` target                 |
| Toolchain binaries | `references/toolchain.md`      | `go run ./tools/cli/devtools`                  |

## Procedure

1. **Preconditions**: clean git tree, branch off `main`, toolchain
   binaries installed (`go run ./tools/cli/devtools check` from the
   repo root).
2. **Inventory** across active lanes; merge into ONE union table
   (package, installed version, advisories, exploitation signals,
   available fix, direct/transitive, lane). JS + Go (+ Rust when
   active) scanning per references; `pnpm outdated -r` (non-zero exit
   means outdated exist — expected); actions and base images enter the
   table only when triage or the user flags them.
3. **Triage** per the risk section above; end every finding in a
   recorded state.
4. **Plan**: bucket into vulnerability-response fixes first, then
   routine in-range bumps, then gated items (ask the user), then
   recorded acceptances. Lockfile-only work (dedupe, tidy) is its own
   bucket.
5. **Execute** lane by lane, strictly per the surface's reference.
6. **Verify the whole task**: scanners re-run (delta criterion); all
   integrity commands; manifest and lockfile diffs reviewed with every
   hunk explained; `nx affected -t lint,typecheck,test`, then
   `nx run-many` before finishing (AGENTS.md owns these rules). If not
   converging, roll back rather than shipping partial work.
7. **Ship**: commit scope = `deps` for manifests/lockfiles, `github`
   for `.github/` paths, the owning Nx project for container files;
   `fix(deps):` for security patches, `chore(deps):` for routine;
   PR body in Vietnamese with the acceptance records; hand off to the
   user's ship flow (ship-local is user-invoked only).

## Boundaries

Not owned here: the release gate (SBOM, artifact scan, severity
policy — `release-security.yaml`), secret scanning (gitleaks), and
CodeQL code analysis. This pipeline feeds them clean lockfiles and
pins; their policies live in `.github/AGENTS.md`.
