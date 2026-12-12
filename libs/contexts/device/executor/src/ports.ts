import { domainError, type DomainError } from '@workspace/business-primitives';

export interface DeviceAuthenticatorPort {
  verify(deviceId: string, actorId: string): Promise<boolean>;
}

export interface OrgAuthorityPort {
  canProvision(actorId: string, subjectId: string): Promise<boolean>;
}

export interface DeviceAdminPort {
  isDeviceAdmin(actorId: string): Promise<boolean>;
}

const boundaryCategories = {
  'boundary.device-access-denied': 'unauthorized',
  'boundary.provision-not-authorized': 'unauthorized',
} as const satisfies Record<string, DomainError['category']>;

export type BoundaryErrorCode = keyof typeof boundaryCategories;

export function boundaryError(
  code: BoundaryErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): DomainError {
  return domainError(boundaryCategories[code], code, message, details);
}
