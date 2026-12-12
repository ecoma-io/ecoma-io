import type { Result } from '@workspace/business-primitives';
import type {
  ConsentArtifact,
  ConsentArtifactState,
} from './consent-artifact.ts';

export interface ConsentArtifactRecord {
  readonly state: ConsentArtifactState;
  readonly version: number;
}

export interface ConsentArtifactRepository {
  bySourceEvent(sourceEventId: string): Promise<ConsentArtifact | undefined>;
  bySubject(subjectId: string): Promise<readonly ConsentArtifact[]>;
  save(artifact: ConsentArtifact): Promise<Result<void>>;
  destroyBySubject(
    subjectId: string,
    expectedArtifactIds: readonly string[],
  ): Promise<Result<void>>;
}
