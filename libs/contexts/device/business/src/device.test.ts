import { describe, expect, it } from 'vitest';
import type { Result } from '@workspace/business-primitives';
import { Device } from './device.ts';
import { DeviceEvents } from './events.ts';

const at = new Date('2026-12-12T10:00:00.000Z');

function mustBeDevice(result: Result<Device>): Device {
  if (!result.ok) {
    throw new Error(`fixture failed: ${result.error.code}`);
  }
  return result.value;
}

function registeredNow(): Device {
  return mustBeDevice(
    Device.register({
      eventId: 'evt-register-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-1',
      registeredAt: at,
    }),
  );
}

function provisionedNow(): Device {
  return mustBeDevice(
    Device.provision({
      eventId: 'evt-provision-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-kiosk-1',
      provisionedAt: at,
    }),
  );
}

function verifiedDevice(): Device {
  const device = registeredNow();
  mustBeDevice(device.verify({ eventId: 'evt-verify-1', verifiedAt: at }));
  device.pullDomainEvents();
  return device;
}

function revokedDevice(): Device {
  const device = verifiedDevice();
  mustBeDevice(device.revoke({ eventId: 'evt-revoke-1', revokedAt: at }));
  device.pullDomainEvents();
  return device;
}

describe('Device registration', () => {
  it('starts a new device as active and unverified', () => {
    const device = registeredNow();

    expect(device).toMatchObject({
      id: 'device:evt-register-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-1',
      trustLevel: 'unverified',
      status: 'active',
    });
  });

  it('records device-registered as the first transition', () => {
    const device = registeredNow();

    const [event] = device.peekDomainEvents();
    expect(event?.name).toBe(DeviceEvents.deviceRegistered);
    expect(event?.aggregateVersion).toBe(1);
    expect(event?.payload).toMatchObject({
      deviceId: 'device:evt-register-1',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-1',
    });
  });

  it('refuses a registration without a source event', () => {
    const registered = Device.register({
      eventId: '  ',
      subjectId: 'subject-1',
      fingerprint: 'fp-laptop-1',
      registeredAt: at,
    });

    expect(registered).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-source-event' },
    });
  });

  it('refuses a registration without a subject', () => {
    const registered = Device.register({
      eventId: 'evt-register-1',
      subjectId: '',
      fingerprint: 'fp-laptop-1',
      registeredAt: at,
    });

    expect(registered).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-subject' },
    });
  });

  it('refuses a registration without a fingerprint', () => {
    const registered = Device.register({
      eventId: 'evt-register-1',
      subjectId: 'subject-1',
      fingerprint: '',
      registeredAt: at,
    });

    expect(registered).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-fingerprint' },
    });
  });
});

describe('Device verification', () => {
  it('raises trust from unverified to verified on a passing challenge', () => {
    const device = registeredNow();

    const verified = device.verify({ eventId: 'evt-verify-1', verifiedAt: at });

    expect(verified).toMatchObject({
      ok: true,
      value: { trustLevel: 'verified', status: 'active' },
    });
    expect(device.version).toBe(2);
  });

  it('records the verification transition with its challenge outcome', () => {
    const device = registeredNow();
    device.pullDomainEvents();
    mustBeDevice(device.verify({ eventId: 'evt-verify-1', verifiedAt: at }));

    const [event] = device.pullDomainEvents();
    expect(event?.name).toBe(DeviceEvents.deviceVerified);
    expect(event?.payload).toMatchObject({
      deviceId: 'device:evt-register-1',
      reverified: false,
    });
  });

  it('refuses a challenge on a device that is already trusted', () => {
    const device = verifiedDevice();

    const again = device.verify({ eventId: 'evt-verify-2', verifiedAt: at });

    expect(again).toMatchObject({
      ok: false,
      error: { code: 'device.already-trusted' },
    });
    expect(device.peekDomainEvents()).toHaveLength(0);
  });

  it('re-verifies a revoked device back to active and verified', () => {
    const device = revokedDevice();

    const verified = device.verify({ eventId: 'evt-verify-1', verifiedAt: at });

    expect(verified).toMatchObject({
      ok: true,
      value: { trustLevel: 'verified', status: 'active' },
    });
    const [event] = device.peekDomainEvents();
    expect(event?.payload).toMatchObject({
      deviceId: 'device:evt-register-1',
      reverified: true,
    });
  });
});

describe('Device provisioning', () => {
  it('enters the managed tier directly through org provisioning', () => {
    const device = provisionedNow();

    expect(device).toMatchObject({
      id: 'device:evt-provision-1',
      trustLevel: 'managed',
      status: 'active',
    });
    const [event] = device.peekDomainEvents();
    expect(event?.name).toBe(DeviceEvents.deviceProvisioned);
    expect(event?.aggregateVersion).toBe(1);
  });

  it('refuses provisioning without a subject or fingerprint', () => {
    const noSubject = Device.provision({
      eventId: 'evt-provision-1',
      subjectId: '',
      fingerprint: 'fp-kiosk-1',
      provisionedAt: at,
    });
    const noFingerprint = Device.provision({
      eventId: 'evt-provision-1',
      subjectId: 'subject-1',
      fingerprint: '',
      provisionedAt: at,
    });

    expect(noSubject).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-subject' },
    });
    expect(noFingerprint).toMatchObject({
      ok: false,
      error: { code: 'device.invalid-fingerprint' },
    });
  });
});

describe('Device revocation', () => {
  it('revokes an active device and emits device-revoked', () => {
    const device = registeredNow();
    device.pullDomainEvents();

    const revoked = device.revoke({ eventId: 'evt-revoke-1', revokedAt: at });

    expect(revoked).toMatchObject({
      ok: true,
      value: { status: 'revoked' },
    });
    const [event] = device.peekDomainEvents();
    expect(event?.name).toBe(DeviceEvents.deviceRevoked);
    expect(event?.payload).toMatchObject({
      deviceId: 'device:evt-register-1',
      subjectId: 'subject-1',
    });
  });

  it('refuses to revoke a device that is already revoked', () => {
    const device = revokedDevice();

    const again = device.revoke({ eventId: 'evt-revoke-2', revokedAt: at });

    expect(again).toMatchObject({
      ok: false,
      error: { code: 'device.device-revoked' },
    });
    expect(device.peekDomainEvents()).toHaveLength(0);
  });
});

describe('Device trust status view', () => {
  it('reports an unverified active device as untrusted', () => {
    const device = registeredNow();

    expect(device.trustStatus()).toEqual({
      deviceId: 'device:evt-register-1',
      subjectId: 'subject-1',
      trustLevel: 'unverified',
      status: 'active',
      trusted: false,
      updatedAt: at.toISOString(),
    });
  });

  it('reports a revoked device as untrusted regardless of tier', () => {
    const device = provisionedNow();
    mustBeDevice(device.revoke({ eventId: 'evt-revoke-1', revokedAt: at }));

    expect(device.trustStatus()).toMatchObject({
      trustLevel: 'managed',
      status: 'revoked',
      trusted: false,
    });
  });
});

describe('Device persistence round trip', () => {
  it('reconstitutes the full state and keeps the version', () => {
    const device = verifiedDevice();

    const restored = Device.reconstitute(device.toState(), device.version);

    expect(restored.id).toBe(device.id);
    expect(restored.version).toBe(device.version);
    expect(restored.trustStatus()).toEqual(device.trustStatus());
    expect(restored.fingerprint).toBe('fp-laptop-1');
    expect(restored.registeredAt).toEqual(at);
  });
});
