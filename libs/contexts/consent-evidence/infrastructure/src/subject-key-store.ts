import type { SubjectKeyPort } from '@workspace/consent-evidence-executor';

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
      shred: (subjectId) => {
        shredded.add(subjectId);
        return Promise.resolve();
      },
      isShredded: (subjectId) => Promise.resolve(shredded.has(subjectId)),
    },
    shreddedSubjects: shredded,
  };
}
