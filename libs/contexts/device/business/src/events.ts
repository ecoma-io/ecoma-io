import { semanticId, type SemanticId } from '@workspace/business-primitives';

const context = 'device';

export const DeviceEvents = {
  deviceRegistered: semanticId(context, 'domain-event', 'device-registered'),
  deviceVerified: semanticId(context, 'domain-event', 'device-verified'),
  deviceProvisioned: semanticId(context, 'domain-event', 'device-provisioned'),
  deviceRevoked: semanticId(context, 'domain-event', 'device-revoked'),
} as const satisfies Record<string, SemanticId>;
