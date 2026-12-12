import { semanticId } from '@workspace/business-primitives';
import type { Query } from '@workspace/executor-primitives';

export const getDeviceTrustStatusSemanticId = semanticId(
  'device',
  'query',
  'get-device-trust-status',
);
export const listDevicesBySubjectSemanticId = semanticId(
  'device',
  'query',
  'list-devices-by-subject',
);

export interface GetDeviceTrustStatusQuery extends Query {
  readonly name: 'get-device-trust-status';
  readonly deviceId: string;
}

export interface DeviceTrustStatusView {
  readonly deviceId: string;
  readonly subjectId: string;
  readonly trustLevel: string;
  readonly status: string;
  readonly trusted: boolean;
  readonly updatedAt: string;
}

export interface ListDevicesBySubjectQuery extends Query {
  readonly name: 'list-devices-by-subject';
  readonly actorId: string;
  readonly subjectId: string;
}

export interface DeviceSummaryView {
  readonly deviceId: string;
  readonly fingerprint: string;
  readonly trustLevel: string;
  readonly status: string;
  readonly registeredAt: string;
  readonly updatedAt: string;
}

export interface DeviceInventoryStatement {
  readonly subjectId: string;
  readonly devices: readonly DeviceSummaryView[];
}
