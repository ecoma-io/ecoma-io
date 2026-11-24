# Go Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- Comments, including doc comments, are Vietnamese; identifiers, test function names, test titles, and runtime strings (log/error text) are English.
- Go CLIs live under `tools/cli/<name>` with module path `ecoma.io/tools/cli/<name>`; prefer zero production dependencies.
- User-facing configuration errors are prefixed `usage:` and must map to exit code 2; internal errors exit 1.
- gofmt and golangci-lint (root `.golangci.yml`, v2) must stay clean.
- Use table-driven tests; no `t.Parallel()` on shared state.
