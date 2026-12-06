import { describe, expect, it, vi } from 'vitest';
import { cargoCommandSync, cargoMetadata, isExternal } from './cargo';
import type { Dependency } from '../models/cargo-metadata';

// Mock `execSync`: spec được viết với giả định môi trường không xác định,
// máy có cài cargo và cwd nằm trong Cargo workspace thật (repo này có root
// Cargo.toml) thì lệnh thật sẽ thành công và bắn test. Mock để path failure
// luôn đúng, bất kể môi trường.
vi.mock('node:child_process', () => ({
  execSync: vi.fn(() => {
    throw new Error('simulated cargo failure');
  }),
}));

const WORKSPACE_ROOT = '/workspace';

describe('isExternal', () => {
  it('treats registry and git sources as external', () => {
    expect(
      isExternal(
        {
          source: 'registry+https://github.com/rust-lang/crates.io-index',
        } as Dependency,
        WORKSPACE_ROOT,
      ),
    ).toBe(true);
    expect(
      isExternal(
        { source: 'git+https://example.com/repo' } as Dependency,
        WORKSPACE_ROOT,
      ),
    ).toBe(true);
  });

  it('treats path dependencies inside the workspace as internal', () => {
    expect(
      isExternal(
        { path: '/workspace/libs/core' } as Dependency,
        WORKSPACE_ROOT,
      ),
    ).toBe(false);
  });

  it('treats path dependencies outside the workspace as external', () => {
    expect(
      isExternal({ path: '/elsewhere/crate' } as Dependency, WORKSPACE_ROOT),
    ).toBe(true);
  });

  it('treats a dependency without source or path as internal', () => {
    expect(isExternal({} as Dependency, WORKSPACE_ROOT)).toBe(false);
  });
});

describe('cargoCommandSync', () => {
  it('reports failure without throwing when cargo invocation fails', () => {
    const result = cargoCommandSync('metadata --format-version=1', {
      stdio: 'pipe',
    });
    expect(result.success).toBe(false);
    // Upstream cast `as string` nhưng runtime là Error object từ execSync.
    expect(result.output).toBeInstanceOf(Error);
  });
});

describe('cargoMetadata', () => {
  it('returns null gracefully when cargo metadata fails', () => {
    expect(cargoMetadata()).toBeNull();
  });
});
