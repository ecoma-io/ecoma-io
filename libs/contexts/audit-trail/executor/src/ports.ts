import {
  domainError,
  type DomainError,
  type Result,
} from '@workspace/business-primitives';

export interface Hasher {
  hash(input: string): string;
}

export interface AnchorPort {
  write(segmentId: string, digest: string): Promise<Result<void>>;
  digestOf(segmentId: string): Promise<string | undefined>;
}

export interface SubjectKeyPort {
  dropKey(subjectId: string): Promise<void>;
}

export interface LegalHoldPort {
  isUnderLegalHold(subjectId: string): Promise<boolean>;
}

export interface AuditAccessPort {
  canAccess(actorId: string, chainId: string): Promise<boolean>;
}

const boundaryCategories = {
  'boundary.legal-hold-active': 'validation',
  'boundary.access-denied': 'unauthorized',
} as const satisfies Record<string, DomainError['category']>;

export type BoundaryErrorCode = keyof typeof boundaryCategories;

export function boundaryError(
  code: BoundaryErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): DomainError {
  return domainError(boundaryCategories[code], code, message, details);
}
