# Code quality and maintainability review

Use when code structure, comments, naming, or abstraction changes.

Inspect:

- Whether each function, file, and module has a coherent responsibility.
- Whether policy depends on mechanisms or high-level code depends on low-level details.
- Whether public APIs expose only what consumers need.
- Whether abstractions have demonstrated multiple uses or meaningful variation.
- Whether duplication must change together or is intentionally independent.
- Whether comments explain durable rationale, invariants, hazards, or external constraints.
- Whether comments narrate code, record change history, duplicate types/docstrings, or state facts likely to rot.
- Whether dead code, speculative options, and unnecessary dependencies were introduced.

Prefer the smallest design that preserves correctness. Do not report naming or formatting preferences unless they violate an explicit repository rule.

## Comment discipline

- Add comments only when they explain durable rationale, a non-obvious invariant, a hazard, or an external constraint that cannot be made clear through code structure and naming.
- Do not add comments that narrate the code, restate types or function names, or describe obvious control flow.
- Never put chat history, prompt context, agent reasoning, implementation chronology, PR/issue/epic references, phase names, task status, or change-log prose in source comments unless the reference is an actual runtime/domain identifier required to understand current behavior.
- Comments must describe the code's present behavior or enduring constraints, not how or why an agent changed it. Remove stale comments when refactoring.
- Prefer updating meaningful documentation or decision records over embedding project-management history in source code.

## Refactoring completeness

- Review production-code and test-code refactoring as one change. Check that affected tests are refactored to preserve the repository's test conventions and correct unit/integration boundary.
- Do not accept a production-only refactor when the corresponding tests are left structurally obsolete or non-conformant.
