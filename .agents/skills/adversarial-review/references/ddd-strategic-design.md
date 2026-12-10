# DDD strategic design review

Use when reviewing a domain split, subdomain classification, bounded-context boundary, or context map, whether in a design document, ADR, `know/` artifact, or the Nx project structure. Subdomains are problem space; bounded contexts are solution space. Treat a one-to-one mapping between them as an unproven assumption.

Sources: Evans, _Domain-Driven Design_ (2003), Distillation and Context Mapping; Vernon, _Implementing Domain-Driven Design_ (2013); Khononov, _Learning Domain-Driven Design_ (2021); Brandolini, bounded context archetypes; ddd-crew, core domain charts, bounded context canvas, and context mapping.

Restatement: the normative workflow and evidence contracts for producing classifications and boundaries are owned by the `strategic-domain-design` skill (`references/classification.md`, `references/context-mapping.md`). This reference restates criteria only to review them; on conflict the owner is normative.

Inspect:

## Subdomain division

- Subdomains are derived from business capabilities and named in business language.
- The split is not a copy of the current codebase, schema, UI, or org chart.
- Each subdomain states its exclusions and its owning expert.

## Classification

- Every subdomain carries exactly one label: core, supporting, generic, or foundational.
- Each label cites evidence and a decision owner; core labels are scarce.
- Differentiation evidence comes from the business side and complexity evidence from engineering; a chart drawn by one group alone does not classify.
- Each classification records its business-model role (revenue, engagement, compliance) and evolution stage (genesis, custom-built, product, commodity); assessed beliefs are labeled as beliefs.
- Investment matches the label; the tier ranks modeling effort and priority, not sourcing — a generic slice may be built in-house with standard patterns, but never with differentiating custom effort.
- Core and generic labels state their revisit triggers.

## Bounded contexts

- Each context has one ubiquitous language; the glossary shows at most one definition per term.
- Each boundary is justified by a language conflict, invariant scope, or ownership, not by layering or deployment preference.
- The subdomain-to-context mapping is explicit and not assumed one-to-one.
- One team owns each context.
- No entity or aggregate crosses a context boundary; references use identities or published language.
- Cross-context invariants have an explicit consistency strategy.
- Each context states one dominant role (analysis, execution, or another archetype); no context silently plays two.
- Each edge declares its team relationship (partnership, upstream-downstream, free) before its pattern.
- The context map includes legacy and third-party systems, with the mapping pattern and power direction named on every edge.
- Translation and anticorruption-layer cost is budgeted, not implied.
- Legacy big-ball-of-mud systems are isolated; their model does not propagate into healthy contexts.
- Each context defines verification metrics or revisit triggers that would falsify the boundary, and its open assumptions.

## Repository conformance

- Bounded contexts live under `libs/contexts/` as the four sibling projects defined by the `domain-foundation` skill.
- Cross-context use goes through contracts or adapters; no context imports another context's internals.
- No database schema or table spans two contexts.

## Challenge

- Which boundary would change if the org chart changed? A boundary that tracks the org chart is accidental Conway, not domain design.
- Which core subdomain lacks a deep domain expert in its ownership?
- Which generic subdomain is being built with differentiating custom effort instead of standard patterns?
- Which context has a term with two meanings in its own code?
- Which cross-context invariant relies on a transaction that does not exist?
- Which context map edge has no chosen pattern and no owner of the translation?
- Which classification was drawn by one group alone, with no business-side differentiation judgment?
- Which context plays two archetypes at once, merging unrelated responsibilities?
- Which edge picked a pattern before declaring its team relationship?
- Which boundary has no metric or trigger that would falsify it?

Tie every finding to a violated criterion, invariant, or concrete cost such as duplicated rules, forced translations, or coupled deployments. Do not reject a split merely because another decomposition is fashionable.
