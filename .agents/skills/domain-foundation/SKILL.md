---
name: domain-foundation
description: 'Build or extend an Ecoma bounded context on the domain foundation: three layers (business, executor, infrastructure), rich domain model, semantic identities, logical CQRS and per-aggregate ports; the application composition root lives in the deploying service. USE WHEN adding an aggregate, value object, invariant, domain event, command, query, handler or adapter under libs/contexts/, or when deciding where a piece of behaviour belongs. EXAMPLES: add an invitation aggregate to a new context, add a query handler, extract an invariant, wire a new adapter, check why a layer import is rejected.'
---

# Domain foundation: build a bounded context

This skill owns the implementation conventions for a bounded context. Other
skills (notably `tactical-domain-design`) restate them only as pointers; when
prose disagrees, this file is normative for implementation questions.

A bounded context lives under `libs/contexts/<context>/` as three sibling Nx
projects. The `application` layer is NOT part of the context: the composition
root lives in the deploying service under `apps/services`, and one service
may compose several contexts into one deployable unit. The dependency
direction is fixed by the type system, the Nx project graph and the
`@nx/enforce-module-boundaries` rule in `eslint.config.ts`:

| Layer          | Project                                                           | May depend on                      | Owns                                                                                                                                                                    |
| -------------- | ----------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Business       | `libs/contexts/<context>/business` (`layer:business`)             | business only                      | Aggregates, entities, value objects, invariants, domain events, domain services, specifications, repository ports                                                       |
| Executor       | `libs/contexts/<context>/executor` (`layer:executor`)             | business, executor                 | Commands, queries, handlers, use-case ports (hasher, delivery, view reader; clock, id generator and unit of work come from the `@workspace/executor-primitives` kernel) |
| Infrastructure | `libs/contexts/<context>/infrastructure` (`layer:infrastructure`) | business, executor, infrastructure | Port implementations: persistence, hashing, randomness, clock, delivery                                                                                                 |

Business must never import executor, infrastructure or the knowledge engine.
Executor must never import infrastructure. There is no fourth layer inside the
context and no shared "common" layer for domain code — shared generic building
blocks live in `libs/foundation/` and are imported, not copied.

## Step 1 — Place behaviour where the model owns it

Entry condition: an approved tactical design — the context's aggregate,
invariant, scenario, command, query and use-case artifacts approved at
`tactical-domain-design`'s final model checkpoint. The tactical workflow
registers knowledge in its last step, so those artifacts may still be
proposals while you implement; do not wait for promotion. Implement those
artifacts; do not re-derive behaviour from a raw discovery session, and do
not invent domain behaviour to fill a slice. For a greenfield slice with no
tactical baseline, run `tactical-domain-design` first: coding before the
invariants are approved is how foundation code drifts from the model.

- Behaviour and invariants belong to the aggregate, value object or domain
  service that owns the state — never in a handler, adapter or service class.
  A handler loads the aggregate, invokes one domain method, persists and
  returns.
- Every state transition is a method on the domain object that returns
  `Result<T, DomainError>`. Do not add setters, public mutable fields, or
  anemic data bags with logic in the executor.
- Constructors do not return values; validate input in static factory methods
  that return `Result`, and keep a `throw` only for programming errors —
  `DomainIntegrityError` from `@workspace/business-primitives` is the
  designated type for them. Persistence reads use an explicit `static
reconstitute(state, version)`.
- The aggregate version advances once per committed state mutation, through
  `advanceVersion()` — recording a domain event advances it as part of the
  mutation, and a mutation that emits no event must still advance the version,
  so optimistic concurrency sees every state change. The advance happens in
  memory at mutation time, so a rolled-back transaction must end with the
  in-memory instance discarded — never retry a `conflict` with a reused
  instance. Every recorded event corresponds to a real transition.
- Events are recorded with `record(name, payload, stamp)`: `name` is the
  event's semantic id, and the stamp (`eventId`, `occurredAt`) comes from
  the kernel ports `EventIdGenerator`
  and `Clock`. After the transaction commits, the handler drains recorded
  events with `pullDomainEvents()` and hands them to a
  `DomainEventDispatcher`. Dispatch is a post-commit side effect wired at the
  service composition root; the logical-CQRS rule bans an event bus for
  command routing, not this in-process dispatch of recorded events.
- Event payloads and value-object props are plain data: the kernels
  deep-clone and freeze them, and `clonePlainData` rejects functions,
  cycles and class instances (including `Map`). Reconstituted state and
  stored rows obey the same constraint.
- Choose exactly one of: entity, value object, aggregate root, domain service,
  specification. Do not add base classes or inheritance beyond the kernels;
  there are no generic repositories and no generic "BaseAggregate".

## Step 2 — Give everything a stable semantic identity

- Domain objects that cross boundaries carry a semantic identity declared with
  `semanticId('<context>', '<kind>', '<name>')` from
  `@workspace/business-primitives`.
  The kind and name are stable business language; they are not derived from the
  TypeScript class name, a database id or a source symbol.
- Commands, queries, events, ports and knowledge artifacts use the same
  `context:kind:name` format. A rename of the class must not rename the id.
  The kind vocabulary is the closed `semanticIdKinds` union — a concept that
  fits no kind is not a knowledge artifact; do not invent kinds.
- Aggregate instance ids use `DomainId<'<aggregate-name>'>`, are minted with
  `domainId('<aggregate-name>', '<value>')` and parsed at the trust boundary
  with `parseDomainId`; handlers never invent ids from raw strings without
  validation.

## Step 3 — Declare CQRS logically

- A command implements `Command` from `@workspace/executor-primitives` and
  exposes `readonly kind = 'command' as const`; a query implements `Query`
  with `readonly kind = 'query' as const`. The handler generic is constrained
  (`CommandHandler<C extends Command, R>`), so a query cannot be passed to a
  command handler and vice versa — that is the Command/Query distinction, not
  a naming convention.
- Handlers return `Promise<Result<T>>` and live in the executor layer.
- Logical CQRS only: one database, one transaction. No bus, event bus, event
  sourcing, read-model projection, async messaging or microservice is required
  or implied. Call the handler from the service composition root; context
  tests call it directly.
- Write handlers own a transaction through `UnitOfWork.withTransaction`: a
  failed `Result` rolls back every write of that transaction and a thrown
  error rolls back and propagates — a failed business outcome never leaves
  partial writes behind.
- Repository ports are per-aggregate in the business layer and follow the
  convention `save(aggregate, expectedVersion)`: an adapter rejects a stale
  write with a `conflict` `Result` instead of overwriting a concurrent
  change, never with a thrown error, so the handler can surface or retry it.
  The foundation provides no base class — every context implements this.
- The in-memory `createInMemoryUnitOfWork` from
  `@workspace/executor-primitives` is a single-store journal: writes go
  through its `store` inside one active transaction, overlapping transactions
  are rejected, a successful `Result` commits the journal, and a failed
  `Result` or a thrown error discards it. The journal records references,
  not snapshots — treat store values as immutable plain data, because an
  in-place mutation of a fetched object survives a rollback. Production
  adapters must map `withTransaction` to a real database transaction with the
  same single-active-transaction and rollback contract.

## Step 4 — Ports and adapters

- Declare each port next to its owner: repository ports in the business layer
  (one per aggregate, not a generic repository), use-case ports in the
  executor layer.
- Implement ports in the infrastructure layer. Adapters must be pure
  translations: no business decisions, no validation that belongs to a value
  object.
- Composition and wiring live outside the context, in the deploying service's
  application layer under `apps/services` (one service may compose several
  contexts). No layer inside the context constructs adapters; context tests
  construct adapters directly.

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
pnpm exec nx run-many -t lint,test,typecheck -p <context>-business <context>-executor <context>-infrastructure
pnpm exec nx affected -t lint,test,typecheck --base=main
```

Read resolved targets with `nx show project <name> --json` — do not inspect
`project.json` to discover targets, most are inferred by `tools/plugins/nx`.

## Step 7 — Record the knowledge you built

Route what this context now owns — aggregates, invariants, events, commands,
queries, ports — into the knowledge engine as `know/` proposals via the
`knowledge-engine` skill (Step 2, `know propose`), and link the declaring
source symbols after promotion — `link` requires canonical artifacts, a
proposal cannot be linked. Knowledge points at the code you just wrote; it
is proposed, never auto-approved.

## Hard rules

- No inheritance hierarchy, no base aggregate/repository/entity classes beyond
  the kernels, no generic repository.
- No business code in the executor or infrastructure layers.
- No discretionary code comments; make the code say it. Comments are Vietnamese
  and only where a diagnostic suppression is justified.
- Do not add a dependency for something the standard library or an existing
  helper already does; do not modify unrelated projects.
- Do not make the business layer depend on the knowledge engine; knowledge
  artifacts point at the code, never the reverse.
