# Rust Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- Follow the existing comment language of the module — the current Rust component uses English comments; do not flag comment language in `.rs` files.
- Cargo components under `tools/cli/*/src/**/rust` are source-only analyzers: they must never execute or open project build scripts as code.
- Prefer ordered collections (`BTreeMap`/`BTreeSet`) when output ordering matters; clippy runs via the nx lint target.
