export const operationalRetentionMs = 5 * 365 * 24 * 60 * 60 * 1000;

export interface SubjectLastArtifact {
  readonly subjectId: string;
  readonly lastArtifactAt: string;
}

export function selectExpiredSubjects(
  now: Date,
  subjects: readonly SubjectLastArtifact[],
): string[] {
  return subjects
    .filter(
      (subject) =>
        now.getTime() - new Date(subject.lastArtifactAt).getTime() >=
        operationalRetentionMs,
    )
    .map((subject) => subject.subjectId);
}
