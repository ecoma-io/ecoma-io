# Architecture and boundary review

Use for architecture, module, service, and system changes. For strategic-design reviews of domain splits, subdomain classification, and context-map boundaries (when such an artifact exists), apply `ddd-strategic-design.md`.

Inspect:

- Ownership of domain rules, data, and side effects.
- Bounded-context and module boundaries; dependency direction.
- Hidden coupling through shared databases, schemas, configuration, or runtime state.
- Public API size, compatibility, and consumer impact.
- Transaction and consistency assumptions across boundaries.
- Deployment, scaling, failure isolation, and operational ownership.
- Whether abstractions and dependencies solve demonstrated needs.
- Conformance to accepted architecture decisions and repository constraints.

Trace a normal request and a failure path across relevant boundaries. A boundary is suspect when changes in one responsibility force unrelated consumers or modules to change.

Do not reject a design merely because another architecture is fashionable. Tie each finding to a violated constraint, invariant, or concrete cost.
