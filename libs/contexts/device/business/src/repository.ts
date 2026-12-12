import type { Result } from '@workspace/business-primitives';
import type { Device, DeviceState } from './device.ts';

export interface DeviceRecord {
  readonly state: DeviceState;
  readonly version: number;
}

export interface DeviceRepository {
  byId(id: string): Promise<Device | undefined>;
  bySubject(subjectId: string): Promise<readonly Device[]>;
  save(device: Device, expectedVersion: number): Promise<Result<void>>;
}
