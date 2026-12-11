---
name: service-design
description: 'Run the Ecoma service design workflow: consume the approved strategic baseline, decide which bounded contexts compose into each deployment unit, set the integration seams between composed contexts, and hand service knowledge to the knowledge engine. USE WHEN designing apps/services deployment units, deciding which bounded contexts one service composes, choosing in-process versus network seams between composed contexts, or registering service artifacts and composes relations. EXAMPLES: split the platform into services for the first time, decide whether identity and session ship in one service, record why settlement composes ledger and payment, decide whether balance-management and settlement cross a network seam, map a composition root to its service artifact.'
---

# Service design lifecycle

Service design decides deployment units: which bounded contexts each
deploying service under `apps/services` composes, and which composed context
boundaries are crossed in-process versus over the network. It consumes the
approved strategic baseline — subdomain tiers, the `upstream-of` map,
context relationships — as one input, plus deployment evidence the domain
map cannot supply: deployment constraints, team ownership reality, operating
cost. It never redraws a context boundary to fit a deployment, never writes
`know/` files by hand, and never approves anything.

Non-goals: this skill does not classify subdomains or design context
boundaries (use strategic-domain-design), does not model aggregates or
CQRS surfaces (use tactical-domain-design), does not pick infrastructure
instances, sizing or deployment tooling (that belongs to IaC and the deploy
strategy — it records which infrastructure mechanisms a service requires,
not how they are provisioned), and does not generate code.

## Workflow

1. Frame the engagement: inventory candidate services and the deployment
   constraints that bound them (target count, operating model, team
   structure). Resolve `ownership: unassigned` findings on composed contexts
   here when the team structure becomes known — service design is the first
   engagement where deployment-side ownership evidence exists.
2. Compose: for each candidate service, choose the bounded contexts it
   composes. Use the strategic map as evidence, not as the decision: a core
   subdomain argues for dedicated ownership, `shared-kernel` and
   `partnership` patterns argue for co-location, `customer-supplier` and
   `anticorruption-layer` tolerate network seams, and an `upstream-of` edge
   between two composed contexts predicts an in-process seam. Where the
   domain map and deployment evidence disagree, deployment evidence wins and
   the disagreement is recorded — a boundary that must be split across
   services is a strategic finding to escalate, never a silent service split.
3. Decide the seams: for every context pair the same service composes that
   has a context-relationship edge, decide in-process versus network, and
   for every service-to-service dependency decide whether it is a network
   seam and over which transport (`tcp`, `http`, `service-binding`,
   `queue`). Record the seam map in the composition decision (Step 4); a
   network seam becomes a `reaches` relation in Step 5. The context
   relationship keeps carrying contract semantics; service design does not
   rewrite it.
4. Register the decision: author one `architecture-decision` under `ecoma`
   per service (or per composition round) with `decision`, `decidedBy`,
   `decidedAt`, `alternatives` each with `whyNot`, and `acceptedRisks` —
   including the seams from Step 3 and what degradation an unavailability of
   the service implies for each composed context.
5. Register through the knowledge engine: draft one `service` artifact per
   deployment unit — `ecoma:service:<name>`, `kind: service`, context
   `ecoma`, `service.ownership` (`unassigned` allowed and itself a finding
   to resolve), `service.runtime` (`workers`, `on-prem` or `any`),
   relations `composes` to every composed
   `<context>:bounded-context:<context>` id, `reaches` with `via` to every
   peer service behind a network seam, and `requires` to every
   infrastructure mechanism the service depends on — one
   `ecoma:infrastructure:<mechanism>` artifact per mechanism (postgresql,
   pgbouncer, hyperdrive, r2, openobserve, cf-queues, cf-cron,
   docker-schedule) with `infrastructure.capability` naming what it
   provides. Register drafts with `know
propose` and relations with `know link-relation`; when
   `apps/services/<name>` code exists, `know link` the composition-root
   declaration so reconcile, impact and the baseline gate cover it.
6. Verify: `know validate`, `know graph`, `know inspect <service-id>`; close
   on the completion criteria.

## Completion criteria

1. `know validate` exits 0; `know graph` resolves every relation.
2. Every service artifact composes at least one bounded context; a service
   composing nothing is not a deployment unit.
3. Every service declares `runtime`; every network seam is a `reaches`
   relation with a declared transport; every infrastructure dependency is a
   `requires` relation to a mechanism artifact with a capability.
4. Every composition is covered by an architecture decision with recorded
   alternatives and accepted risks, including the seam map.
5. Every composed context either keeps its ownership or leaves it
   `unassigned` as a recorded finding to resolve at the next checkpoint.
6. `know baseline verify --adopted` exits 0, or the drift is explained by an
   approved change and a new baseline was created and adopted.

## Hard rules

- Never turn a context boundary into a deployment boundary — the rule is
  owned by strategic-domain-design; a wrong boundary escalates back to a
  strategic engagement, never a service split that hides it.
- Never derive a composition from domain evidence alone: composition needs
  deployment evidence too — that is what the owner's "services are a
  separate decision with separate evidence" rule means here.
- Never auto-approve: proposals only; promotion and adoption are human acts.
- Never write `know/` canonical files by hand — proposals through the CLI.
- Do not weaken a check to make a session pass.

## Handoff

Service design runs on an approved strategic baseline and produces the
composition baseline that `apps/services` implementation follows; the
per-context model work stays owned by tactical-domain-design, and the
knowledge enters the same baselines and CI gates as domain knowledge.
