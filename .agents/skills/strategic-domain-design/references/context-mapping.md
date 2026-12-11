# Boundary tests and context mapping

Reference for strategic-domain-design Steps 5–6.

## Four-axis boundary test

Test every candidate boundary on:

1. **Ownership/authority** — who may change the concept? Two owners mean two
   contexts, regardless of shared data.
2. **Consistency** — what must change transactionally together? Different
   consistency models (append-heavy metering vs strict money movement) are
   different contexts even inside one subdomain.
3. **Lifecycle** — what is created and retired together? Different retention
   (usage records expire, invoices are kept legally) pushes boundaries apart.
4. **Policy/behavior** — where do the same inputs get different treatment?

A boundary that fails all four axes is not a boundary; it is a module split.

## Boundary anti-patterns

- Technical contexts (`shared`, `common`, `core`, `utils`): no business
  language of their own, owned by no expert, and they accumulate the highest
  coupling in the system. Cross-cutting needs are ports and foundation
  libraries, not contexts.
- One aggregate per "context": a split-obsessed boundary; merge it back.
- A summary that needs "and", "as well as", or a slash in the name: usually
  several models in one box.
- Team-invisible boundary: if no existing or plannable team could own it,
  Conway's law wins; record who would own it even in a modular monolith.

## Subdomain ≠ bounded context

Both directions occur and both are legitimate:

- One subdomain, several contexts — "billing" splits into metering, rating
  and invoicing contexts because the language (usage record vs rated charge
  vs invoice line) and consistency (append-heavy vs strict) differ.
- One context spanning several subdomains — a foreign legacy system is one
  context from your landscape's perspective no matter how many of your
  subdomains it touches; consume it through an anticorruption layer.

Name check: a bounded context never reuses its realizing subdomain's name or
slug. A candidate whose only axis content is the slice's own evidence is the
slice's name masquerading as a model — reject it before registration, because
a mistaken proposal must then be retracted by hand.

## Pattern selection

| Pattern                                | When                                                 | Cost when misapplied                                             |
| -------------------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------- |
| customer-supplier                      | Internal seam, upstream negotiates with downstream   | Upstream ignores downstream needs                                |
| open-host-service + published-language | Many consumers of one upstream                       | Without the language, every consumer re-derives semantics        |
| conformist                             | Downstream tolerates upstream's model as-is          | Cheap now, expensive when downstream must model its own concepts |
| anticorruption-layer                   | Foreign model, own model matters                     | Becomes a permanent crutch — translation cost is recurring       |
| shared-kernel                          | Budgeted exception with a named inventory            | Kernel creep; every change becomes cross-team                    |
| partnership                            | Two contexts change together, no clear supplier      | Unmanaged, deadlines slip together                               |
| separate-ways                          | Non-integration on purpose                           | Silently violated later if not recorded                          |
| big-ball-of-mud                        | Legacy or acquired mess consumed without modeling it | Containment decays — sprawl reaches other contexts unwatched     |

Rules of thumb: open host service without a published language is a
half-pattern; shared kernel without a named inventory is unbounded; separate
ways is a decision to record, not an omission; `big-ball-of-mud` is the
containment decision for a mess you consume but refuse to model — every
consuming edge is the sprawl alarm; relationships evolve
(conformist → anticorruption-layer when the downstream starts caring;
customer-supplier → conformist when the upstream stops negotiating), so the
map gets reviewed on a cadence and at every roadmap shift. A context that is
merged, dissolved or renamed re-opens the map around it: every edge and term
touching that context is re-derived explicitly, a dropped edge is a recorded
decision (never an omission), and a restructure that happens after the
adversarial review re-opens the review for the affected surface.

## Recordkeeping

One `context-relationship` artifact per exchanging pair, owned by the
downstream context, with the `relationship` spec (`pattern`, optional
`contractOwner`, `translation`, `coordination`) and `upstream-of` relations
between the two bounded contexts. The registration unit stays the evidenced
pair even for platform-wide fan-outs: identity or audit reaching every
context registers one artifact per consumption pair with evidence, not one
per context on the map. Where no per-pair evidence exists, one
representative artifact owned by the hub may stand in — it then carries no
`upstream-of` edges, and it declares that loss in its `coordination` field,
because impact analysis over `upstream-of` cannot see a representative. A
separate-ways pair exchanges nothing but still gets an artifact (owned by
either side, `pattern: separate-ways`) so the non-integration decision
survives into the baseline; before the map checkpoint, every context has at
least one relationship artifact — exchange or separate-ways. `pattern` is
single-valued: when an edge
combines a team relationship (customer-supplier, partnership) with a
contract posture (open host service), record the contract posture as the
pattern and the team relationship plus the review cadence in `coordination`.
`published-language` stands alone as the pattern only when the contract is
published but no host serves it (no `contractOwner`); when an open host
service exists, record `open-host-service` as the pattern and the published
language in `translation`. The published language of an open host service is
the upstream's `term` set — without a shared term set the pattern is a
half-pattern; register the terms or record the risk in `coordination`.
Translation code is mapped onto the relationship artifact via source
mappings, so upstream drift flags the translator through impact analysis.
Wire the language instead of naming it: `references` relations from the
relationship artifact to the upstream `term` artifacts make a term change
flag the consuming edge, and once an automated contract suite covers an
edge, a `verification` artifact with a `verifies` relation to the
relationship (vitest runner, sealed evidence) makes upstream drift demand
re-verification of the contract.

Team ownership has two homes: the owning team goes in the bounded-context
`boundedContext.ownership` spec field (`unassigned` is a valid value and is
itself a finding), and the Team Topologies interaction mode of each edge
goes in the relationship's `coordination` field. Team evidence that lives
only in the session report never reaches the baseline.
