# 0017 — Design tokens catalog via the ui-foundation source adapter

## Status

Accepted (2026-12-10). Narrows DEC-0015: the token half of the design catalog is implemented, the component half stays deferred.

## Context

DEC-0015 deferred the machine-readable design catalog until a second renderer needed it. The catalog's token half now has that consumer: the user-requested expansion wants design artifacts rendered from real foundation tokens instead of hardcoded colors, and the workspace already owns a single token source — `libs/foundation/ui-foundation/src/styles/tokens.css` with motion tokens on `:root`, brand + light semantic tokens on `:root,.light`, and dark semantic tokens on `.dark`, all `oklch(...)`.

Two correctness constraints shape the design:

- Contrast math must not be duplicated. `@workspace/ui-foundation` exports `parseCssColor`/`contrastRatio` (oklch-capable) and its own stories assert WCAG ratios with them; an artifact recomputing ratios with a second formula could disagree with the enforced baseline.
- Brand tokens are product identity, not accessibility-verified component colors (`libs/ui` governance). Putting them in a WCAG matrix would brand unverified pairs as pass/fail.

## Decision

Add artifact type `design-tokens` (payload schema version 1) and source adapter `ui-foundation`:

- The adapter takes no `<source>` positional (like `nx-graph`), reads `libs/foundation/ui-foundation/src/styles/tokens.css` relative to the workspace root, and fails the build with `ArtifactError` when the file is unreadable — there is no findings path for adapter I/O failure.
- A pure parser (`src/domain/tokens-css.ts`) maps the three known selector blocks to bins, splits brand from light by the `--ecoma-brand-` prefix, rejects unknown selectors containing `--ecoma-` tokens, and ignores blocks without tokens.
- The payload carries `motion`, `brand`, `themes[{id, tokens}]`, `contrast[{theme, foreground, background, ratio}]`, plus `title`, `source` and a SHA-256 `digest` of the tokens file. Ratios are computed with the foundation's `parseCssColor`/`contrastRatio` and rounded to two decimals.
- The renderer (`design-tokens-html`) renders brand swatch cards, a motion table, per-theme token tables with swatches, and an upper-triangle WCAG 2.2 matrix per theme. Brand tokens stay out of the matrix; the legend states why.
- Semantic validation rejects contrast entries referencing tokens absent from their theme and duplicated theme ids, so a rendered matrix can never cite a token the payload does not carry.

The generator version bumps to 0.4.0 together with the content-check extension point (DEC-0016); both features are unreleased.

## Alternatives considered

1. **Hardcode token values in the renderer (status quo of DEC-0015).** Rejected now that a real consumer exists: values drift from `tokens.css` silently and the digest cannot detect it.
2. **Import the Vue/Tailwind runtime to render the catalog.** Rejected for the same reasons DEC-0015 rejected it: framework runtime and bundling in a static artifact.
3. **Re-implement oklch contrast inside the CLI.** Rejected: a second contrast formula is exactly the drift DEC-0015 warned about, and the foundation's math is already test-enforced.
4. **Include brand tokens in the matrix.** Rejected on governance grounds: the matrix is an accessibility statement, and brand pairs are not verified.
5. **Full design catalog with component variants (DEC-0015 original sketch).** Still deferred: no second consumer for variants exists yet; this ADR implements only the token half through an adapter instead of the proposed `DesignCatalog` interface.

## Consequences

- `tokens.css` becomes a build input: renaming, duplicating a token across blocks, nesting a token block inside an at-rule, or removing a token axis changes or breaks the build, which is the drift detection DEC-0015 wanted. Drift after the fact is reported by `build` (comparing `source_fingerprints` against the previous sidecar) — `validate` never re-runs the adapter, per the normative contract in `docs/design/contracts.md`. The payload `digest` hashes the tokens file bytes while `source_fingerprints` hashes the canonical payload; they are two different traces of two different inputs.
- The CLI gains a workspace dependency on `@workspace/ui-foundation` (tsconfig project reference added); the adapter runs where that package is installed.
- Only the three known selector blocks parse; tokens defined elsewhere (product overrides, theme.css mappings) are invisible to the artifact. Documented in `docs/design/design-tokens.md`.
- Composite/allopaque assumptions: ratios are pairwise opaque `oklch`; alpha compositing is out of scope for this artifact.
