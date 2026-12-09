import { ArtifactError } from './errors';
import { isPlainObject } from './canonical';

export interface ArtifactModel {
  readonly schema_version: number;
  readonly artifact_type: string;
  readonly payload: unknown;
}

export function parseArtifactModel(value: unknown): ArtifactModel {
  if (!isPlainObject(value)) {
    throw new ArtifactError('artifact source must be a JSON object');
  }
  const { schema_version, artifact_type, payload } = value;
  if (
    typeof schema_version !== 'number' ||
    !Number.isInteger(schema_version) ||
    schema_version < 1
  ) {
    throw new ArtifactError(
      'artifact source field "schema_version" must be a positive integer',
    );
  }
  if (typeof artifact_type !== 'string' || artifact_type === '') {
    throw new ArtifactError(
      'artifact source field "artifact_type" must be a non-empty string',
    );
  }
  if (payload === undefined) {
    throw new ArtifactError('artifact source field "payload" is required');
  }
  return { schema_version, artifact_type, payload };
}

export function artifactTitleOf(payload: unknown): string {
  if (isPlainObject(payload) && typeof payload.title === 'string') {
    return payload.title;
  }
  return '';
}
