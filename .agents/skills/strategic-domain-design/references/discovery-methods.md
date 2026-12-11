# Discovery methods

Reference for strategic-domain-design Step 2. Depth only — the procedure is
the SKILL.md; this file explains how to elicit and what to write down.

## Interviewing and EventStorming

Work with the person who actually does the work, not only the person who owns
it. In a big-picture session the expert narrates what happens in the business
in the past tense; you write each event as a fact on a timeline with a concrete
instance ("on 2026-11-30, invoice 4471 was disputed"). Facts are evidence;
anything future or hypothetical is an assumption and is labelled as one.

Resist sliding into design detail (commands, aggregates, validation rules)
during big-picture work. If the conversation produces a design idea, park it
in the session report; the tactical skill revisits it inside an approved
context. Depth inversion is the most common way a strategic session produces
nothing strategic.

Pivotal events are the events the business cannot run without; they become the
timeline skeleton. Everything else hangs off them. At Step 7 a past pivotal
event leaves the report as a `pivotal-event` proposal (it becomes an artifact
only when the human promotes it); a projected one never does — it registers
as an assumption with a resolving checkpoint. When the expert cannot say
which events are pivotal, the outcome framing from Step 1 is too vague — go
back.

## Capability mapping

Write capabilities as verb+noun ("verify a provider", "rate usage", "issue a
session"). Group by value stream (the order in which value reaches the
customer). Capabilities are candidate subdomains, never final ones: they stay
in the session report and are not registered as artifacts. A capability list
that silently equals the current module list was probably copied from code,
not elicited.

## Language mining

For every noun the expert uses, ask: who else uses this word, and would they
mean the same thing? Record:

- homonyms — one term, different meanings in different areas (each meaning
  is evidence for a different context);
- synonyms — different terms for one concept (evidence for one context or a
  published language);
- disputed terms — nobody will sign the other side's definition (a hot spot).

Do not try to build one enterprise glossary. Scoping terms per context and
making translation explicit is the correct move; a unified glossary hides the
very conflicts that justify boundaries.

## Epistemic status

Every captured statement carries one of: fact (with instance and date),
assumption (explicit rationale), open question (hot spot, with owner). The
session report separates the three; the knowledge engine's proposal state is
the mechanism that keeps assumptions from becoming approved truth — an
assumption enters as a proposal whose summary says it is unverified, and only
a human can promote it.

## Session report shape

One page, sections in this order: outcome and decision at stake; stakeholders
and decision rights; pivotal events timeline; capability list; language
conflicts; facts / assumptions / open questions. The report lives in the
project's gitignored `tmp/` directory — no verbatim session record is
committed; the session survives only as artifacts, proposals and manifests.
It is input to the artifacts, not an artifact itself.
