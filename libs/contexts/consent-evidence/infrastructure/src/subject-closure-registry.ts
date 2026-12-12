import { ok } from '@workspace/business-primitives';
import type { SubjectClosurePort } from '@workspace/consent-evidence-executor';

export interface SubjectClosureRegistry {
  readonly closures: SubjectClosurePort;
  readonly tombstones: ReadonlyMap<string, string>;
}

export function createInMemorySubjectClosures(): SubjectClosureRegistry {
  const tombstones = new Map<string, string>();
  return {
    closures: {
      recordClosure: (subjectId, closedAt) => {
        if (!tombstones.has(subjectId)) {
          tombstones.set(subjectId, closedAt.toISOString());
        }
        return Promise.resolve(ok(undefined));
      },
    },
    tombstones,
  };
}
