# General Review Rules

Favor precision over recall: report only defects that are likely real. A false positive costs reviewer trust. Treat correctness and security findings as blocking; style-only suggestions are non-blocking.

Review the diff for defects in each category below. Report a finding only when you can point to the exact line and describe the concrete failure it causes.

## Correctness

- Does the changed code do what the surrounding code and the diff clearly intend?
- Are all error returns checked and propagated with enough context for the caller?
- Are edge cases handled: empty input, nil values, zero-length slices, integer overflow, off-by-one on loops and indices?
- Is state updated consistently — no lost writes, no reads of values invalidated by the change?

## Security

- Is untrusted input (user data, network payloads, file paths) validated before use?
- Are secrets, tokens, or credentials hard-coded, logged, or written to files?
- Do SQL, shell, URL, or path constructions interpolate user input without escaping?
- Are authorization checks enforced on every newly exposed endpoint or resource?

## Performance

- Is work repeated per item when it could be computed once outside the loop?
- Are unbounded allocations, unbuffered reads, or N+1 queries introduced on a hot path?
- Does the change add locking, copying, or serialization costs the hot path cannot afford?

## Maintainability

- Does the change duplicate logic that already exists nearby instead of reusing it?
- Are names and structure consistent with the file and package conventions?
- Is dead code, commented-out code, or debug output left behind by the change?

## Test Coverage

- Do the changed behavior paths have tests that would fail without this change?
- Do new error branches have at least one test exercising them?
