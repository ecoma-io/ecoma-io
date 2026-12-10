# DDD strategic design

Use when dividing a domain, classifying subdomains, drawing bounded-context boundaries, or designing a context map. Subdomains belong to the problem space; bounded contexts belong to the solution space. Keep the two distinct throughout the analysis.

Sources: Evans, _Domain-Driven Design_ (2003), Distillation and Context Mapping; Vernon, _Implementing Domain-Driven Design_ (2013); Brandolini, strategic design essays and bounded context archetypes; Khononov, _Learning Domain-Driven Design_ (2021), foundational subdomains; ddd-crew, core domain charts, bounded context canvas, and context mapping.

Restatement: the normative workflow and evidence contracts for producing classifications and boundaries are owned by the `strategic-domain-design` skill (`references/classification.md`, `references/context-mapping.md`). This reference restates criteria only to challenge them; on conflict the owner is normative.

## Subdomain division (problem space)

Carve the business into subdomains before discussing services, teams, or code.

Analysis rubric:

- Derive subdomains from business capabilities and decision authority, not from the current org chart, schema, or UI.
- Look for clusters where one group of domain experts shares one vocabulary and one set of policies.
- Use event-storming evidence: where a business event is interpreted differently by two groups, a subdomain or context boundary is latent.
- Separate concepts that change for different reasons or at different rates.
- Keep data and the invariants that must stay consistent together in one subdomain.
- Name each subdomain in business language, never technical language.
- Record what each subdomain excludes, not only what it contains.

Challenge:

- Which business capability does this subdomain own that no other subdomain owns?
- Which domain expert validates its vocabulary, and what did they disagree with?
- Is this cluster a business division, or a copy of the current system's module structure?
- What evidence shows these concepts change together?
- Would a different split change a decision or a cost? If not, the split is cosmetic.

## Domain classification

Give every subdomain exactly one dominant label. Classification without recorded evidence and a decision owner is intuition, not analysis.

| Label      | Decision test                                                                                               | Investment rule                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Core       | The business differentiates or competes here; losing it changes strategy; deep domain experts are required. | Best modelers, custom model, most design effort.                                                                                             |
| Supporting | Required to operate, custom but not differentiating, low strategic volatility.                              | Simple custom model, competent team, no over-engineering.                                                                                    |
| Generic    | A mature off-the-shelf or open-source solution covers it without differentiating customization.             | Buy/adopt when truly commodity; building in-house is allowed but earns no differentiation — keep investment minimal, standard patterns only. |

Khononov's foundational subdomain — technically necessary, not differentiating,
with no adequate off-the-shelf substitute — is, in the owner's vocabulary, a
supporting classification whose evidence records the missing substitute and the
evolution stage; tier ranks modeling effort and priority, not sourcing, and the
label set has no fourth entry.

Record supporting evidence on three axes, not one:

- Business-model role: revenue generator, engagement creator, or compliance enforcer (ddd-crew bounded context canvas).
- Evolution stage, after Wardley: genesis, custom-built, product, or commodity. Commodity plus low differentiation is a generic candidate; evolution is the reclassification mechanism.
- Assessment clues: essential, accidental, and operational complexity; how hard a new entrant or incumbent would find it to match; advantage today versus potential; brand damage if it fails chronically; the Cynefin domain it falls in.

Strategy is a bet, not a measurement: record these as assessed beliefs, name who assessed each (differentiation from the business side, complexity from engineering), and never dress them as data.

Challenge:

- Does the classification rest on strategy evidence (vision, pricing, competitive analysis) or on developer enthusiasm?
- How many subdomains are labeled core? More than a few means distillation did not happen.
- Would the business pay a competitor to run this subdomain? That answer classifies it.
- If this is core, where is the investment in deep domain experts and modeling?
- If this is generic, why is it built in-house? Which customization cannot be bought?
- If this is supporting, why is it receiving core-level modeling effort?
- What would reclassify it (commoditization, vendor maturity, strategy pivot), and when is that reviewed?
- Who supplied the differentiation judgment, and who supplied the complexity judgment? If both came from one group, the chart is a mirror, not a conversation.

## Bounded context division (solution space)

A bounded context is the boundary within which one model and one ubiquitous language stay consistent. Subdomains and contexts are many-to-many; a one-to-one mapping is an assumption to challenge, never a default.

Boundary tests:

- Language: every term inside the context has exactly one meaning; a term with two meanings, or two models for one concept, marks a boundary.
- Invariant scope: invariants that must be enforced atomically belong to one context; cross-context invariants need an explicit consistency strategy.
- Ownership: one team owns one context; two teams sharing one model must merge ownership or split the context.
- Change cadence: concepts that change for the same reason and rate stay together.
- Size: small enough that one team can hold the whole model, large enough that the language stays coherent; avoid nano-contexts and one context for the whole company.
- Model integrity: no entity is shared across contexts; cross-context references use identities, published language, or translation.
- Role: each context plays one dominant archetype (analysis, execution, or another of Brandolini's roles); a context playing two couples unrelated responsibilities.
- Reality: legacy systems and third parties are part of the context map, with explicit boundaries.

For every boundary, first declare the team relationship — partnership (mutually dependent delivery), upstream-downstream, or free — then choose and justify a context-mapping pattern from Evans/Vernon: shared kernel, customer-supplier, conformist, anticorruption layer, open host service with published language, or separate ways. State the power direction and who translates. Keep maps small and question-specific: several focused maps beat one omnibus map. A legacy big ball of mud must be isolated so its model never propagates into healthy contexts.

Define, per context, the metrics that would later falsify the boundary (feedback loops, change coupling, integration defects) and record the assumptions and open questions behind the split.

Challenge:

- Which concrete term or policy forces this boundary? A layering or deployment preference is not a domain boundary.
- Where are the same nouns defined differently across contexts, and which glossary records it?
- How is each cross-context invariant enforced without a distributed transaction?
- Who pays the translation cost at each boundary, and is it budgeted?
- Does the context map include legacy, vendor, and read-model paths, or only the intended new services?
- Is any core context a conformist to a vendor model? That leaks the vendor's model into the business.
- Would merging two contexts remove real translation cost, or would splitting one remove a real language conflict? Test both directions.
- Does the split survive a strategy pivot, or does it encode today's org chart?
- Which context plays two archetypes at once, and which responsibilities does that coupling merge?
- Which edge picked a pattern before declaring its team relationship?
- Which metric would falsify this boundary, and who reads it?

## Anti-patterns to name explicitly

- One model reused everywhere, which means no context exists at all.
- Context equals microservice equals subdomain by assumption.
- Boundaries drawn by technical layer or by the current schema.
- Shared database or shared tables used as integration.
- Shared kernel without an owner and a change governance rule.
- A core domain conforming to a generic vendor's model.
- A generic subdomain built with differentiating custom effort, or a core domain outsourced.
- An entity or aggregate reused across a context boundary.

## Output

Produce the subdomain list with classification and evidence, the glossary conflicts found, candidate contexts with the language conflict that forces each one, the context map with patterns and power directions, invariants that cross boundaries, and unresolved questions with the evidence that would settle them. Route domain knowledge into `know/` proposals through the `knowledge-engine` skill.
