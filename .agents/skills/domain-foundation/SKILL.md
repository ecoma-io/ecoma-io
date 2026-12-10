---
name: domain-foundation
description: 'Build or extend an Ecoma bounded context on the domain foundation: four layers (business, executor, infrastructure, application), rich domain model, semantic identities, logical CQRS and per-aggregate ports. USE WHEN adding an aggregate, value object, invariant, domain event, command, query, handler, adapter or composition root under libs/contexts/, or when deciding where a piece of behaviour belongs. EXAMPLES: add an invitation aggregate to a new context, add a query handler, extract an invariant, wire a new adapter, check why a layer import is rejected.'
---

# Domain foundation: build a bounded context

A bounded context lives under `libs/contexts/<context>/` as four sibling Nx
projects. The dependency direction is fixed by the type system, the Nx project
graph and the `@nx/enforce-module-boundaries` rule in `eslint.config.ts`:

| Layer          | Project                                                           | May depend on                      | Owns                                                                                                              |
| -------------- | ----------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Business       | `libs/contexts/<context>/business` (`layer:business`)             | business only                      | Aggregates, entities, value objects, invariants, domain events, domain services, specifications, repository ports |
| Executor       | `libs/contexts/<context>/executor` (`layer:executor`)             | business, executor                 | Commands, queries, handlers, use-case ports (clock, id generator, hasher, delivery, view reader, unit of work)    |
| Infrastructure | `libs/contexts/<context>/infrastructure` (`layer:infrastructure`) | business, executor, infrastructure | Port implementations: persistence, hashing, randomness, clock, delivery                                           |
| Application    | `libs/contexts/<context>/application` (`layer:application`)       | all four layers                    | Composition root: construct adapters, register handlers, return the wired module                                  |

Business must never import executor, infrastructure, application or the
knowledge engine. Executor must never import infrastructure or application.
Infrastructure must never import application. There is no fifth layer and no
shared "common" layer for domain code — shared generic building blocks live in
`libs/foundation/` and are imported, not copied.

## Step 1 — Place behaviour where the model owns it

Derive the aggregate, value objects, invariants, events, commands and ports from
the discovery session — the adversarial-analysis domain-analysis run routed
into `know/` proposals by the `knowledge-engine` skill (its Step 0 defines the
session and its artifacts) — before writing code. Do not invent domain
behaviour to fill a slice.

- Behaviour and invariants belong to the aggregate, value object or domain
  service that owns the state — never in a handler, adapter or service class.
  A handler loads the aggregate, invokes one domain method, persists and
  returns.
- Every state transition is a method on the domain object that returns
  `Result<T, DomainError>`. Do not add setters, public mutable fields, or
  anemic data bags with logic in the executor.
- Constructors do not return values; validate input in static factory methods
  that return `Result`, and keep a `throw` only for programming errors.
  Persistence reads use an explicit `static reconstitute(state, version)`.
- The aggregate version advances once per committed state mutation, through
  `advanceVersion()` — recording a domain event advances it as part of the
  mutation, and a mutation that emits no event must still advance the version,
  so optimistic concurrency sees every state change. Every recorded event
  corresponds to a real transition.
- Choose exactly one of: entity, value object, aggregate root, domain service,
  specification. Do not add base classes or inheritance beyond the kernels;
  there are no generic repositories and no generic "BaseAggregate".

## Step 2 — Give everything a stable semantic identity

- Domain objects that cross boundaries carry a semantic identity declared with
  `semanticId('<context>', '<kind>', '<name>')` from `@workspace/domain-model`.
  The kind and name are stable business language; they are not derived from the
  TypeScript class name, a database id or a source symbol.
- Commands, queries, events, ports and knowledge artifacts use the same
  `context:kind:name` format. A rename of the class must not rename the id.
- Aggregate instance ids use `DomainId<'<aggregate-name>'>` and are parsed at
  the trust boundary with `parseDomainId`; handlers never invent ids from raw
  strings without validation.

## Step 3 — Declare CQRS logically

- A command implements `Command` from `@workspace/use-case` and exposes
  `readonly kind = 'command' as const`; a query implements `Query` with
  `readonly kind = 'query' as const`. The handler generic is constrained
  (`CommandHandler<C extends Command, R>`), so a query cannot be passed to a
  command handler and vice versa — that is the Command/Query distinction, not
  a naming convention.
- Handlers return `Promise<Result<T>>` and live in the executor layer.
- Logical CQRS only: one database, one transaction. No bus, event bus, event
  sourcing, read-model projection, async messaging or microservice is required
  or implied. Call the handler directly from the application layer.
- Write handlers own a transaction through `UnitOfWork.withTransaction`: a
  failed `Result` rolls back every write of that transaction and a thrown
  error rolls back and propagates — a failed business outcome never leaves
  partial writes behind.
- Repository saves carry the aggregate version the handler loaded
  (`save(aggregate, expectedVersion)`); an adapter rejects a stale write with a
  `conflict` `Result` instead of overwriting a concurrent change, never with a
  thrown error, so the handler can surface or retry it.
- The in-memory `createInMemoryUnitOfWork` from `@workspace/use-case` is a
  single-store journal: writes go through its `store` inside one active
  transaction, overlapping transactions are rejected, a successful `Result`
  commits the journal, and a failed `Result` or a thrown error discards it.
  Production adapters must map `withTransaction` to a real database
  transaction with the same single-active-transaction and rollback contract.

## Step 4 — Ports and adapters

- Declare each port next to its owner: repository ports in the business layer
  (one per aggregate, not a generic repository), use-case ports in the executor
  layer.
- Implement ports in the infrastructure layer. Adapters must be pure
  translations: no business decisions, no validation that belongs to a value
  object.
- Wire everything in the application layer's composition root
  (`create<Context>Module`). No other layer constructs adapters.

## Step 5 — Test at the right tier

- Unit tests isolate one production source file and replace everything outside
  it with controlled doubles; no real I/O. They sit next to the file
  (`foo.test.ts` beside `foo.ts`).
- Integration tests exercise two or more production files of one project, or
  real isolated infrastructure. They live in the project's `tests/` directory.
- E2E tests drive two or more projects' real runtime through public entry
  points and live under `e2e/`.
- Every invariant gets a regression test that reproduces the failure. Test
  titles describe behaviour, never phases, issues or authors.
- Rust unit tests, when a Rust project is added, live in a sibling
  `foo_test.rs` and are declared with `#[cfg(test)] #[path = "foo_test.rs"]
mod tests;` — never inline in production files.

## Step 6 — Verify

From the workspace root, run the inferred targets per project and then the
affected set:

```bash
pnpm exec nx run-many -t lint,test,typecheck -p <context>-business <context>-executor <context>-infrastructure <context>-application
pnpm exec nx affected -t lint,test,typecheck --base=main
```

Read resolved targets with `nx show project <name> --json` — do not inspect
`project.json` to discover targets, most are inferred by `tools/plugins/nx`.

## Step 7 — Record the knowledge you built

Route what this context now owns — aggregates, invariants, events, commands,
queries, ports — into the knowledge engine as `know/` proposals via the
`knowledge-engine` skill (Step 2, `know propose`), and link the declaring
source symbols. Knowledge points at the code you just wrote; it is proposed,
never auto-approved.

## Hard rules

- No inheritance hierarchy, no base aggregate/repository/entity classes beyond
  the kernels, no generic repository.
- No business code in the executor, infrastructure or application layers.
- No discretionary code comments; make the code say it. Comments are Vietnamese
  and only where a diagnostic suppression is justified.
- Do not add a dependency for something the standard library or an existing
  helper already does; do not modify unrelated projects.
- Do not make the business layer depend on the knowledge engine; knowledge
  artifacts point at the code, never the reverse.
