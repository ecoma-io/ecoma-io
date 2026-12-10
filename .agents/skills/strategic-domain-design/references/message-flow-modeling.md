# Message flow modeling

Reference for strategic-domain-design Step 6. Use it when the direction of a
proposed edge ("who serves whom?") or the choice of pattern is not settled by
the Step 2 evidence — typically for landscapes with many contexts. Skip it
for a two- or three-context engagement; the pattern is usually obvious there.
Method source: ddd-crew domain message flow modelling.

## Procedure

1. Pick one business scenario that crosses the contested boundary, end to
   end, and walk it left to right: actor → context/system → context/system,
   writing each hop as a message — command (imperative, "Register Provider"),
   event (past tense, "Provider Registered"), or query ("read").
2. Keep 5–9 messages per flow. A flow that needs more is several scenarios;
   split it. A hop you cannot name is an open question, not a placeholder.
3. For each message ask: which context originates it, which consumes it, who
   translates, and what breaks downstream if the sender changes its shape
   without notice.
4. Read the flow against the candidate edge: the originator of the dominant
   command flow is the upstream; on a query-only flow the context that
   answers the query is the upstream; a context that only reads is a conformist
   candidate; a context that must translate every message into its own
   language is an anticorruption-layer candidate; mutual, simultaneous
   change on both ends is a partnership candidate.

## Where the output goes

The flow inventory stays in the session report — it is discovery evidence,
not an artifact. What enters `know/` is the decision it justifies: the
`context-relationship` artifact with the pattern the flow evidence selected,
the `upstream-of` edge direction it settles, and `term` artifacts for the
message vocabulary the two contexts share. The message list also hands
tactical-domain-design a ready-made scenario and command/event inventory for
the downstream context — record it in the session report so the tactical
engagement can pick it up without redoing the walk.
