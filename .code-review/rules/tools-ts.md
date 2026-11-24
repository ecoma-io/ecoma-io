# Tools TypeScript Rules

Precision: Favor precision over recall; report only violations you can point to in the diff.

- Comments are Vietnamese; identifiers, test titles, and every runtime string (console output, log lines, error messages) are English per root AGENTS.md policy.
- These projects run strictTypeChecked ESLint; flag what lint cannot catch: side effects in conditions, swallowed errors, dead branches.
- CLIs under `tools/cli` use citty `defineCommand`, one file per subcommand.
- Vendored/generated paths (`vendor/`, generated-validators, `test/golden`) are excluded from review; ignore them.
