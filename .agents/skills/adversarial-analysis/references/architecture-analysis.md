# Architecture analysis

Use when evaluating system structure, technology choices, integration, or deployment direction.

Challenge:

- Quality attributes and their measurable scenarios.
- Trust boundaries, failure domains, and ownership boundaries.
- Dependency direction and coupling.
- Consistency, transaction, and concurrency requirements.
- Data ownership, migration, backup, and recovery.
- Operational burden, observability, and deployment topology.
- Platform constraints and existing repository conventions.
- Complexity introduced versus complexity removed.

Trace at least one normal path and one failure path across component boundaries. Identify hidden shared state, implicit contracts, and operational dependencies.

A diagram is not evidence that a design is viable. Validate important claims against implementation constraints, measurements, documentation, or a small experiment.
