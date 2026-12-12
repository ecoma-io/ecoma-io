import { domainError, err, ok } from '@workspace/business-primitives';
import type { AnchorPort } from '@workspace/audit-trail-executor';

export interface AnchorVault {
  readonly anchors: AnchorPort;
  readonly digests: ReadonlyMap<string, string>;
}

export function createInMemoryAnchorVault(): AnchorVault {
  const digests = new Map<string, string>();
  return {
    anchors: {
      write: (segmentId, digest) => {
        const existing = digests.get(segmentId);
        if (existing !== undefined) {
          if (existing !== digest) {
            return Promise.resolve(
              err(
                domainError(
                  'conflict',
                  'audit.anchor-conflict',
                  'The anchor vault already pins a different digest for this segment.',
                  { segmentId, existingDigest: existing },
                ),
              ),
            );
          }
          return Promise.resolve(ok(undefined));
        }
        digests.set(segmentId, digest);
        return Promise.resolve(ok(undefined));
      },
      digestOf: (segmentId) => Promise.resolve(digests.get(segmentId)),
    },
    digests,
  };
}
