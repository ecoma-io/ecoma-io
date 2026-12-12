import { describe, expect, it } from 'vitest';
import { operationalRetentionMs, selectExpiredSubjects } from './retention.ts';

describe('selectExpiredSubjects', () => {
  const now = new Date('2031-12-12T00:00:00.000Z');

  it('selects subjects whose last artifact passed the five-year operational retention', () => {
    const justInside = new Date(
      now.getTime() - operationalRetentionMs + 1,
    ).toISOString();
    const exactlyAt = new Date(
      now.getTime() - operationalRetentionMs,
    ).toISOString();
    const wellPast = new Date(
      now.getTime() - operationalRetentionMs * 2,
    ).toISOString();

    const expired = selectExpiredSubjects(now, [
      { subjectId: 'subject-inside', lastArtifactAt: justInside },
      { subjectId: 'subject-at-boundary', lastArtifactAt: exactlyAt },
      { subjectId: 'subject-past', lastArtifactAt: wellPast },
    ]);

    expect(expired).toEqual(['subject-at-boundary', 'subject-past']);
  });

  it('keeps subjects with a recent artifact even when older artifacts exist', () => {
    const recent = new Date(now.getTime() - 86_400_000).toISOString();

    const expired = selectExpiredSubjects(now, [
      { subjectId: 'subject-recent', lastArtifactAt: recent },
    ]);

    expect(expired).toEqual([]);
  });

  it('returns no subject for an empty evidence store', () => {
    expect(selectExpiredSubjects(now, [])).toEqual([]);
  });
});
