import { domainError, err, ok } from '@workspace/business-primitives';
import type { KeyValueStore } from '@workspace/executor-primitives';
import { ConsentArtifact } from '@workspace/consent-evidence-business';
import type {
  ConsentArtifactRecord,
  ConsentArtifactRepository,
} from '@workspace/consent-evidence-business';

export function createConsentArtifactRepository(
  store: KeyValueStore<ConsentArtifactRecord>,
): ConsentArtifactRepository {
  return {
    bySourceEvent: (sourceEventId) => {
      const record = store.get(consentArtifactKey(sourceEventId));
      const artifact =
        record !== undefined
          ? ConsentArtifact.reconstitute(record.state, record.version)
          : undefined;
      return Promise.resolve(artifact);
    },
    bySubject: (subjectId) =>
      Promise.resolve(
        store
          .keys()
          .map((key) => store.get(key))
          .filter(
            (record): record is ConsentArtifactRecord =>
              record?.state.subjectId === subjectId,
          )
          .map((record) =>
            ConsentArtifact.reconstitute(record.state, record.version),
          ),
      ),
    save: (artifact) => {
      const stored = store.get(artifact.id);
      if (stored !== undefined) {
        return Promise.resolve(
          err(
            domainError(
              'conflict',
              'evidence.already-appended',
              'A consent artifact is immutable; a duplicate append is a conflict.',
              { artifactId: artifact.id },
            ),
          ),
        );
      }
      store.set(artifact.id, {
        state: artifact.toState(),
        version: artifact.version,
      });
      return Promise.resolve(ok(undefined));
    },
    destroyBySubject: (subjectId, expectedArtifactIds) => {
      for (const id of expectedArtifactIds) {
        const record = store.get(id);
        if (record?.state.subjectId !== subjectId) {
          return Promise.resolve(
            err(
              domainError(
                'conflict',
                'evidence.destroy-conflict',
                'The evidence set changed concurrently; the destroy was skipped.',
                { subjectId, artifactId: id },
              ),
            ),
          );
        }
      }
      for (const id of expectedArtifactIds) {
        store.delete(id);
      }
      return Promise.resolve(ok(undefined));
    },
  };
}

export function consentArtifactKey(sourceEventId: string): string {
  return `consent-artifact:${sourceEventId}`;
}
