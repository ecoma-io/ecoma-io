import type { Result } from '@workspace/business-primitives';
import type {
  AuditRecordState,
  ChainSegment,
  ChainSegmentState,
} from './chain-segment.ts';

export interface ChainSegmentRecord {
  readonly state: ChainSegmentState;
  readonly version: number;
}

export interface SealedSegmentRef {
  readonly segmentId: string;
  readonly segmentNumber: number;
  readonly digest: string;
}

export interface ChainSegmentRepository {
  openSegmentOf(chainId: string): Promise<ChainSegmentRecord | undefined>;
  segmentsOf(chainId: string): Promise<readonly ChainSegmentRecord[]>;
  bySegmentId(segmentId: string): Promise<ChainSegmentRecord | undefined>;
  lastSealedOf(chainId: string): Promise<SealedSegmentRef | undefined>;
  bySourceEvent(
    chainId: string,
    sourceContext: string,
    sourceEventId: string,
  ): Promise<AuditRecordState | undefined>;
  bySubject(
    chainId: string,
    subjectId: string,
  ): Promise<readonly AuditRecordState[]>;
  save(segment: ChainSegment, expectedVersion: number): Promise<Result<void>>;
}
