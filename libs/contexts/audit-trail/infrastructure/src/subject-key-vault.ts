import type { SubjectKeyPort } from '@workspace/audit-trail-executor';

export interface SubjectKeyVault {
  readonly keys: SubjectKeyPort;
  readonly shreddedSubjects: ReadonlySet<string>;
}

export function createInMemorySubjectKeyVault(
  subjects: readonly string[] = [],
): SubjectKeyVault {
  const shredded = new Set<string>(subjects);
  return {
    keys: {
      dropKey: (subjectId) => {
        shredded.add(subjectId);
        return Promise.resolve();
      },
    },
    shreddedSubjects: shredded,
  };
}
