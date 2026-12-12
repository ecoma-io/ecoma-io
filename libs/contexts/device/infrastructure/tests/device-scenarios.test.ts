import { describe, expect, it } from 'vitest';
import {
  createInMemoryUnitOfWork,
  type Clock,
  type DomainEventDispatcher,
} from '@workspace/executor-primitives';
import type { Device, DeviceRecord } from '@workspace/device-business';
import {
  createGetDeviceTrustStatusHandler,
  createListDevicesBySubjectHandler,
  createProvisionDeviceHandler,
  createRegisterDeviceHandler,
  createRevokeDeviceHandler,
  createVerifyDeviceHandler,
  type DeviceHandlerDeps,
  type DeviceQueryHandlerDeps,
  type ProvisionDeviceCommand,
  type RegisterDeviceCommand,
  type RevokeDeviceCommand,
  type VerifyDeviceCommand,
} from '@workspace/device-executor';
import { createInMemoryDeviceRepository } from '../src/device-store';
import { createInMemoryDeviceAdmins } from '../src/admins';
import { createInMemoryAuthenticator } from '../src/authenticator';
import { createInMemoryOrgAuthorities } from '../src/authorities';

const bootTime = new Date('2026-12-12T10:00:00.000Z');

function recordingDispatcher(): DomainEventDispatcher & {
  readonly names: string[];
} {
  const names: string[] = [];
  return {
    names,
    dispatch: async (events) => {
      names.push(...events.map((event) => event.name));
    },
  };
}

function createWorld(
  options: {
    authenticatorFailingDeviceIds?: readonly string[];
    provisioningActorId?: string;
    deviceAdminIds?: readonly string[];
  } = {},
) {
  const unitOfWork = createInMemoryUnitOfWork<DeviceRecord>();
  const devices = createInMemoryDeviceRepository(unitOfWork.store);
  const authenticator = createInMemoryAuthenticator(
    options.authenticatorFailingDeviceIds ?? [],
  );
  const orgAuthorities = createInMemoryOrgAuthorities(
    options.provisioningActorId === undefined
      ? []
      : [{ actorId: options.provisioningActorId, subjectId: 'subject-1' }],
  );
  const deviceAdmins = createInMemoryDeviceAdmins(options.deviceAdminIds ?? []);
  let instant = bootTime.getTime();
  const clock: Clock = { now: () => new Date(instant) };
  const advance = (ms: number) => {
    instant += ms;
  };
  let eventSeq = 0;
  const dispatcher = recordingDispatcher();
  const deps: DeviceHandlerDeps = {
    devices,
    authenticator,
    orgAuthorities,
    deviceAdmins,
    unitOfWork,
    dispatcher,
    clock,
    eventIds: () => {
      eventSeq += 1;
      return `evt-gen-${eventSeq}`;
    },
  };
  const queryDeps: DeviceQueryHandlerDeps = { devices, deviceAdmins };
  return {
    register: (command: RegisterDeviceCommand) =>
      createRegisterDeviceHandler(deps).handle(command),
    provision: (command: ProvisionDeviceCommand) =>
      createProvisionDeviceHandler(deps).handle(command),
    verify: (command: VerifyDeviceCommand) =>
      createVerifyDeviceHandler(deps).handle(command),
    revoke: (command: RevokeDeviceCommand) =>
      createRevokeDeviceHandler(deps).handle(command),
    trustStatus: (deviceId: string) =>
      createGetDeviceTrustStatusHandler(queryDeps).handle({
        kind: 'query',
        name: 'get-device-trust-status',
        deviceId,
      }),
    inventoryOf: (actorId: string, subjectId: string) =>
      createListDevicesBySubjectHandler(queryDeps).handle({
        kind: 'query',
        name: 'list-devices-by-subject',
        actorId,
        subjectId,
      }),
    dispatcher,
    devices,
    saveInTransaction: (device: Device, expectedVersion: number) =>
      unitOfWork.withTransaction(() => devices.save(device, expectedVersion)),
    advance,
  };
}

function registerCommand(
  overrides: Partial<{
    eventId: string;
    actorId: string;
    subjectId: string;
    fingerprint: string;
  }> = {},
): RegisterDeviceCommand {
  return {
    kind: 'command' as const,
    name: 'register-device',
    eventId: 'reg-evt-1',
    actorId: 'subject-1',
    subjectId: 'subject-1',
    fingerprint: 'fp-phone-1',
    ...overrides,
  };
}

function mustExist<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('fixture value must exist');
  }
  return value;
}

function mustRevoke(device: Device, eventId: string, revokedAt: Date): void {
  const revoked = device.revoke({ eventId, revokedAt });
  if (!revoked.ok) {
    throw new Error('fixture revocation must succeed');
  }
}

describe('new device step-up scenario dv01', () => {
  it('walks a registered device from unverified to trusted through the authenticator', async () => {
    const world = createWorld();

    const registered = await world.register(registerCommand());
    expect(registered).toMatchObject({
      ok: true,
      value: {
        applied: true,
        deviceId: 'device:reg-evt-1',
        trustLevel: 'unverified',
      },
    });

    const beforeVerification = await world.trustStatus('device:reg-evt-1');
    expect(beforeVerification).toMatchObject({
      ok: true,
      value: { trustLevel: 'unverified', status: 'active', trusted: false },
    });

    world.advance(1_000);
    const verified = await world.verify({
      kind: 'command',
      name: 'verify-device',
      actorId: 'subject-1',
      deviceId: 'device:reg-evt-1',
    });
    expect(verified).toMatchObject({
      ok: true,
      value: { deviceId: 'device:reg-evt-1', trustLevel: 'verified' },
    });

    const afterVerification = await world.trustStatus('device:reg-evt-1');
    expect(afterVerification).toMatchObject({
      ok: true,
      value: { trustLevel: 'verified', status: 'active', trusted: true },
    });
    expect(world.dispatcher.names).toEqual([
      'device:domain-event:device-registered',
      'device:domain-event:device-verified',
    ]);
  });

  it('fails the step-up when the authenticator challenge does not pass', async () => {
    const world = createWorld({
      authenticatorFailingDeviceIds: ['device:reg-evt-1'],
    });
    await world.register(registerCommand());

    const failed = await world.verify({
      kind: 'command',
      name: 'verify-device',
      actorId: 'subject-1',
      deviceId: 'device:reg-evt-1',
    });

    expect(failed).toMatchObject({
      ok: false,
      error: { code: 'device.verification-failed' },
    });
    const status = await world.trustStatus('device:reg-evt-1');
    expect(status).toMatchObject({
      ok: true,
      value: { trustLevel: 'unverified', trusted: false },
    });
  });
});

describe('revoked device denial scenario dv02', () => {
  it('denies a revoked device and restores trust only through re-verification', async () => {
    const world = createWorld();
    await world.register(registerCommand());
    world.advance(1_000);
    const revoked = await world.revoke({
      kind: 'command',
      name: 'revoke-device',
      actorId: 'subject-1',
      deviceId: 'device:reg-evt-1',
    });
    expect(revoked).toMatchObject({
      ok: true,
      value: { deviceId: 'device:reg-evt-1', status: 'revoked' },
    });

    const denied = await world.trustStatus('device:reg-evt-1');
    expect(denied).toMatchObject({
      ok: true,
      value: { status: 'revoked', trustLevel: 'unverified', trusted: false },
    });

    world.advance(1_000);
    const reverified = await world.verify({
      kind: 'command',
      name: 'verify-device',
      actorId: 'subject-1',
      deviceId: 'device:reg-evt-1',
    });
    expect(reverified).toMatchObject({
      ok: true,
      value: { deviceId: 'device:reg-evt-1', trustLevel: 'verified' },
    });
    const restored = await world.trustStatus('device:reg-evt-1');
    expect(restored).toMatchObject({
      ok: true,
      value: { status: 'active', trustLevel: 'verified', trusted: true },
    });
    expect(world.dispatcher.names).toEqual([
      'device:domain-event:device-registered',
      'device:domain-event:device-revoked',
      'device:domain-event:device-verified',
    ]);
  });
});

describe('managed provisioning scenario', () => {
  it('provisions a device directly at the managed trust level for an org authority', async () => {
    const world = createWorld({ provisioningActorId: 'it-admin-1' });

    const provisioned = await world.provision({
      kind: 'command',
      name: 'provision-device',
      eventId: 'prv-evt-1',
      actorId: 'it-admin-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-mdm',
    });

    expect(provisioned).toMatchObject({
      ok: true,
      value: {
        applied: true,
        deviceId: 'device:prv-evt-1',
        trustLevel: 'managed',
      },
    });
    const status = await world.trustStatus('device:prv-evt-1');
    expect(status).toMatchObject({
      ok: true,
      value: { trustLevel: 'managed', status: 'active', trusted: true },
    });
    expect(world.dispatcher.names).toEqual([
      'device:domain-event:device-provisioned',
    ]);
  });

  it('replays the same provisioning event idempotently', async () => {
    const world = createWorld({ provisioningActorId: 'it-admin-1' });
    const command: ProvisionDeviceCommand = {
      kind: 'command',
      name: 'provision-device',
      eventId: 'prv-evt-1',
      actorId: 'it-admin-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-mdm',
    };
    await world.provision(command);

    const replay = await world.provision(command);

    expect(replay).toMatchObject({
      ok: true,
      value: { applied: false, deviceId: 'device:prv-evt-1' },
    });
    expect(world.dispatcher.names).toEqual([
      'device:domain-event:device-provisioned',
    ]);
  });

  it('refuses provisioning when the actor holds no org authority for the subject', async () => {
    const world = createWorld();

    const denied = await world.provision({
      kind: 'command',
      name: 'provision-device',
      eventId: 'prv-evt-1',
      actorId: 'unknown-admin',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-mdm',
    });

    expect(denied).toMatchObject({
      ok: false,
      error: { code: 'boundary.provision-not-authorized' },
    });
    expect(world.dispatcher.names).toHaveLength(0);
  });
});

describe('optimistic concurrency on the device store', () => {
  it('rejects a save whose expected version lost a race against a concurrent change', async () => {
    const world = createWorld();
    await world.register(registerCommand());

    const left = mustExist(await world.devices.byId('device:reg-evt-1'));
    const right = mustExist(await world.devices.byId('device:reg-evt-1'));
    const leftVersion = left.version;
    mustRevoke(left, 'evt-race-left', new Date(bootTime.getTime() + 5_000));
    const savedLeft = await world.saveInTransaction(left, leftVersion);
    expect(savedLeft).toMatchObject({ ok: true });

    mustRevoke(right, 'evt-race-right', new Date(bootTime.getTime() + 6_000));
    const savedStale = await world.saveInTransaction(right, leftVersion);
    expect(savedStale).toMatchObject({
      ok: false,
      error: { code: 'device.concurrent-change' },
    });
  });
});

describe('device access gates', () => {
  it('refuses an actor registering a device for another subject', async () => {
    const world = createWorld();

    const denied = await world.register(
      registerCommand({ actorId: 'stranger-1' }),
    );

    expect(denied).toMatchObject({
      ok: false,
      error: { code: 'boundary.device-access-denied' },
    });
  });

  it('refuses a stranger revoking a device without admin rights', async () => {
    const world = createWorld({ deviceAdminIds: [] });
    await world.register(registerCommand());

    const denied = await world.revoke({
      kind: 'command',
      name: 'revoke-device',
      actorId: 'stranger-1',
      deviceId: 'device:reg-evt-1',
    });

    expect(denied).toMatchObject({
      ok: false,
      error: { code: 'boundary.device-access-denied' },
    });
  });

  it('lets a device admin revoke a device of another subject', async () => {
    const world = createWorld({ deviceAdminIds: ['fleet-admin-1'] });
    await world.register(registerCommand());

    const revoked = await world.revoke({
      kind: 'command',
      name: 'revoke-device',
      actorId: 'fleet-admin-1',
      deviceId: 'device:reg-evt-1',
    });

    expect(revoked).toMatchObject({
      ok: true,
      value: { status: 'revoked' },
    });
  });

  it('reports a trust status query for a missing device as a conflict', async () => {
    const world = createWorld();

    const missing = await world.trustStatus('device:missing-evt');

    expect(missing).toMatchObject({
      ok: false,
      error: { code: 'device.device-not-found' },
    });
  });

  it('lists a subject inventory for the owner and filters it per device', async () => {
    const world = createWorld();
    await world.register(registerCommand());
    await world.register(
      registerCommand({ eventId: 'reg-evt-2', fingerprint: 'fp-tablet-1' }),
    );

    const inventory = await world.inventoryOf('subject-1', 'subject-1');

    expect(inventory).toMatchObject({
      ok: true,
      value: {
        subjectId: 'subject-1',
        devices: [
          {
            deviceId: 'device:reg-evt-1',
            fingerprint: 'fp-phone-1',
            trustLevel: 'unverified',
            status: 'active',
          },
          {
            deviceId: 'device:reg-evt-2',
            fingerprint: 'fp-tablet-1',
            trustLevel: 'unverified',
            status: 'active',
          },
        ],
      },
    });
  });
});
