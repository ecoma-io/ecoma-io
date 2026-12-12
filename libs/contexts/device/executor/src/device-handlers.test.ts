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
import type {
  ProvisionDeviceCommand,
  RegisterDeviceCommand,
  RevokeDeviceCommand,
  VerifyDeviceCommand,
} from './commands.ts';
import type {
  DeviceAdminPort,
  DeviceAuthenticatorPort,
  OrgAuthorityPort,
} from './ports.ts';
import {
  createProvisionDeviceHandler,
  createRegisterDeviceHandler,
  createRevokeDeviceHandler,
  createVerifyDeviceHandler,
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

interface DeviceRepoDouble extends DeviceRepository {
  failNextSave(): void;
}

function deviceRepo(): DeviceRepoDouble {
  const records = new Map<string, { state: DeviceState; version: number }>();
  let failNext = false;
  const conflict = () =>
    err(
      domainError(
        'conflict',
        'device.concurrent-change',
        'A concurrent change won the race.',
      ),
    );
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
      if (failNext) {
        failNext = false;
        return conflict();
      }
      const stored = records.get(device.id);
      if (stored === undefined) {
        if (expectedVersion !== 0) {
          return conflict();
        }
      } else if (stored.version !== expectedVersion) {
        return conflict();
      }
      records.set(device.id, {
        state: device.toState(),
        version: device.version,
      });
      return ok(undefined);
    },
    failNextSave: () => {
      failNext = true;
    },
  };
}

function world(
  options: {
    authenticatorPasses?: boolean;
    orgAuthorityAllows?: boolean;
    deviceAdmins?: readonly string[];
  } = {},
) {
  const repo = deviceRepo();
  const authenticator: DeviceAuthenticatorPort = {
    verify: async () => options.authenticatorPasses ?? true,
  };
  const orgAuthorities: OrgAuthorityPort = {
    canProvision: async () => options.orgAuthorityAllows ?? false,
  };
  const deviceAdmins: DeviceAdminPort = {
    isDeviceAdmin: async (actorId) =>
      (options.deviceAdmins ?? []).includes(actorId),
  };
  let eventSeq = 0;
  const dispatcher = recordingDispatcher();
  const deps: DeviceHandlerDeps = {
    devices: repo,
    authenticator,
    orgAuthorities,
    deviceAdmins,
    unitOfWork: createInMemoryUnitOfWork(),
    dispatcher,
    clock,
    eventIds: () => {
      eventSeq += 1;
      return `evt-gen-${eventSeq}`;
    },
  };
  return { deps, repo, dispatcher };
}

function mustBeOk<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`expected ok, got ${result.error.code}`);
  }
  return result.value;
}

function registerCommand(
  overrides: Partial<RegisterDeviceCommand> = {},
): RegisterDeviceCommand {
  return {
    kind: 'command',
    name: 'register-device',
    eventId: 'reg-evt-1',
    actorId: 'subject-1',
    subjectId: 'subject-1',
    fingerprint: 'fp-1',
    ...overrides,
  };
}

function provisionCommand(
  overrides: Partial<ProvisionDeviceCommand> = {},
): ProvisionDeviceCommand {
  return {
    kind: 'command',
    name: 'provision-device',
    eventId: 'prv-evt-1',
    actorId: 'subject-1',
    subjectId: 'subject-1',
    fingerprint: 'fp-managed',
    ...overrides,
  };
}

function verifyCommand(
  overrides: Partial<VerifyDeviceCommand> = {},
): VerifyDeviceCommand {
  return {
    kind: 'command',
    name: 'verify-device',
    actorId: 'subject-1',
    deviceId: 'device:reg-evt-1',
    ...overrides,
  };
}

function revokeCommand(
  overrides: Partial<RevokeDeviceCommand> = {},
): RevokeDeviceCommand {
  return {
    kind: 'command',
    name: 'revoke-device',
    actorId: 'subject-1',
    deviceId: 'device:reg-evt-1',
    ...overrides,
  };
}

async function registeredThrough(deps: DeviceHandlerDeps): Promise<void> {
  const result =
    await createRegisterDeviceHandler(deps).handle(registerCommand());
  mustBeOk(result);
}

describe('register-device handler', () => {
  it('registers an unverified device and dispatches the registration event', async () => {
    const { deps, repo, dispatcher } = world();

    const result = mustBeOk(
      await createRegisterDeviceHandler(deps).handle(registerCommand()),
    );

    expect(result).toEqual({
      applied: true,
      deviceId: 'device:reg-evt-1',
      trustLevel: 'unverified',
    });
    const stored = await repo.byId('device:reg-evt-1');
    expect(stored?.trustStatus()).toMatchObject({
      trustLevel: 'unverified',
      status: 'active',
      trusted: false,
    });
    expect(dispatcher.names).toEqual(['device:domain-event:device-registered']);
  });

  it('replays the same source event idempotently without a second device', async () => {
    const { deps, repo, dispatcher } = world();
    const handler = createRegisterDeviceHandler(deps);
    await handler.handle(registerCommand());

    const replay = mustBeOk(await handler.handle(registerCommand()));

    expect(replay).toEqual({
      applied: false,
      deviceId: 'device:reg-evt-1',
      trustLevel: 'unverified',
    });
    expect(await repo.bySubject('subject-1')).toHaveLength(1);
    expect(dispatcher.names).toHaveLength(1);
  });

  it('rejects a blank source event id', async () => {
    const { deps, dispatcher } = world();

    const result = await createRegisterDeviceHandler(deps).handle(
      registerCommand({ eventId: '  ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-source-event' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('rejects a command without a named actor', async () => {
    const { deps, dispatcher } = world();

    const result = await createRegisterDeviceHandler(deps).handle(
      registerCommand({ actorId: ' ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-actor' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('refuses an actor registering a device for another subject', async () => {
    const { deps, dispatcher } = world();

    const result = await createRegisterDeviceHandler(deps).handle(
      registerCommand({ actorId: 'stranger-1' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.device-access-denied' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('surfaces a repository conflict without dispatching events', async () => {
    const { deps, repo, dispatcher } = world();
    repo.failNextSave();

    const result =
      await createRegisterDeviceHandler(deps).handle(registerCommand());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.concurrent-change' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });
});

describe('provision-device handler', () => {
  it('provisions a managed device for an authorized org authority', async () => {
    const { deps, repo, dispatcher } = world({ orgAuthorityAllows: true });

    const result = mustBeOk(
      await createProvisionDeviceHandler(deps).handle(provisionCommand()),
    );

    expect(result).toEqual({
      applied: true,
      deviceId: 'device:prv-evt-1',
      trustLevel: 'managed',
    });
    const stored = await repo.byId('device:prv-evt-1');
    expect(stored?.trustStatus()).toMatchObject({
      trustLevel: 'managed',
      trusted: true,
    });
    expect(dispatcher.names).toEqual([
      'device:domain-event:device-provisioned',
    ]);
  });

  it('replays the same provisioning event idempotently', async () => {
    const { deps, dispatcher } = world({ orgAuthorityAllows: true });
    const handler = createProvisionDeviceHandler(deps);
    await handler.handle(provisionCommand());

    const replay = mustBeOk(await handler.handle(provisionCommand()));

    expect(replay).toMatchObject({ applied: false });
    expect(dispatcher.names).toHaveLength(1);
  });

  it('refuses provisioning when the org authority denies the actor', async () => {
    const { deps, dispatcher } = world({ orgAuthorityAllows: false });

    const result = await createProvisionDeviceHandler(deps).handle(
      provisionCommand({ actorId: 'unknown-admin' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.provision-not-authorized' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('rejects a blank subject id', async () => {
    const { deps, dispatcher } = world({ orgAuthorityAllows: true });

    const result = await createProvisionDeviceHandler(deps).handle(
      provisionCommand({ subjectId: '  ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-subject' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });
});

describe('verify-device handler', () => {
  it('raises an unverified device to verified through a passing challenge', async () => {
    const { deps, dispatcher } = world();
    await registeredThrough(deps);

    const result = mustBeOk(
      await createVerifyDeviceHandler(deps).handle(verifyCommand()),
    );

    expect(result).toEqual({
      deviceId: 'device:reg-evt-1',
      trustLevel: 'verified',
    });
    expect(dispatcher.names).toEqual([
      'device:domain-event:device-registered',
      'device:domain-event:device-verified',
    ]);
  });

  it('refuses a stranger verifying someone else device', async () => {
    const { deps, dispatcher } = world();
    await registeredThrough(deps);

    const result = await createVerifyDeviceHandler(deps).handle(
      verifyCommand({ actorId: 'stranger-1' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.device-access-denied' },
    });
    expect(dispatcher.names).toEqual(['device:domain-event:device-registered']);
  });

  it('fails the verification when the authenticator challenge does not pass', async () => {
    const { deps, dispatcher } = world({ authenticatorPasses: false });
    await registeredThrough(deps);

    const result =
      await createVerifyDeviceHandler(deps).handle(verifyCommand());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.verification-failed' },
    });
    expect(dispatcher.names).toEqual(['device:domain-event:device-registered']);
  });

  it('rejects a device reference outside the device domain id shape', async () => {
    const { deps, dispatcher } = world();
    await registeredThrough(deps);

    const result = await createVerifyDeviceHandler(deps).handle(
      verifyCommand({ deviceId: 'not-a-device-id' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-device-id' },
    });
    expect(dispatcher.names).toEqual(['device:domain-event:device-registered']);
  });

  it('reports a missing device as a conflict', async () => {
    const { deps, dispatcher } = world();

    const result = await createVerifyDeviceHandler(deps).handle(
      verifyCommand({ deviceId: 'device:missing-evt' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.device-not-found' },
    });
    expect(dispatcher.names).toHaveLength(0);
  });

  it('rejects a command without a named actor', async () => {
    const { deps } = world();

    const result = await createVerifyDeviceHandler(deps).handle(
      verifyCommand({ actorId: ' ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-actor' },
    });
  });
});

describe('revoke-device handler', () => {
  it('lets the owner revoke an active device and dispatches the revocation event', async () => {
    const { deps, dispatcher } = world();
    await registeredThrough(deps);

    const result = mustBeOk(
      await createRevokeDeviceHandler(deps).handle(revokeCommand()),
    );

    expect(result).toEqual({
      deviceId: 'device:reg-evt-1',
      status: 'revoked',
    });
    expect(dispatcher.names).toEqual([
      'device:domain-event:device-registered',
      'device:domain-event:device-revoked',
    ]);
  });

  it('lets a device admin revoke a device of another subject', async () => {
    const { deps, dispatcher } = world({
      deviceAdmins: ['fleet-admin-1'],
    });
    await registeredThrough(deps);

    const result = mustBeOk(
      await createRevokeDeviceHandler(deps).handle(
        revokeCommand({ actorId: 'fleet-admin-1' }),
      ),
    );

    expect(result).toMatchObject({ status: 'revoked' });
    expect(dispatcher.names).toEqual([
      'device:domain-event:device-registered',
      'device:domain-event:device-revoked',
    ]);
  });

  it('refuses a stranger who is neither owner nor device admin', async () => {
    const { deps, dispatcher } = world();
    await registeredThrough(deps);

    const result = await createRevokeDeviceHandler(deps).handle(
      revokeCommand({ actorId: 'stranger-1' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.device-access-denied' },
    });
    expect(dispatcher.names).toEqual(['device:domain-event:device-registered']);
  });

  it('rejects a second revocation of an already revoked device', async () => {
    const { deps } = world();
    const handler = createRevokeDeviceHandler(deps);
    await registeredThrough(deps);
    mustBeOk(await handler.handle(revokeCommand()));

    const result = await handler.handle(revokeCommand());

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.device-revoked' },
    });
  });

  it('rejects a command without a named actor', async () => {
    const { deps } = world();

    const result = await createRevokeDeviceHandler(deps).handle(
      revokeCommand({ actorId: ' ' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-actor' },
    });
  });
});
