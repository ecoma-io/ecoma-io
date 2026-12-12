import {
  domainError,
  err,
  ok,
  parseDomainId,
  semanticId,
  type Result,
} from '@workspace/business-primitives';
import type {
  Clock,
  CommandHandler,
  DomainEventDispatcher,
  EventIdGenerator,
  UnitOfWork,
} from '@workspace/executor-primitives';
import {
  Device,
  deviceId,
  type DeviceRepository,
} from '@workspace/device-business';
import type {
  ProvisionDeviceCommand,
  RegisterDeviceCommand,
  RevokeDeviceCommand,
  VerifyDeviceCommand,
} from './commands.ts';
import {
  boundaryError,
  type DeviceAdminPort,
  type DeviceAuthenticatorPort,
  type OrgAuthorityPort,
} from './ports.ts';
import { transact } from './transaction.ts';

export const uc42RegisterDeviceSemanticId = semanticId(
  'device',
  'use-case',
  'uc42-register-device',
);
export const uc43ProvisionDeviceSemanticId = semanticId(
  'device',
  'use-case',
  'uc43-provision-device',
);
export const uc44VerifyDeviceSemanticId = semanticId(
  'device',
  'use-case',
  'uc44-verify-device',
);
export const uc45RevokeDeviceSemanticId = semanticId(
  'device',
  'use-case',
  'uc45-revoke-device',
);

export interface DeviceHandlerDeps {
  readonly devices: DeviceRepository;
  readonly authenticator: DeviceAuthenticatorPort;
  readonly orgAuthorities: OrgAuthorityPort;
  readonly deviceAdmins: DeviceAdminPort;
  readonly unitOfWork: UnitOfWork;
  readonly dispatcher: DomainEventDispatcher;
  readonly clock: Clock;
  readonly eventIds: EventIdGenerator;
}

export interface RegisterDeviceResult {
  readonly applied: boolean;
  readonly deviceId: string;
  readonly trustLevel: string;
}

export interface ProvisionDeviceResult {
  readonly applied: boolean;
  readonly deviceId: string;
  readonly trustLevel: string;
}

export interface VerifyDeviceResult {
  readonly deviceId: string;
  readonly trustLevel: string;
}

export interface RevokeDeviceResult {
  readonly deviceId: string;
  readonly status: string;
}

function invalidField(field: string, code: string, message: string) {
  return err(domainError('validation', code, message, { field }));
}

function parseDeviceId(raw: string): Result<string> {
  const parsed = parseDomainId('device', raw);
  if (parsed === undefined) {
    return err(
      domainError(
        'validation',
        'device.invalid-device-id',
        'A device reference must be a device domain id.',
        { deviceId: raw },
      ),
    );
  }
  return ok(parsed);
}

export async function loadDevice(
  devices: DeviceRepository,
  rawId: string,
): Promise<Result<Device>> {
  const parsed = parseDeviceId(rawId);
  if (!parsed.ok) {
    return parsed;
  }
  const device = await devices.byId(parsed.value);
  if (device === undefined) {
    return err(
      domainError(
        'conflict',
        'device.device-not-found',
        'The referenced device does not exist.',
        { deviceId: rawId },
      ),
    );
  }
  return ok(device);
}

function invalidActor(): Result<never> {
  return err(
    domainError(
      'validation',
      'device.invalid-actor',
      'A device command must name its actor.',
    ),
  );
}

export function createRegisterDeviceHandler(
  deps: DeviceHandlerDeps,
): CommandHandler<RegisterDeviceCommand, RegisterDeviceResult> {
  return {
    handle: async (command) => {
      if (command.eventId.trim().length === 0) {
        return invalidField(
          'eventId',
          'device.invalid-source-event',
          'A device registration must name its source event.',
        );
      }
      if (command.actorId.trim().length === 0) {
        return invalidActor();
      }
      if (command.actorId !== command.subjectId) {
        return err(
          boundaryError(
            'boundary.device-access-denied',
            'Only the subject registers a device on their own account.',
            { actorId: command.actorId, subjectId: command.subjectId },
          ),
        );
      }
      return transact<RegisterDeviceResult>(
        deps.unitOfWork,
        deps.dispatcher,
        async () => {
          const existing = await deps.devices.byId(deviceId(command.eventId));
          if (existing !== undefined) {
            return {
              outcome: ok({
                applied: false,
                deviceId: existing.id,
                trustLevel: existing.trustLevel,
              }),
              touched: [],
            };
          }
          const registered = Device.register({
            eventId: command.eventId,
            subjectId: command.subjectId,
            fingerprint: command.fingerprint,
            registeredAt: deps.clock.now(),
          });
          if (!registered.ok) {
            return { outcome: registered, touched: [] };
          }
          const saved = await deps.devices.save(registered.value, 0);
          if (!saved.ok) {
            return { outcome: saved, touched: [] };
          }
          return {
            outcome: ok({
              applied: true,
              deviceId: registered.value.id,
              trustLevel: registered.value.trustLevel,
            }),
            touched: [registered.value],
          };
        },
      );
    },
  };
}

export function createProvisionDeviceHandler(
  deps: DeviceHandlerDeps,
): CommandHandler<ProvisionDeviceCommand, ProvisionDeviceResult> {
  return {
    handle: async (command) => {
      if (command.eventId.trim().length === 0) {
        return invalidField(
          'eventId',
          'device.invalid-source-event',
          'A device provisioning must name its source event.',
        );
      }
      if (command.actorId.trim().length === 0) {
        return invalidActor();
      }
      if (
        !(await deps.orgAuthorities.canProvision(
          command.actorId,
          command.subjectId,
        ))
      ) {
        return err(
          boundaryError(
            'boundary.provision-not-authorized',
            'Only the org authority of the subject provisions managed devices.',
            { actorId: command.actorId, subjectId: command.subjectId },
          ),
        );
      }
      return transact<ProvisionDeviceResult>(
        deps.unitOfWork,
        deps.dispatcher,
        async () => {
          const existing = await deps.devices.byId(deviceId(command.eventId));
          if (existing !== undefined) {
            return {
              outcome: ok({
                applied: false,
                deviceId: existing.id,
                trustLevel: existing.trustLevel,
              }),
              touched: [],
            };
          }
          const provisioned = Device.provision({
            eventId: command.eventId,
            subjectId: command.subjectId,
            fingerprint: command.fingerprint,
            provisionedAt: deps.clock.now(),
          });
          if (!provisioned.ok) {
            return { outcome: provisioned, touched: [] };
          }
          const saved = await deps.devices.save(provisioned.value, 0);
          if (!saved.ok) {
            return { outcome: saved, touched: [] };
          }
          return {
            outcome: ok({
              applied: true,
              deviceId: provisioned.value.id,
              trustLevel: provisioned.value.trustLevel,
            }),
            touched: [provisioned.value],
          };
        },
      );
    },
  };
}

export function createVerifyDeviceHandler(
  deps: DeviceHandlerDeps,
): CommandHandler<VerifyDeviceCommand, VerifyDeviceResult> {
  return {
    handle: async (command) => {
      if (command.actorId.trim().length === 0) {
        return invalidActor();
      }
      return transact(deps.unitOfWork, deps.dispatcher, async () => {
        const loaded = await loadDevice(deps.devices, command.deviceId);
        if (!loaded.ok) {
          return { outcome: loaded, touched: [] };
        }
        const device = loaded.value;
        if (device.subjectId !== command.actorId) {
          return {
            outcome: err(
              boundaryError(
                'boundary.device-access-denied',
                'Only the subject verifies a device with their own authenticator.',
                { actorId: command.actorId, subjectId: device.subjectId },
              ),
            ),
            touched: [],
          };
        }
        const challengePassed = await deps.authenticator.verify(
          device.id,
          command.actorId,
        );
        if (!challengePassed) {
          return {
            outcome: err(
              domainError(
                'conflict',
                'device.verification-failed',
                'The authenticator challenge did not pass.',
                { deviceId: device.id },
              ),
            ),
            touched: [],
          };
        }
        const expectedVersion = device.version;
        const verified = device.verify({
          eventId: deps.eventIds(),
          verifiedAt: deps.clock.now(),
        });
        if (!verified.ok) {
          return { outcome: verified, touched: [] };
        }
        const saved = await deps.devices.save(device, expectedVersion);
        if (!saved.ok) {
          return { outcome: saved, touched: [] };
        }
        return {
          outcome: ok({
            deviceId: device.id,
            trustLevel: device.trustLevel,
          }),
          touched: [device],
        };
      });
    },
  };
}

export function createRevokeDeviceHandler(
  deps: DeviceHandlerDeps,
): CommandHandler<RevokeDeviceCommand, RevokeDeviceResult> {
  return {
    handle: async (command) => {
      if (command.actorId.trim().length === 0) {
        return invalidActor();
      }
      return transact(deps.unitOfWork, deps.dispatcher, async () => {
        const loaded = await loadDevice(deps.devices, command.deviceId);
        if (!loaded.ok) {
          return { outcome: loaded, touched: [] };
        }
        const device = loaded.value;
        const isOwner = device.subjectId === command.actorId;
        if (
          !isOwner &&
          !(await deps.deviceAdmins.isDeviceAdmin(command.actorId))
        ) {
          return {
            outcome: err(
              boundaryError(
                'boundary.device-access-denied',
                'Only the subject or a device admin revokes a device.',
                { actorId: command.actorId, subjectId: device.subjectId },
              ),
            ),
            touched: [],
          };
        }
        const expectedVersion = device.version;
        const revoked = device.revoke({
          eventId: deps.eventIds(),
          revokedAt: deps.clock.now(),
        });
        if (!revoked.ok) {
          return { outcome: revoked, touched: [] };
        }
        const saved = await deps.devices.save(device, expectedVersion);
        if (!saved.ok) {
          return { outcome: saved, touched: [] };
        }
        return {
          outcome: ok({ deviceId: device.id, status: device.status }),
          touched: [device],
        };
      });
    },
  };
}
