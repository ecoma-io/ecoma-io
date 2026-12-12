import type { Query } from '@workspace/executor-primitives';

export interface ConsentArtifactsBySubjectQuery extends Query {
  readonly name: 'consent-artifacts-by-subject';
  readonly actorId: string;
  readonly subjectId: string;
}

export interface ConsentArtifactView {
  readonly artifactId: string;
  readonly sourceGrantId: string;
  readonly action: string;
  readonly policyVersion: string;
  readonly purpose: string;
  readonly surface: string;
  readonly occurredAt: string;
  readonly appendedAt: string;
}

export interface ConsentArtifactStatement {
  readonly subjectId: string;
  readonly artifacts: readonly ConsentArtifactView[];
}
