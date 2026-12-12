import {
  domainError,
  err,
  ok,
  type Result,
} from '@workspace/business-primitives';
import type { QueryHandler } from '@workspace/executor-primitives';
import type { DeviceRepository } from '@workspace/device-business';
import { type DeviceAdminPort, boundaryError } from './ports.ts';
import type {
  DeviceInventoryStatement,
  DeviceSummaryView,
  DeviceTrustStatusView,
  GetDeviceTrustStatusQuery,
  ListDevicesBySubjectQuery,
} from './queries.ts';
import { loadDevice } from './device-handlers.ts';

export interface DeviceQueryHandlerDeps {
  readonly devices: DeviceRepository;
  readonly deviceAdmins: DeviceAdminPort;
}

export function createGetDeviceTrustStatusHandler(
  deps: DeviceQueryHandlerDeps,
): QueryHandler<GetDeviceTrustStatusQuery, DeviceTrustStatusView> {
  return {
    handle: async (query) => {
      const loaded = await loadDevice(deps.devices, query.deviceId);
      if (!loaded.ok) {
        return loaded;
      }
      const status = loaded.value.trustStatus();
      return ok({
        deviceId: status.deviceId,
        subjectId: status.subjectId,
        trustLevel: status.trustLevel,
        status: status.status,
        trusted: status.trusted,
        updatedAt: status.updatedAt,
      });
    },
  };
}

export function createListDevicesBySubjectHandler(
  deps: DeviceQueryHandlerDeps,
): QueryHandler<ListDevicesBySubjectQuery, DeviceInventoryStatement> {
  return {
    handle: async (query) => {
      if (query.actorId.trim().length === 0) {
        return invalidActor();
      }
      if (query.subjectId.trim().length === 0) {
        return invalidSubject();
      }
      const ownInventory = query.actorId === query.subjectId;
      if (
        !ownInventory &&
        !(await deps.deviceAdmins.isDeviceAdmin(query.actorId))
      ) {
        return err(
          boundaryError(
            'boundary.device-access-denied',
            'Only the device owner or a device admin may read a device inventory.',
            { actorId: query.actorId, subjectId: query.subjectId },
          ),
        );
      }
      const devices = await deps.devices.bySubject(query.subjectId);
      const views = devices.map((device): DeviceSummaryView => {
        const state = device.toState();
        return {
          deviceId: device.id,
          fingerprint: state.fingerprint,
          trustLevel: state.trustLevel,
          status: state.status,
          registeredAt: state.registeredAt,
          updatedAt: state.updatedAt,
        };
      });
      return ok({ subjectId: query.subjectId, devices: views });
    },
  };
}

function invalidActor(): Result<never> {
  return err(
    domainError(
      'validation',
      'device.invalid-actor',
      'A device query must name its actor.',
    ),
  );
}

function invalidSubject(): Result<never> {
  return err(
    domainError(
      'validation',
      'device.invalid-subject',
      'A device inventory query must name its subject.',
    ),
  );
}
