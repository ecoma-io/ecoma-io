import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import {
  createInMemoryUnitOfWork,
  type DomainEventDispatcher,
} from '@workspace/executor-primitives';
import { Device } from '@workspace/device-business';
import { transact } from './transaction.ts';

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

function registeredDevice(): Device {
  const registered = Device.register({
    eventId: 'evt-1',
    subjectId: 'subject-1',
    fingerprint: 'fp-1',
    registeredAt: new Date('2026-12-12T10:00:00.000Z'),
  });
  if (!registered.ok) {
    throw new Error('fixture registration failed');
  }
  return registered.value;
}

describe('transact', () => {
  it('commits the outcome and dispatches the drained events on success', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const device = registeredDevice();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok({ deviceId: device.id }),
      touched: [device],
    }));

    expect(result).toMatchObject({
      ok: true,
      value: { deviceId: 'device:evt-1' },
    });
    expect(dispatcher.names).toEqual(['device:domain-event:device-registered']);
    expect(device.pullDomainEvents()).toHaveLength(0);
  });

  it('dispatches nothing when the outcome fails', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const device = registeredDevice();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: err(
        domainError('conflict', 'device.device-not-found', 'Missing device.'),
      ),
      touched: [device],
    }));

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'device.device-not-found' },
    });
    expect(dispatcher.names).toHaveLength(0);
    expect(device.pullDomainEvents()).toHaveLength(1);
  });

  it('propagates a unit-of-work failure without dispatching', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();

    const run = transact(unitOfWork, dispatcher, async () => {
      throw new Error('journal broke');
    });

    await expect(run).rejects.toThrow('journal broke');
    expect(dispatcher.names).toHaveLength(0);
  });

  it('dispatches an empty batch when nothing was touched', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok(undefined),
      touched: [],
    }));

    expect(result).toMatchObject({ ok: true });
    expect(dispatcher.names).toHaveLength(0);
  });
});
