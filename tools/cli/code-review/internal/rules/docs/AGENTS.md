# Agent-facing review rules

The markdown files referenced by the `builtinDocs` table in `docs.go` (plus the `local-default.md` fallback) are LLM review-rule prompts embedded into the code-review CLI binary via `go:embed` and sent verbatim to the review model. This `AGENTS.md` is not one of them: it documents the directory and is never selected as a prompt.

- Write these files in English.
- The Vietnamese comment and prose policy does not apply here; this path is ignored through the `ignore` globs in the workspace-root `language-policy.json`.
