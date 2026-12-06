# Finding classification

## Severity

- **BLOCKER**: likely data loss/corruption, security boundary failure, unrecoverable production outage, or core contract failure. Acceptance must stop.
- **MAJOR**: important behavior is wrong, a required scenario is unsupported, or a material regression is likely. Acceptance should stop.
- **MINOR**: bounded defect with a viable workaround and limited impact.
- **INFO**: verified observation that does not require a change for acceptance.

Severity describes impact, not confidence. State verification separately.

## Finding quality gate

A candidate is a finding only if all are true:

- A concrete trigger or condition exists.
- Expected and actual outcomes differ, or a specific requirement is violated.
- The impact is meaningful and explained.
- Evidence supports the claim.
- The issue belongs to the review scope.

Otherwise classify it as an open question, limitation, or suggestion.

Avoid:

- Style preferences presented as defects.
- Speculative security claims without a reachable path.
- Duplicated findings for one root cause.
- Severity based on worst imaginable outcomes.
- Prescriptive rewrites when a smaller correction is sufficient.
