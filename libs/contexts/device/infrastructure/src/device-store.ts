import { domainError, err, ok } from '@workspace/business-primitives';
import type { KeyValueStore } from '@workspace/executor-primitives';
import { Device } from '@workspace/device-business';
import type {
  DeviceRecord,
  DeviceRepository,
} from '@workspace/device-business';

export function createInMemoryDeviceRepository(
  store: KeyValueStore<DeviceRecord>,
): DeviceRepository {
  return {
    byId: (id) => {
      const record = store.get(id);
      const device =
        record !== undefined
          ? Device.reconstitute(record.state, record.version)
          : undefined;
      return Promise.resolve(device);
    },
    bySubject: (subjectId) =>
      Promise.resolve(
        store
          .keys()
          .map((key) => store.get(key))
          .filter(
            (record): record is DeviceRecord =>
              record?.state.subjectId === subjectId,
          )
          .map((record) => Device.reconstitute(record.state, record.version)),
      ),
    save: (device, expectedVersion) => {
      const stored = store.get(device.id);
      if (stored === undefined && expectedVersion !== 0) {
        return Promise.resolve(
          err(
            domainError(
              'conflict',
              'device.concurrent-change',
              'The device was created concurrently; the stale write was rejected.',
              { deviceId: device.id },
            ),
          ),
        );
      }
      if (stored !== undefined && stored.version !== expectedVersion) {
        return Promise.resolve(
          err(
            domainError(
              'conflict',
              'device.concurrent-change',
              'The device changed concurrently; the stale write was rejected.',
              { deviceId: device.id },
            ),
          ),
        );
      }
      store.set(device.id, {
        state: device.toState(),
        version: device.version,
      });
      return Promise.resolve(ok(undefined));
    },
  };
}
