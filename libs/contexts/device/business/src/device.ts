import {
  AggregateRoot,
  domainError,
  err,
  ok,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import { DeviceEvents } from './events.ts';
import { deviceId, type DeviceId } from './identifiers.ts';
import { isTrustedTrustLevel, type DeviceTrustLevel } from './trust-level.ts';

export const deviceStatuses = ['active', 'revoked'] as const;
export type DeviceStatus = (typeof deviceStatuses)[number];

export interface DeviceState {
  readonly deviceIdValue: string;
  readonly subjectId: string;
  readonly fingerprint: string;
  readonly trustLevel: DeviceTrustLevel;
  readonly status: DeviceStatus;
  readonly registeredAt: string;
  readonly updatedAt: string;
}

export interface RegisterDeviceInput {
  readonly eventId: string;
  readonly subjectId: string;
  readonly fingerprint: string;
  readonly registeredAt: Date;
}

export interface ProvisionDeviceInput {
  readonly eventId: string;
  readonly subjectId: string;
  readonly fingerprint: string;
  readonly provisionedAt: Date;
}

export interface VerifyDeviceInput {
  readonly eventId: string;
  readonly verifiedAt: Date;
}

export interface RevokeDeviceInput {
  readonly eventId: string;
  readonly revokedAt: Date;
}

export interface DeviceTrustStatus {
  readonly deviceId: string;
  readonly subjectId: string;
  readonly trustLevel: DeviceTrustLevel;
  readonly status: DeviceStatus;
  readonly trusted: boolean;
  readonly updatedAt: string;
}

export class Device extends AggregateRoot<DeviceId> {
  static semanticId = semanticId('device', 'aggregate', 'device');

  #subjectId: string;
  #fingerprint: string;
  #trustLevel: DeviceTrustLevel;
  #status: DeviceStatus;
  #registeredAt: Date;
  #updatedAt: Date;

  private constructor(
    id: DeviceId,
    version: number,
    subjectId: string,
    fingerprint: string,
    trustLevel: DeviceTrustLevel,
    status: DeviceStatus,
    registeredAt: Date,
    updatedAt: Date,
  ) {
    super(id, version);
    this.#subjectId = subjectId;
    this.#fingerprint = fingerprint;
    this.#trustLevel = trustLevel;
    this.#status = status;
    this.#registeredAt = registeredAt;
    this.#updatedAt = updatedAt;
  }

  get subjectId(): string {
    return this.#subjectId;
  }

  get fingerprint(): string {
    return this.#fingerprint;
  }

  get trustLevel(): DeviceTrustLevel {
    return this.#trustLevel;
  }

  get status(): DeviceStatus {
    return this.#status;
  }

  get registeredAt(): Date {
    return this.#registeredAt;
  }

  get updatedAt(): Date {
    return this.#updatedAt;
  }

  static register(input: RegisterDeviceInput): Result<Device> {
    if (input.eventId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'device.invalid-source-event',
          'A device registration must name its source event.',
        ),
      );
    }
    if (input.subjectId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'device.invalid-subject',
          'A device must name its subject.',
        ),
      );
    }
    if (input.fingerprint.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'device.invalid-fingerprint',
          'A device must carry a fingerprint.',
        ),
      );
    }
    const device = new Device(
      deviceId(input.eventId),
      0,
      input.subjectId,
      input.fingerprint,
      'unverified',
      'active',
      input.registeredAt,
      input.registeredAt,
    );
    device.record(
      DeviceEvents.deviceRegistered,
      {
        deviceId: device.id,
        subjectId: device.#subjectId,
        fingerprint: device.#fingerprint,
      },
      { eventId: input.eventId, occurredAt: input.registeredAt },
    );
    return ok(device);
  }

  static provision(input: ProvisionDeviceInput): Result<Device> {
    if (input.eventId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'device.invalid-source-event',
          'A device provisioning must name its source event.',
        ),
      );
    }
    if (input.subjectId.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'device.invalid-subject',
          'A device must name its subject.',
        ),
      );
    }
    if (input.fingerprint.trim().length === 0) {
      return err(
        domainError(
          'validation',
          'device.invalid-fingerprint',
          'A device must carry a fingerprint.',
        ),
      );
    }
    const device = new Device(
      deviceId(input.eventId),
      0,
      input.subjectId,
      input.fingerprint,
      'managed',
      'active',
      input.provisionedAt,
      input.provisionedAt,
    );
    device.record(
      DeviceEvents.deviceProvisioned,
      {
        deviceId: device.id,
        subjectId: device.#subjectId,
        fingerprint: device.#fingerprint,
      },
      { eventId: input.eventId, occurredAt: input.provisionedAt },
    );
    return ok(device);
  }

  verify(input: VerifyDeviceInput): Result<Device> {
    const reverified = this.#status === 'revoked';
    if (!reverified && this.#trustLevel !== 'unverified') {
      return err(
        domainError(
          'conflict',
          'device.already-trusted',
          'Only an unverified or revoked device can pass a verification challenge.',
          { deviceId: this.id, trustLevel: this.#trustLevel },
        ),
      );
    }
    this.#trustLevel = 'verified';
    this.#status = 'active';
    this.#updatedAt = input.verifiedAt;
    this.record(
      DeviceEvents.deviceVerified,
      {
        deviceId: this.id,
        subjectId: this.#subjectId,
        reverified,
      },
      { eventId: input.eventId, occurredAt: input.verifiedAt },
    );
    return ok(this);
  }

  revoke(input: RevokeDeviceInput): Result<Device> {
    if (this.#status === 'revoked') {
      return err(
        domainError(
          'conflict',
          'device.device-revoked',
          'The device is already revoked.',
          { deviceId: this.id },
        ),
      );
    }
    this.#status = 'revoked';
    this.#updatedAt = input.revokedAt;
    this.record(
      DeviceEvents.deviceRevoked,
      {
        deviceId: this.id,
        subjectId: this.#subjectId,
      },
      { eventId: input.eventId, occurredAt: input.revokedAt },
    );
    return ok(this);
  }

  trustStatus(): DeviceTrustStatus {
    return {
      deviceId: this.id,
      subjectId: this.#subjectId,
      trustLevel: this.#trustLevel,
      status: this.#status,
      trusted:
        this.#status === 'active' && isTrustedTrustLevel(this.#trustLevel),
      updatedAt: this.#updatedAt.toISOString(),
    };
  }

  static reconstitute(state: DeviceState, version: number): Device {
    return new Device(
      deviceId(state.deviceIdValue),
      version,
      state.subjectId,
      state.fingerprint,
      state.trustLevel,
      state.status,
      new Date(state.registeredAt),
      new Date(state.updatedAt),
    );
  }

  toState(): DeviceState {
    return {
      deviceIdValue: this.id.slice('device:'.length),
      subjectId: this.#subjectId,
      fingerprint: this.#fingerprint,
      trustLevel: this.#trustLevel,
      status: this.#status,
      registeredAt: this.#registeredAt.toISOString(),
      updatedAt: this.#updatedAt.toISOString(),
    };
  }
}
