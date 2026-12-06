# Correctness and behavior review

Challenge observable behavior, not implementation taste.

Inspect:

- Preconditions, postconditions, invariants, and state transitions.
- Empty, zero, single, maximum, missing, duplicate, malformed, and boundary inputs.
- Ordering, rounding, time zones, encoding, locale, and precision where relevant.
- Error propagation, partial failure, retries, idempotency, and cancellation.
- Concurrency, check-then-act races, shared state, and transaction boundaries.
- Compatibility of changed signatures, return shapes, defaults, and side effects.
- Whether tests exercise the behavior and fail for the relevant regression.

For every suspected defect, describe a concrete input/state/sequence and trace why it produces the wrong outcome. Do not report generic worries such as “may have race conditions” without identifying the competing operations and consequence.
