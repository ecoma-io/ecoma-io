# Classification procedure

Reference for strategic-domain-design Step 4. The four questions are asked in
order; the first "yes" settles the tier, and the evidence for each answer is
written into the `classification` spec of the `subdomain` artifact.

## The four questions

1. **Substitutability → generic.** Could an off-the-shelf product or open
   source replace this slice without harming our competitive position?
   Identity via OIDC providers, invoicing via payment platforms, tax via tax
   engines. Substitutable means generic, however complex it is.
2. **Differentiation → not core.** If a competitor did exactly this better
   tomorrow, do we lose customers or margin? "No" settles supporting at best.
   Differentiation is about the market noticing, not about effort spent —
   and it is judged on current advantage. A genesis-stage bet with a
   credible potential advantage is recorded as such in the evidence, not
   filed as non-core. The test is market impact, not secrecy: advantage may
   live in combination and execution even when every individual rule is
   copyable — do not demand an uncopyable rule as proof of core, and do not
   treat copyability as proof of supporting.
3. **Volatility + specificity → core signal.** Does this change frequently in
   ways specific to our business? High volatility plus high specificity is
   the core signature. Complexity alone is not: a complicated password policy
   is generic; two-sided marketplace matching can be core.
4. **Investment reality → calibration check.** Where do the best people and
   the actual roadmap go? When the answer contradicts the tier, that
   contradiction is a finding to raise at the checkpoint, not a footnote.

Tier ranks modeling effort and priority; it is not a sourcing decision. A
generic slice may still be built in-house — with established, standard
patterns — when control, integration or the legal form requires it; what
generic rules out is spending scarce design effort differentiating it, not
its existence. Supporting and generic receive less technical investment and
lower priority than core. Build-vs-buy remains a separate decision with
separate evidence.

## Evidence axes

The `classification.evidence` field is one string: make it carry all three
axes, in one or two sentences each.

1. **Business-model role** — revenue generator, engagement creator, or
   compliance enforcer (bounded-context canvas vocabulary).
2. **Evolution stage** (after Wardley) — genesis, custom-built, product, or
   commodity. Evolution is the reclassification driver: a subdomain moving
   from custom-built to product/commodity is the trigger for the
   `replaces`-edge reclassification, not a surprise.
3. **Assessment ownership** — differentiation judgments come from the
   business side, complexity judgments from engineering. When both come
   from one group, say so in the evidence; the vector is then a mirror, not
   a conversation.

## Failure modes

- **Complexity is not core.** Agents are especially prone to this because
  code complexity is measurable while differentiation is not.
- **Everything is core.** Classification done politically inflates core;
  distillation exists to force scarcity. Present the whole vector at once so
  the drift is visible, and treat >~40% core as presumptively miscalibrated.
- **Supporting mistaken for core** inflates staffing and blocks sourcing
  decisions; **reading the tier as a sourcing decision** wastes time arguing
  build-vs-buy inside classification — tier only ranks modeling effort and
  priority; a generic slice can legitimately be built in-house with
  standard patterns. Both mistakes come from missing per-answer evidence.
- **Silent reclassification.** Tiers change; the mechanism is a new
  `subdomain` artifact with a `replaces` edge to the old one — the old tier
  and its evidence stay queryable in the supersession chain.

## Granularity

Set granularity once per engagement at the checkpoint and record it in the
session report: capability-level slices fragment classification and reproduce
the one-to-one fallacy; value-stream-level slices blur investment decisions.
Value streams with distinct economics are the usual sweet spot.

## Reading of Ecoma's areas (worked calibration, not a decision)

- Identity/SSO: strong generic signals (mature OIDC substitutes); becomes
  core only if marketplace-federated identity differentiates — a genuine
  open question for the expert, not a default.
- Provider marketplace: strongest core candidate (two-sided matching,
  verification, network effects; volatile and business-specific).
- Consumer usage/billing: internally split — metering is supporting/generic
  (buyable pipelines), pricing and packaging is core-adjacent, invoicing and
  payments are generic; money-movement invariants are mandatory regardless of
  tier.
- Internal ERP: supporting at best, consumed through an anticorruption
  layer; separate-ways posture toward its internals.
