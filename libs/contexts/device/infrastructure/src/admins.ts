import type { DeviceAdminPort } from '@workspace/device-executor';

export function createInMemoryDeviceAdmins(
  actorIds: readonly string[] = [],
): DeviceAdminPort {
  const admins = new Set(actorIds);
  return {
    isDeviceAdmin: (actorId) => Promise.resolve(admins.has(actorId)),
  };
}
