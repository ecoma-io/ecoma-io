import { err, ok, semanticId } from '@workspace/business-primitives';
import type { QueryHandler } from '@workspace/executor-primitives';
import type { ConsentArtifactRepository } from '@workspace/consent-evidence-business';
import {
  boundaryError,
  type SubjectAccessPort,
  type SubjectKeyPort,
} from './ports.ts';
import type {
  ConsentArtifactStatement,
  ConsentArtifactView,
  ConsentArtifactsBySubjectQuery,
} from './queries.ts';

export interface QueryHandlerDeps {
  readonly consentArtifacts: ConsentArtifactRepository;
  readonly subjectAccess: SubjectAccessPort;
  readonly subjectKeys: SubjectKeyPort;
}

export const uc38ListConsentArtifactsBySubjectSemanticId = semanticId(
  'consent-evidence',
  'use-case',
  'uc38-list-consent-artifacts-by-subject',
);

export function createConsentArtifactsBySubjectHandler(
  deps: QueryHandlerDeps,
): QueryHandler<ConsentArtifactsBySubjectQuery, ConsentArtifactStatement> {
  return {
    handle: async (query) => {
      if (
        !(await deps.subjectAccess.canAccess(query.actorId, query.subjectId))
      ) {
        return err(
          boundaryError(
            'boundary.subject-access-denied',
            'Only the subject or a compliance authority may read consent evidence.',
            { actorId: query.actorId, subjectId: query.subjectId },
          ),
        );
      }
      if (await deps.subjectKeys.isShredded(query.subjectId)) {
        return ok({ subjectId: query.subjectId, artifacts: [] });
      }
      const artifacts = await deps.consentArtifacts.bySubject(query.subjectId);
      const views = artifacts.map((artifact): ConsentArtifactView => ({
        artifactId: artifact.id,
        sourceGrantId: artifact.sourceGrantId,
        action: artifact.action,
        policyVersion: artifact.policyVersion,
        purpose: artifact.purpose,
        surface: artifact.surface,
        occurredAt: artifact.occurredAt.toISOString(),
        appendedAt: artifact.appendedAt.toISOString(),
      }));
      return ok({ subjectId: query.subjectId, artifacts: views });
    },
  };
}
