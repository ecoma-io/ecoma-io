import { semanticId, type SemanticId } from '@workspace/business-primitives';

const context = 'consent-evidence';

export const ConsentEvidenceEvents = {
  consentArtifactAppended: semanticId(
    context,
    'domain-event',
    'consent-artifact-appended',
  ),
} as const satisfies Record<string, SemanticId>;
