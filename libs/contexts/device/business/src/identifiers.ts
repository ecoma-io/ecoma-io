import { domainId, type DomainId } from '@workspace/business-primitives';

export type DeviceId = DomainId<'device'>;

export function deviceId(value: string): DeviceId {
  return domainId('device', value);
}
