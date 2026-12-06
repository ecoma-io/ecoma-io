# Test review

Assess whether tests provide reliable evidence for the behavior they claim to cover.

Inspect:

- Test layer, naming, placement, and project discovery.
- Whether the test exercises the real unit under test.
- Whether mocks/fakes isolate only necessary boundaries.
- Whether assertions verify observable outcomes rather than setup or call counts alone.
- Whether a plausible regression would make the test fail.
- Whether the test would still pass if the behavior under test were deleted or inverted.
- Whether assertions bind to the contract rather than to incidental implementation detail.
- Happy paths, errors, boundaries, state transitions, and relevant regressions.
- Hermeticity: network, clock, randomness, filesystem, environment, git config, and shared state.
- Fixture and snapshot provenance; review expected-output changes rather than blindly updating them.
- Whether tests are independent, repeatable, and order-independent.

For each gap, name the behavior that is untested and the regression that could pass. Do not use coverage percentage as proof of test quality.

Apply repository-specific test conventions from `AGENTS.md` and the relevant project configuration. Do not copy conventions from another repository or project.

## Unit versus integration boundary

`AGENTS.md` (Test section) owns the tier definitions, escalation rules, placement, and data conventions. Apply them as written; this reference adds no definitions of its own. When reviewing classification, inspect the actual dependency graph and execution boundary of each test — never the filename, runner, or the word "unit" — and flag any test whose tier contradicts those definitions, naming the misclassified boundary and the tier that matches it.

## Refactoring and test maintenance

- When production code is refactored, inspect and refactor its associated tests as part of the same change. Preserve the repository's test-layer boundaries, isolation rules, placement, fixtures, snapshots, naming, and conventions.
- A refactor is incomplete if production code follows the new structure but tests retain obsolete structure or violate current repository rules.
- Do not weaken, delete, or rewrite assertions merely to make a refactor pass. Preserve behavioral coverage and demonstrate that meaningful regressions still fail.
