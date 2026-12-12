export type {
  AppendAuditRecordCommand,
  CryptoShredSubjectCommand,
  ExpireSealedSegmentCommand,
  SealChainSegmentCommand,
  VerifyAuditChainCommand,
} from './commands.ts';
export type {
  AnchorPort,
  AuditAccessPort,
  Hasher,
  LegalHoldPort,
  SubjectKeyPort,
} from './ports.ts';
export { boundaryError, type BoundaryErrorCode } from './ports.ts';
export {
  appendAuditRecord,
  createAppendAuditRecordHandler,
  createCryptoShredSubjectHandler,
  createExpireSealedSegmentHandler,
  createSealChainSegmentHandler,
  createVerifyAuditChainHandler,
  type AppendCoreInput,
  type AppendCoreOutcome,
  type AppendResult,
  type AuditTrailDeps,
  type ExpiryResult,
  type SealResult,
  type ShredResult,
  type VerifyChainResult,
} from './audit-handlers.ts';
export {
  createListAuditRecordsBySubjectHandler,
  createReadAuditTrailHandler,
} from './query-handlers.ts';
export type {
  AuditRecordStatement,
  AuditRecordView,
  AuditTrailView,
  ChainSegmentView,
  ListAuditRecordsBySubjectQuery,
  ReadAuditTrailQuery,
} from './queries.ts';
export { transact, type TransactionStep } from './transaction.ts';
