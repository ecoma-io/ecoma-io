import {
  domainError,
  type DomainError,
  type Result,
} from '@workspace/business-primitives';

export interface SubjectAccessPort {
  canAccess(actorId: string, subjectId: string): Promise<boolean>;
}

export interface LegalHoldPort {
  isUnderLegalHold(subjectId: string): Promise<boolean>;
  heldArtifactIds(artifactIds: readonly string[]): Promise<ReadonlySet<string>>;
}

export interface SubjectKeyPort {
  shred(subjectId: string): Promise<void>;
  isShredded(subjectId: string): Promise<boolean>;
}

export interface SubjectClosurePort {
  recordClosure(subjectId: string, closedAt: Date): Promise<Result<void>>;
}

const boundaryCategories = {
  'boundary.subject-access-denied': 'validation',
} as const satisfies Record<string, DomainError['category']>;

export type BoundaryErrorCode = keyof typeof boundaryCategories;

export function boundaryError(
  code: BoundaryErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): DomainError {
  return domainError(boundaryCategories[code], code, message, details);
}
