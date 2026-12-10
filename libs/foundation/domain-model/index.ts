export { AggregateRoot } from './src/aggregate-root.ts';
export type {
  DomainEvent,
  DomainEventPayload,
  DomainEventSpec,
  DomainEventStamp,
} from './src/domain-event.ts';
export { domainEvent } from './src/domain-event.ts';
export type { DomainId } from './src/domain-id.ts';
export { domainId, parseDomainId } from './src/domain-id.ts';
export type { DomainError, DomainErrorCategory } from './src/domain-error.ts';
export { DomainIntegrityError, domainError } from './src/domain-error.ts';
export { Entity } from './src/entity.ts';
export type { PlainData } from './src/plain-data.ts';
export {
  clonePlainData,
  freezePlainData,
  plainDataEqual,
} from './src/plain-data.ts';
export type { Failure, Result, Success } from './src/result.ts';
export { err, isErr, isOk, ok, unwrap, unwrapErr } from './src/result.ts';
export type {
  SemanticId,
  SemanticIdKind,
  SemanticIdParts,
} from './src/semantic-id.ts';
export {
  isSemanticId,
  parseSemanticId,
  semanticId,
  semanticIdKinds,
} from './src/semantic-id.ts';
export type { Specification } from './src/specification.ts';
export { and, not, or, specification } from './src/specification.ts';
export type { ValueObjectProps } from './src/value-object.ts';
export { ValueObject } from './src/value-object.ts';
