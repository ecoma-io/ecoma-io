# Scenario methods

Reference for tactical-domain-design Step 2. Pick the lightest method that
produces the scenario set; do not run all four.

## Example mapping (rule-heavy slices)

Three columns — rule, example, question. One rule per row; examples are
concrete inputs and outcomes; questions become hot spots or new rules.
(Wynne's original uses four card colors — story, rule, example, question;
the three columns here are the working grid per rule, with the story level
lived by the scenario set as a whole.) Finishes when every rule has a green
example, a counter-example, and no open questions. Best when the context is
mostly business rules (entitlements, pricing, verification).

## Event modeling (flow-heavy slices)

Walk the command → event → read-model flow of one user journey end to end;
each hop gets its inputs and outputs as concrete data. Best when the context
is mostly a pipeline (metering, sessions issuing and consuming).

## Domain storytelling (actor-heavy slices)

Actors act on work objects; each activity is a candidate command and each
work-object change a candidate event. Number each sentence — numbering is
what surfaces sequence conflicts — and walk the as-is flow before any to-be
rearrangement. Best when actors with different
permissions touch the same flow (provider vs consumer vs staff).

## Scenario shape

Every scenario, whatever the method, is written as: actor, input (concrete),
expected outcome (concrete, observable), and the rule it exercises or
violates. A scenario that cannot name its rule is decoration; a rule with no
scenario that would catch its regression is unprotected. Counter-examples are
first-class: the rejected case with the exact domain error category is what
the verification artifact will assert later.

## From scenarios to artifacts

`scenario` artifacts carry summaries of actor/input/outcome and relations:
`exercises` to the use cases and commands they walk, `violates` to the
invariants they attempt to break. Scenarios are proposals like everything
else; the verification step (Step 8) anchors the accepted ones to real test
names, so a scenario without a test stays visible as unverified knowledge
instead of pretending certainty.
