# Aggregate design

Reference for tactical-domain-design Step 4 and the Step 7 probe battery.

## Vernon's four rules

1. Protect a single invariant chain: one aggregate enforces one set of
   transactional invariants; everything else references it by identity.
2. Keep the aggregate small — one root entity, its value objects, and
   semantic ids pointing at other aggregates. Small graphs make transaction
   scope obvious.
3. Reference other aggregates by id, never by navigation; if a behavior
   needs another aggregate's data to decide, the decision is a domain
   service, a pre-commit port, or the boundary is wrong.
4. Commit one aggregate per transaction; cross-aggregate rules are eventual
   with detection, by design and not by accident. The single sanctioned
   exception is the same-context atomic transfer (consistency ladder below).

## Size tests

- Rewind test: can one person explain every invariant the aggregate guards
  in one breath? If not, split.
- Lock test: two teams frequently needing the same instance at once signals
  a hotspot; split by business axis.
- Time test: parts with different retention or expiry belong in different
  aggregates (challenge vs session vs profile).
- Summary test: a one-sentence purpose that needs "and" is several
  aggregates.

## Lifecycle modeling

Model only the states the business names in scenarios. Every `transitions`
entry must use declared `states` (the schema enforces it). Flags that never
appear in a scenario are not states. States that appear in scenarios but not
in the model are missing behavior. A transition that fires on elapsed time
(a deadline, a holding period) is modeled like any other transition: a timer
policy (an external scheduler) issues the command, and the aggregate
re-checks the deadline condition inside its own transaction — the scheduler
never mutates state directly, and a probe covers the time-fired transition
with a controlled clock.

## Consistency ladder (from Step 3)

Choose the first rung that works, in order: (1) change the boundary so the
invariant fits one aggregate; (2) pre-commit port check (synchronous adapter
call inside the use case); (3) database constraint as a backstop; (4)
eventual with detection — only for rules where temporary violation is
business-tolerable, and then `detection` says exactly what finds the
violation and what repairs it. A pre-commit check that reads another
aggregate's state is race-unsafe on its own (read then write leaves a
check-then-act window): when rung 2 crosses an aggregate boundary, rung 3 is
not optional — the database constraint is the guarantee, the port check is
only the friendly error message.

Named exception — atomic transfer: when the rule conserves a quantity across
two aggregate roots of the same context (debit one root, credit another, one
transaction), the sanctioned design is a domain service executing that
transaction with a database constraint on each root, plus a conservation
probe (the debited and credited amounts always match). This is a transfer,
not a general cross-aggregate rule; everywhere else one-aggregate-per-
transaction and eventual-with-detection still hold.

## Probe battery (Step 7)

Run each probe against code and artifacts; record the disposition:

1. Replay: the same command twice — second attempt fails or is idempotent
   by business rule, not by accident.
2. Concurrency: two simultaneous mutations of one instance — one wins, the
   other sees a version conflict; no invariant depends on ordering luck.
3. Expired input: a valid-but-stale input (expired challenge, revoked
   entitlement) is rejected by the invariant, not by a later layer.
4. Leakage: no invariant needs another aggregate's internals to decide.
5. Lifecycle orphans: every declared transition is reachable from a
   scenario; every scenario state is declared.
6. Orphan commands: every command is targeted by a use case and exercised
   by a scenario; every scenario is exercisable.
7. Untested invariants: every invariant artifact is reachable from a
   verification artifact; `know impact --artifact <invariant>` never reports
   must-reverify silence.
8. Orphan policies: every `reacts-to` event exists and is emitted by the
   aggregate named in the chain; every `issues` command has a use case and a
   target aggregate. A policy whose event is never emitted is dead knowledge.
   A chain whose producing event belongs to another context is satisfied by
   the event contract artifact: the producer's `domain-event` artifact (its
   published contract) is registered so the graph resolves, while the
   producer aggregate's own tactical design may still be pending — the probe
   verifies the contract artifact and the owning `context-relationship`
   declaration, not the undesigned emitter, and the session report records
   the producer as designed-later.

## Domain events

Events record committed facts: past tense, payload of plain data, stamped
with aggregate id and the version returned by `advanceVersion()`. One
version advance per committed mutation — retries and rejections advance
nothing. Event names are `context:domain-event:<kebab>` semantic ids.
