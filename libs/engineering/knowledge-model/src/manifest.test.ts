import { describe, expect, it } from 'vitest';
import { validateManifest } from './manifest.ts';

const valid = {
  name: 'balance-t3-ratification',
  kind: 'ratification-manifest',
  engagement: 'ecoma-tactical-balance-management',
  checkpoint: 'T3 invariants and consistency decisions',
  approvedBy: 'John Martin',
  approvedAt: '2026-12-11',
  commit: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0',
  artifactIds: ['balance-management:invariant:c5-flow-direction'],
};

describe('validateManifest', () => {
  it('accepts a complete manifest without findings', () => {
    expect(validateManifest(valid)).toEqual([]);
  });

  it('accepts an optional non-empty note and rejects an empty one', () => {
    expect(validateManifest({ ...valid, note: 'batch T3 set' })).toEqual([]);
    expect(validateManifest({ ...valid, note: '   ' })).toEqual([
      {
        path: 'note',
        message: 'Manifest note, when present, must be a non-empty string.',
      },
    ]);
  });

  it('rejects non-object values', () => {
    expect(validateManifest('manifest')).toEqual([
      { path: '', message: 'Ratification manifest must be an object.' },
    ]);
    expect(validateManifest([valid])).toEqual([
      { path: '', message: 'Ratification manifest must be an object.' },
    ]);
  });

  it('rejects unexpected keys and reports every missing required key', () => {
    const { commit: _commit, ...withoutCommit } = valid;
    const findings = validateManifest({ ...withoutCommit, reviewer: 'john' });
    expect(findings).toContainEqual({
      path: 'reviewer',
      message: 'Ratification manifest has an unexpected key "reviewer".',
    });
    expect(findings).toContainEqual({
      path: 'commit',
      message: 'Ratification manifest requires "commit".',
    });
  });

  it('enforces slug shape on name and engagement', () => {
    expect(validateManifest({ ...valid, name: 'Bad Name' })).toEqual([
      {
        path: 'name',
        message:
          'Manifest name "Bad Name" is not a slug (lowercase alphanumerics and dashes).',
      },
    ]);
    expect(
      validateManifest({ ...valid, engagement: 'ecoma tactical' }),
    ).toEqual([
      {
        path: 'engagement',
        message:
          'Manifest engagement "ecoma tactical" is not a slug (lowercase alphanumerics and dashes).',
      },
    ]);
  });

  it('enforces the manifest kind literal', () => {
    expect(validateManifest({ ...valid, kind: 'manifest' })).toEqual([
      {
        path: 'kind',
        message: 'Manifest kind "manifest" must be "ratification-manifest".',
      },
    ]);
  });

  it('requires non-empty checkpoint, approver and approval date', () => {
    for (const key of ['checkpoint', 'approvedBy', 'approvedAt'] as const) {
      const findings = validateManifest({ ...valid, [key]: '  ' });
      expect(findings).toContainEqual({
        path: key,
        message: `Manifest "${key}" must be a non-empty string.`,
      });
    }
  });

  it('rejects a commit that is not a full sha', () => {
    expect(validateManifest({ ...valid, commit: '54a3f3d' })).toEqual([
      {
        path: 'commit',
        message: 'Manifest commit "54a3f3d" is not a full commit sha.',
      },
    ]);
    expect(validateManifest({ ...valid, commit: 'unknown' })).toEqual([
      {
        path: 'commit',
        message: 'Manifest commit "unknown" is not a full commit sha.',
      },
    ]);
  });

  it('accepts sha1 and sha256 repository commit formats', () => {
    expect(
      validateManifest({
        ...valid,
        commit:
          '0238907b2ad2ae1c7d010ff76bf68b4ad7963696003d9fb5dda1f4d1304ed15b',
      }),
    ).toEqual([]);
    expect(validateManifest(valid)).toEqual([]);
  });

  it('requires a non-empty set of semantic ids', () => {
    expect(validateManifest({ ...valid, artifactIds: [] })).toEqual([
      {
        path: 'artifactIds',
        message: 'Ratification manifest must name at least one artifact id.',
      },
    ]);
    expect(
      validateManifest({ ...valid, artifactIds: ['balance-management'] }),
    ).toEqual([
      {
        path: 'artifactIds',
        message: 'Ratified id "balance-management" is not a semantic id.',
      },
    ]);
  });

  it('rejects the same id ratified twice inside one manifest', () => {
    const findings = validateManifest({
      ...valid,
      artifactIds: [
        'balance-management:invariant:c5-flow-direction',
        'balance-management:invariant:c5-flow-direction',
      ],
    });
    expect(findings).toEqual([
      {
        path: 'artifactIds',
        message:
          'Artifact id "balance-management:invariant:c5-flow-direction" is ratified more than once inside the manifest.',
      },
    ]);
  });
});
