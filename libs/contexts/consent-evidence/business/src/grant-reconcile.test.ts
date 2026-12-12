import { describe, expect, it } from 'vitest';
import { missingArtifacts } from './grant-reconcile.ts';

describe('missingArtifacts', () => {
  it('reports grants without a backing artifact', () => {
    const grants = [
      { sourceGrantId: 'grant-1', subjectId: 'subject-1' },
      { sourceGrantId: 'grant-2', subjectId: 'subject-1' },
      { sourceGrantId: 'grant-3', subjectId: 'subject-2' },
    ];

    const missing = missingArtifacts(grants, new Set(['grant-1', 'grant-3']));

    expect(missing).toEqual([
      { sourceGrantId: 'grant-2', subjectId: 'subject-1' },
    ]);
  });

  it('reports nothing when every grant has its exactly-one artifact', () => {
    const grants = [{ sourceGrantId: 'grant-1', subjectId: 'subject-1' }];

    expect(missingArtifacts(grants, new Set(['grant-1']))).toEqual([]);
  });

  it('reports every grant when the evidence store is empty', () => {
    const grants = [
      { sourceGrantId: 'grant-1', subjectId: 'subject-1' },
      { sourceGrantId: 'grant-2', subjectId: 'subject-2' },
    ];

    expect(missingArtifacts(grants, new Set())).toEqual(grants);
  });
});
