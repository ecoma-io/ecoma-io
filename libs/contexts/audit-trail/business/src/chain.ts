import { retentionClasses, type RetentionClass } from './retention-class.ts';
import { retentionDeadlineReached } from './segment-policy.ts';

export type HashFunction = (input: string) => string;

export const genesisDigest = '';

export const digestMismatchReasons = [
  'record',
  'digest',
  'anchor',
  'state',
] as const;
export type DigestMismatchReason = (typeof digestMismatchReasons)[number];

export interface RecordFingerprintInput {
  readonly recordId: string;
  readonly sourceContext: string;
  readonly sourceEventId: string;
  readonly actorId: string;
  readonly action: string;
  readonly subjectId: string;
  readonly retentionClass: string;
  readonly occurredAt: string;
  readonly appendedAt: string;
  readonly position: number;
  readonly previousRecordHash: string;
}

export interface ChainRecordInput extends RecordFingerprintInput {
  readonly fingerprint: string;
  readonly recordHash: string;
}

export interface VerifySegmentInput {
  readonly segmentId: string;
  readonly previousSegmentDigest: string;
  readonly retentionClass: string | null;
  readonly digest: string | null;
  readonly sealedAt: string | null;
  readonly expiredAt: string | null;
  readonly anchorDigest: string | undefined;
  readonly records: readonly ChainRecordInput[];
  readonly hash: HashFunction;
}

export interface ChainVerification {
  readonly status: 'intact' | 'broken';
  readonly reason?: DigestMismatchReason;
  readonly position?: number;
}

export function recordFingerprint(input: RecordFingerprintInput): string {
  return JSON.stringify([
    input.recordId,
    input.sourceContext,
    input.sourceEventId,
    input.actorId,
    input.action,
    input.subjectId,
    input.retentionClass,
    input.occurredAt,
    input.appendedAt,
    input.position,
    input.previousRecordHash,
  ]);
}

export function chainRecordHash(
  previousRecordHash: string,
  fingerprint: string,
  hash: HashFunction,
): string {
  return hash(`${previousRecordHash}\n${fingerprint}`);
}

export function segmentDigest(
  segmentId: string,
  previousSegmentDigest: string,
  sealedAt: string,
  recordHashes: readonly string[],
  hash: HashFunction,
): string {
  return hash(
    JSON.stringify([
      segmentId,
      previousSegmentDigest,
      sealedAt,
      ...recordHashes,
    ]),
  );
}

function walkRecords(
  input: VerifySegmentInput,
  checkFingerprints: boolean,
): ChainVerification | undefined {
  let previous = input.previousSegmentDigest;
  for (const [index, record] of input.records.entries()) {
    const position = index + 1;
    if (
      record.position !== position ||
      record.previousRecordHash !== previous
    ) {
      return { status: 'broken', reason: 'record', position };
    }
    if (checkFingerprints) {
      const recomputedFingerprint = recordFingerprint(record);
      if (recomputedFingerprint !== record.fingerprint) {
        return { status: 'broken', reason: 'record', position };
      }
      const recomputed = chainRecordHash(
        record.previousRecordHash,
        record.fingerprint,
        input.hash,
      );
      if (recomputed !== record.recordHash) {
        return { status: 'broken', reason: 'record', position };
      }
    }
    previous = record.recordHash;
  }
  return undefined;
}

function expirationStateBroken(input: VerifySegmentInput): boolean {
  if (
    input.digest === null ||
    input.sealedAt === null ||
    input.retentionClass === null
  ) {
    return true;
  }
  const retentionClass = input.retentionClass as RetentionClass;
  if (!retentionClasses.includes(retentionClass)) {
    return true;
  }
  return !retentionDeadlineReached(
    retentionClass,
    input.sealedAt,
    new Date(input.expiredAt as string),
  );
}

export function verifySegment(input: VerifySegmentInput): ChainVerification {
  if (input.expiredAt !== null && expirationStateBroken(input)) {
    return { status: 'broken', reason: 'state' };
  }
  if (input.digest === null) {
    return walkRecords(input, true) ?? { status: 'intact' };
  }
  if (input.anchorDigest === undefined) {
    return { status: 'broken', reason: 'anchor' };
  }
  const walked = walkRecords(input, input.expiredAt === null);
  if (walked !== undefined) {
    return walked;
  }
  const recomputedDigest = segmentDigest(
    input.segmentId,
    input.previousSegmentDigest,
    input.sealedAt as string,
    input.records.map((record) => record.recordHash),
    input.hash,
  );
  if (recomputedDigest !== input.digest) {
    return { status: 'broken', reason: 'digest' };
  }
  if (input.digest !== input.anchorDigest) {
    return { status: 'broken', reason: 'anchor' };
  }
  return { status: 'intact' };
}
