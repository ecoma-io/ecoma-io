import { semanticId } from '@workspace/business-primitives';
import type { Command } from '@workspace/executor-primitives';

export const registerDeviceSemanticId = semanticId(
  'device',
  'command',
  'register-device',
);
export const verifyDeviceSemanticId = semanticId(
  'device',
  'command',
  'verify-device',
);
export const provisionDeviceSemanticId = semanticId(
  'device',
  'command',
  'provision-device',
);
export const revokeDeviceSemanticId = semanticId(
  'device',
  'command',
  'revoke-device',
);

export interface RegisterDeviceCommand extends Command {
  readonly name: 'register-device';
  readonly eventId: string;
  readonly actorId: string;
  readonly subjectId: string;
  readonly fingerprint: string;
}

export interface VerifyDeviceCommand extends Command {
  readonly name: 'verify-device';
  readonly actorId: string;
  readonly deviceId: string;
}

export interface ProvisionDeviceCommand extends Command {
  readonly name: 'provision-device';
  readonly eventId: string;
  readonly actorId: string;
  readonly subjectId: string;
  readonly fingerprint: string;
}

export interface RevokeDeviceCommand extends Command {
  readonly name: 'revoke-device';
  readonly actorId: string;
  readonly deviceId: string;
}
