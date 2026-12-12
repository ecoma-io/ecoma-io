import type { DeviceAuthenticatorPort } from '@workspace/device-executor';

export function createInMemoryAuthenticator(
  failingDeviceIds: readonly string[] = [],
): DeviceAuthenticatorPort {
  const failing = new Set(failingDeviceIds);
  return {
    verify: (deviceId) => Promise.resolve(!failing.has(deviceId)),
  };
}
