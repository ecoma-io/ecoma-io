# Rust / Cargo lane

Status: NO Cargo project exists yet. This lane is pre-armed: the Nx
plugin for Rust already registers `Cargo.toml` manifests via cargo
metadata (build targets, workspace dependency edges, lint and `cargo
check` typecheck inference), and the CodeQL language set already
includes `rust` for the same reason. When the first `Cargo.toml` lands,
re-verify this file's command shapes against the installed toolchain
before its first real pass — the file encodes doctrine, not a
substitute for checking.

## Facts

- `Cargo.toml` carries semantic-version REQUIREMENTS; `Cargo.lock` pins
  the exact resolved world (versions, checksums, sources) and is
  always committed in this workspace — it is what makes builds,
  audits, and bisects deterministic.
- CI parity: `cargo <command> --locked` fails if the command would
  change the lockfile — the same discipline as pnpm's
  `--frozen-lockfile`.
- Detection: osv-scanner reads `Cargo.lock` natively (RustSec advisories
  reach it through OSV), and trivy's filesystem scan also covers the
  lockfile — so NO additional vulnerability scanner is needed for
  Rust; adding one is redundant. The policy layer worth considering is
  cargo-deny (advisories / bans / licenses / sources checks) — adopting
  it is a toolchain-lane decision, gated like any pin.

## Update ladder

1. **In-range (maintenance pass)**: `cargo update` refreshes the
   lockfile within existing requirements, workspace-wide; `cargo update
-p pkg[@version]` targets one package (and only its required
   transitives); `--dry-run` previews any of it.
2. **Backpin (targeted fix or rollback)**: `cargo update -p pkg
--precise x.y.z`. Pinning a YANKED version is an emergency measure —
   prefer the nearest non-yanked compatible version; a yanked pin is a
   gate.
3. **Majors (upgrade pass, gated)**: there is no `--latest` — edit the
   requirement in `Cargo.toml`, then `cargo update -p pkg`. Do not use
   `cargo update --breaking`; it is not part of stable cargo.
4. **Version bump of the toolchain/rustc itself** is not this lane's
   business — it is a toolchain/pin decision (see toolchain.md) and a
   gate.

## Lockfile maintenance

- Review `Cargo.lock` diffs like pnpm lockfile diffs: every entry change
  traces to a requirement change or a deliberate `cargo update`; new or
  changed checksums, source URLs, or registry origins are supply-chain
  alarms, never routine hunks.
- The lockfile is the state of the world at the last successful build —
  a lockfile-only pass (refresh without manifest changes) is a
  legitimate maintenance unit on its own, verified by the same gates.

## Supply-chain posture (differences from the other lanes)

- No native release-age quarantine exists for Cargo (nothing like pnpm's
  `minimumReleaseAge`): for a security-critical new dependency, check
  the crate's publish age manually before adopting — adoption itself is
  a gate.
- `build.rs` scripts execute at build time and have NO pre-install
  allowlist gate; the only backstop is advisory scanning. Treat a new
  transitive that brings a build script as review-worthy.
- Source substitution (crates.io replaced or shadowed by another
  registry/mirror) is the Rust-specific ingestion attack; osv-scanner
  sees versions, not trust — if source policy enforcement is wanted,
  that is cargo-deny's `sources` check (gated toolchain addition).

## Verify

- Per project: inferred Nx targets (`nx show project <name> --json`;
  `cargo check` comes through the typecheck inference at minimum).
- `cargo check --locked` (and the test target) after any lockfile
  change; workspace scanners re-run per SKILL.md.

Commit scope: `deps` (`chore(deps):` routine, `fix(deps):` security).
