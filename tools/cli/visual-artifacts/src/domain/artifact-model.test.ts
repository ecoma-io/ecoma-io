import { describe, expect, it } from 'vitest';

import { artifactTitleOf, parseArtifactModel } from './artifact-model';

const validModel = {
  schema_version: 1,
  artifact_type: 'codebase-map',
  payload: { title: 'Workspace' },
};

describe('parseArtifactModel', () => {
  it('accepts a valid wrapper and returns its fields', () => {
    expect(parseArtifactModel(validModel)).toEqual(validModel);
  });

  it('accepts any JSON value as payload', () => {
    expect(parseArtifactModel({ ...validModel, payload: [1, 2] })).toEqual({
      ...validModel,
      payload: [1, 2],
    });
  });

  it('rejects non-object sources', () => {
    expect(() => parseArtifactModel('x')).toThrow(
      'artifact source must be a JSON object',
    );
    expect(() => parseArtifactModel([1])).toThrow(
      'artifact source must be a JSON object',
    );
    expect(() => parseArtifactModel(null)).toThrow(
      'artifact source must be a JSON object',
    );
  });

  it('rejects a schema_version that is not a positive integer', () => {
    expect(() =>
      parseArtifactModel({ ...validModel, schema_version: 0 }),
    ).toThrow(
      'artifact source field "schema_version" must be a positive integer',
    );
    expect(() =>
      parseArtifactModel({ ...validModel, schema_version: 1.5 }),
    ).toThrow(
      'artifact source field "schema_version" must be a positive integer',
    );
    expect(() =>
      parseArtifactModel({ ...validModel, schema_version: '1' }),
    ).toThrow(
      'artifact source field "schema_version" must be a positive integer',
    );
  });

  it('rejects an empty or non-string artifact_type', () => {
    expect(() =>
      parseArtifactModel({ ...validModel, artifact_type: '' }),
    ).toThrow(
      'artifact source field "artifact_type" must be a non-empty string',
    );
    expect(() =>
      parseArtifactModel({ ...validModel, artifact_type: 7 }),
    ).toThrow(
      'artifact source field "artifact_type" must be a non-empty string',
    );
  });

  it('rejects a missing payload', () => {
    const { payload: _payload, ...withoutPayload } = validModel;
    expect(() => parseArtifactModel(withoutPayload)).toThrow(
      'artifact source field "payload" is required',
    );
  });
});

describe('artifactTitleOf', () => {
  it('reads the title from a payload object', () => {
    expect(artifactTitleOf({ title: 'Workspace' })).toBe('Workspace');
  });

  it('returns an empty string when the payload has no string title', () => {
    expect(artifactTitleOf({})).toBe('');
    expect(artifactTitleOf({ title: 3 })).toBe('');
    expect(artifactTitleOf('text')).toBe('');
  });
});
