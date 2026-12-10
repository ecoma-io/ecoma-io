# Domain analysis

Use for business/domain discovery and DDD strategic or tactical design. For domain division, subdomain classification, bounded-context boundaries, and context maps, apply `ddd-strategic-design.md`.

Challenge:

- Whether the language reflects domain knowledge or implementation terminology.
- Whether concepts have stable, distinct meanings across contexts.
- Whether policies, invariants, lifecycle, ownership, and authority are explicit.
- Whether proposed boundaries follow business capabilities and consistency needs.
- Whether aggregates protect real invariants rather than database convenience.
- Whether a bounded context has a coherent model and explicit relationships.
- Whether a proposed subdomain is genuinely differentiated.
- Whether domain rules are being inferred from current UI, schema, or code.

Construct concrete business scenarios, state transitions, exceptions, and conflicting policies. Identify where two actors use the same word differently or different words for the same concept.

Do not force a microservice, aggregate, event, or bounded context where the domain evidence does not justify it.

Output: glossary conflicts, candidate boundaries, invariants, scenarios, context relationships, and unresolved domain questions. This output is the raw material of a discovery session — route its candidate concepts into `know/` proposals through the `knowledge-engine` skill (its Step 0 defines the session-to-artifact mapping).
