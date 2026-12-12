import { domainError, err, ok } from '@workspace/business-primitives';
import type { KeyValueStore } from '@workspace/executor-primitives';
import type {
  AuditRecordState,
  ChainSegmentRecord,
  ChainSegmentRepository,
  SealedSegmentRef,
} from '@workspace/audit-trail-business';

export function chainSegmentKey(
  chainId: string,
  segmentNumber: number,
): string {
  return `chain-segment:${chainId}:${segmentNumber}`;
}

export function createChainSegmentRepository(
  store: KeyValueStore<ChainSegmentRecord>,
): ChainSegmentRepository {
  const allRecords = (): ChainSegmentRecord[] =>
    store
      .keys()
      .map((key) => store.get(key))
      .filter((record): record is ChainSegmentRecord => record !== undefined);
  const recordsOfChain = (chainId: string): ChainSegmentRecord[] =>
    allRecords()
      .filter((record) => record.state.chainId === chainId)
      .sort((a, b) => a.state.segmentNumber - b.state.segmentNumber);
  return {
    openSegmentOf: (chainId) => {
      const open = recordsOfChain(chainId).find(
        (record) =>
          record.state.digest === null && record.state.expiredAt === null,
      );
      return Promise.resolve(open);
    },
    segmentsOf: (chainId) => Promise.resolve(recordsOfChain(chainId)),
    bySegmentId: (segmentId) => {
      const record = allRecords().find(
        (entry) => entry.state.segmentId === segmentId,
      );
      return Promise.resolve(record);
    },
    lastSealedOf: (chainId) => {
      let ref: SealedSegmentRef | undefined;
      for (const candidate of [...recordsOfChain(chainId)].reverse()) {
        if (candidate.state.digest !== null) {
          ref = {
            segmentId: candidate.state.segmentId,
            segmentNumber: candidate.state.segmentNumber,
            digest: candidate.state.digest,
          };
          break;
        }
      }
      return Promise.resolve(ref);
    },
    bySourceEvent: (chainId, sourceContext, sourceEventId) => {
      const found = recordsOfChain(chainId)
        .flatMap((record) => record.state.records)
        .find(
          (entry) =>
            entry.sourceContext === sourceContext &&
            entry.sourceEventId === sourceEventId,
        );
      return Promise.resolve(found);
    },
    bySubject: (chainId, subjectId) => {
      const records = recordsOfChain(chainId)
        .flatMap((record) => record.state.records)
        .filter(
          (entry): entry is AuditRecordState => entry.subjectId === subjectId,
        );
      return Promise.resolve(records);
    },
    save: (segment, expectedVersion) => {
      const key = chainSegmentKey(segment.chainId, segment.segmentNumber);
      const stored = store.get(key);
      const storedVersion = stored?.version ?? 0;
      if (storedVersion !== expectedVersion) {
        return Promise.resolve(
          err(
            domainError(
              'conflict',
              'audit.version-conflict',
              'The chain segment changed concurrently; reload and retry.',
              { expectedVersion, storedVersion },
            ),
          ),
        );
      }
      store.set(key, {
        state: segment.toState(),
        version: segment.version,
      });
      return Promise.resolve(ok(undefined));
    },
  };
}
