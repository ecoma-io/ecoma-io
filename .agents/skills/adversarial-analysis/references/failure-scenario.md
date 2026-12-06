# Failure scenario analysis

Use when stress-testing a proposal, design, or decision before acceptance.

- Premortem: assume the direction was adopted and later failed visibly. Generate the concrete failure story, then work back to the earliest detectable cause.
- For each failure story: what was the first observable signal, and who would have seen it?
- What-if: change one boundary condition at a time — tenfold load, zero load, a hundredfold data, one dependency gone, one operator absent, clock skewed, budget halved.
- Which failure is silent: technically succeeding while failing the actual goal?
- High impact, low probability: name the event that would make this look naive in a year, and its tripwire signal.
- Inversion: design the subtlest way to guarantee failure without anyone noticing, then check whether the proposal already permits it.
- Second order: how do affected actors adapt to protect their incentives, and does that adaptation defeat the intent — perverse compliance, metric gaming, shadow processes?
- What does this proposal make harder to do later, and who inherits that cost?
- Rehearse one failure path end to end: entry, propagation, durable state left behind, detection, recovery.

Distinguish "cannot happen" (evidenced) from "has not happened yet" (unproven). A failure scenario is material when its consequence crosses the decision boundary, not when it is merely vivid.

Output: ranked failure stories with first signal, detection owner, and the cheapest test that would disprove each.
