import type { RetentionClass } from './retention-class.ts';
import { retentionPeriodMs } from './retention-class.ts';

export const segmentSizeLimit = 5000;
export const segmentMaxAgeMs = 30 * 24 * 60 * 60 * 1000;

export interface OpenSegmentView {
  readonly openedAt: string;
  readonly retentionClass: RetentionClass | null;
  readonly recordCount: number;
}

export function isSealDue(segment: OpenSegmentView, now: Date): boolean {
  if (segment.recordCount >= segmentSizeLimit) {
    return true;
  }
  return (
    now.getTime() - new Date(segment.openedAt).getTime() >= segmentMaxAgeMs
  );
}

export function requiresClassRollover(
  segment: OpenSegmentView,
  incoming: RetentionClass,
): boolean {
  return segment.recordCount > 0 && segment.retentionClass !== incoming;
}

export function retentionDeadlineReached(
  retentionClass: RetentionClass,
  sealedAt: string,
  now: Date,
): boolean {
  return (
    now.getTime() - new Date(sealedAt).getTime() >=
    retentionPeriodMs[retentionClass]
  );
}
