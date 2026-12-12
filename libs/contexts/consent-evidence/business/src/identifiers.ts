import { domainId, type DomainId } from '@workspace/business-primitives';

export type ConsentArtifactId = DomainId<'consent-artifact'>;

export function consentArtifactId(sourceEventId: string): ConsentArtifactId {
  return domainId('consent-artifact', sourceEventId);
}
