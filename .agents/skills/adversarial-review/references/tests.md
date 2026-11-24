# Test review

Assess whether tests provide reliable evidence for the behavior they claim to cover.

Inspect:

- Test layer, naming, placement, and project discovery.
- Whether the test exercises the real unit under test.
- Whether mocks/fakes isolate only necessary boundaries.
- Whether assertions verify observable outcomes rather than setup or call counts alone.
- Whether a plausible regression would make the test fail.
- Happy paths, errors, boundaries, state transitions, and relevant regressions.
- Hermeticity: network, clock, randomness, filesystem, environment, git config, and shared state.
- Fixture and snapshot provenance; review expected-output changes rather than blindly updating them.
- Whether tests are independent, repeatable, and order-independent.

For each gap, name the behavior that is untested and the regression that could pass. Do not use coverage percentage as proof of test quality.

Apply repository-specific test conventions from `AGENTS.md` and the relevant project configuration. Do not copy conventions from another repository or project.

## Unit versus integration boundary

Apply this repository rule strictly:

- A unit test must isolate exactly one production source file. Dependencies outside that file must be replaced with controlled test doubles at the file boundary. Do not load or exercise another production file as part of the unit test.
- If the behavior under test requires collaboration between two or more production files, it is an integration test.
- If the test exercises dependencies outside the file under test rather than isolating them, it is an integration test. This includes real adapters, infrastructure clients, databases, queues, network services, and other external collaborators.
- Integration tests belong in the project's `tests/` directory. Do not colocate them beside production source files.
- Unit tests remain isolated next to the source file under test, following the repository's established naming and dot-directory conventions.
- Do not misclassify a test based only on its filename, test runner, or use of the word `unit`; inspect the actual dependency graph and execution boundary.

## Refactoring and test maintenance

- When production code is refactored, inspect and refactor its associated tests as part of the same change. Preserve the repository's test-layer boundaries, isolation rules, placement, fixtures, snapshots, naming, and conventions.
- A refactor is incomplete if production code follows the new structure but tests retain obsolete structure or violate current repository rules.
- Do not weaken, delete, or rewrite assertions merely to make a refactor pass. Preserve behavioral coverage and demonstrate that meaningful regressions still fail.
