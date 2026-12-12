import { describe, expect, it } from 'vitest';
import {
  domainError,
  err,
  ok,
  type Result,
} from '@workspace/business-primitives';
import {
  createInMemoryUnitOfWork,
  type Clock,
  type DomainEventDispatcher,
} from '@workspace/executor-primitives';
import {
  Device,
  type DeviceRepository,
  type DeviceState,
} from '@workspace/device-business';
import type { DeviceAdminPort } from './ports.ts';
import {
  createGetDeviceTrustStatusHandler,
  createListDevicesBySubjectHandler,
  type DeviceQueryHandlerDeps,
} from './query-handlers.ts';
import {
  createRegisterDeviceHandler,
  type DeviceHandlerDeps,
} from './device-handlers.ts';

const now = new Date('2026-12-12T10:00:00.000Z');
const clock: Clock = { now: () => new Date(now.getTime()) };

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

function mustBeStatement<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`expected ok, got ${result.error.code}`);
  }
  return result.value;
}

interface DeviceRepoDouble extends DeviceRepository {
  seed(state: DeviceState, version: number): void;
}

function deviceRepo(): DeviceRepoDouble {
  const records = new Map<string, { state: DeviceState; version: number }>();
  return {
    byId: async (id) => {
      const record = records.get(id);
      return record === undefined
        ? undefined
        : Device.reconstitute(record.state, record.version);
    },
    bySubject: async (subjectId) =>
      [...records.values()]
        .filter((record) => record.state.subjectId === subjectId)
        .map((record) => Device.reconstitute(record.state, record.version)),
    save: async (device, expectedVersion) => {
      const stored = records.get(device.id);
      const stale =
        stored === undefined
          ? expectedVersion !== 0
          : stored.version !== expectedVersion;
      if (stale) {
        return err(
          domainError(
            'conflict',
            'device.concurrent-change',
            'A concurrent change won the race.',
          ),
        );
      }
      records.set(device.id, {
        state: device.toState(),
        version: device.version,
      });
      return ok(undefined);
    },
    seed: (state, version) => {
      records.set(`device:${state.deviceIdValue}`, { state, version });
    },
  };
}

function world(options: { deviceAdmins?: readonly string[] } = {}) {
  const repo = deviceRepo();
  const deviceAdmins: DeviceAdminPort = {
    isDeviceAdmin: async (actorId) =>
      (options.deviceAdmins ?? []).includes(actorId),
  };
  const queryDeps: DeviceQueryHandlerDeps = { devices: repo, deviceAdmins };
  const commandDeps: DeviceHandlerDeps = {
    devices: repo,
    authenticator: { verify: async () => true },
    orgAuthorities: { canProvision: async () => true },
    deviceAdmins,
    unitOfWork: createInMemoryUnitOfWork(),
    dispatcher: recordingDispatcher(),
    clock,
    eventIds: () => 'evt-gen-1',
  };
  return { queryDeps, commandDeps, repo };
}

function registeredState(
  eventId: string,
  subjectId: string,
  trustLevel: 'unverified' | 'verified' | 'managed',
): DeviceState {
  return {
    deviceIdValue: eventId,
    subjectId,
    fingerprint: `fp-${eventId}`,
    trustLevel,
    status: 'active',
    registeredAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

describe('get-device-trust-status handler', () => {
  it('reports the trust status of a stored device', async () => {
    const { queryDeps, commandDeps } = world();
    await createRegisterDeviceHandler(commandDeps).handle({
      kind: 'command',
      name: 'register-device',
      eventId: 'reg-evt-1',
      actorId: 'subject-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-1',
    });

    const result = await createGetDeviceTrustStatusHandler(queryDeps).handle({
      kind: 'query',
      name: 'get-device-trust-status',
      deviceId: 'device:reg-evt-1',
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        deviceId: 'device:reg-evt-1',
        subjectId: 'subject-1',
        trustLevel: 'unverified',
        status: 'active',
        trusted: false,
        updatedAt: now.toISOString(),
      },
    });
  });

  it('rejects a device reference outside the device domain id shape', async () => {
    const { queryDeps } = world();

    const result = await createGetDeviceTrustStatusHandler(queryDeps).handle({
      kind: 'query',
      name: 'get-device-trust-status',
      deviceId: 'not-a-device-id',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-device-id' },
    });
  });

  it('reports a missing device as a conflict', async () => {
    const { queryDeps } = world();

    const result = await createGetDeviceTrustStatusHandler(queryDeps).handle({
      kind: 'query',
      name: 'get-device-trust-status',
      deviceId: 'device:missing-evt',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.device-not-found' },
    });
  });
});

describe('list-devices-by-subject handler', () => {
  it('lets the owner read their own device inventory', async () => {
    const { queryDeps, repo } = world();
    repo.seed(registeredState('reg-evt-1', 'subject-1', 'unverified'), 1);
    repo.seed(registeredState('reg-evt-2', 'subject-1', 'managed'), 1);

    const result = await createListDevicesBySubjectHandler(queryDeps).handle({
      kind: 'query',
      name: 'list-devices-by-subject',
      actorId: 'subject-1',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: true,
      value: { subjectId: 'subject-1' },
    });
    const statement = mustBeStatement(result);
    expect(statement.devices.map((device) => device.deviceId)).toEqual([
      'device:reg-evt-1',
      'device:reg-evt-2',
    ]);
  });

  it('lets a device admin read the inventory of another subject', async () => {
    const { queryDeps, repo } = world({ deviceAdmins: ['fleet-admin-1'] });
    repo.seed(registeredState('reg-evt-1', 'subject-1', 'verified'), 1);

    const result = await createListDevicesBySubjectHandler(queryDeps).handle({
      kind: 'query',
      name: 'list-devices-by-subject',
      actorId: 'fleet-admin-1',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        subjectId: 'subject-1',
        devices: [
          {
            deviceId: 'device:reg-evt-1',
            trustLevel: 'verified',
            status: 'active',
          },
        ],
      },
    });
  });

  it('refuses a stranger reading the inventory of another subject', async () => {
    const { queryDeps, repo } = world();
    repo.seed(registeredState('reg-evt-1', 'subject-1', 'unverified'), 1);

    const result = await createListDevicesBySubjectHandler(queryDeps).handle({
      kind: 'query',
      name: 'list-devices-by-subject',
      actorId: 'stranger-1',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.device-access-denied' },
    });
  });

  it('rejects a query without a named actor', async () => {
    const { queryDeps } = world();

    const result = await createListDevicesBySubjectHandler(queryDeps).handle({
      kind: 'query',
      name: 'list-devices-by-subject',
      actorId: ' ',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-actor' },
    });
  });

  it('rejects a query without a named subject', async () => {
    const { queryDeps } = world();

    const result = await createListDevicesBySubjectHandler(queryDeps).handle({
      kind: 'query',
      name: 'list-devices-by-subject',
      actorId: 'subject-1',
      subjectId: '  ',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-subject' },
    });
  });
});
