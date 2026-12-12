import type { Command } from '@workspace/executor-primitives';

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
