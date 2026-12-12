export type {
  AppendConsentArtifactCommand,
  ExpireConsentArtifactsCommand,
  ShredSubjectKeyCommand,
} from './commands.ts';
export type {
  ConsentArtifactStatement,
  ConsentArtifactView,
  ConsentArtifactsBySubjectQuery,
} from './queries.ts';
export type {
  BoundaryErrorCode,
  LegalHoldPort,
  SubjectAccessPort,
  SubjectClosurePort,
  SubjectKeyPort,
} from './ports.ts';
export { boundaryError } from './ports.ts';
export type {
  AppendResult,
  ConsentHandlerDeps,
  ExpiryResult,
  ShredResult,
} from './consent-handlers.ts';
export {
  createAppendConsentArtifactHandler,
  createExpireConsentArtifactsHandler,
  createShredSubjectKeyHandler,
} from './consent-handlers.ts';
export type { QueryHandlerDeps } from './query-handlers.ts';
export { createConsentArtifactsBySubjectHandler } from './query-handlers.ts';
export { transact, type TransactionStep } from './transaction.ts';
