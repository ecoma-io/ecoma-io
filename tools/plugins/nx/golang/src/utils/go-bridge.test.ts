import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseGoList } from './go-bridge';

describe('parseGoList', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('extracts paths from a single import declaration', () => {
    expect(parseGoList('import "example.com/api/v1"')).toEqual([
      'example.com/api/v1',
    ]);
  });

  it('extracts paths from an import block', () => {
    expect(
      parseGoList('import (\n\t"fmt"\n\talias "example.com/libs/utils"\n)'),
    ).toEqual(['fmt', 'example.com/libs/utils']);
  });

  it('extracts paths from mixed single and block declarations', () => {
    expect(
      parseGoList('import "example.com/a"\n\nimport (\n\t"example.com/b"\n)\n'),
    ).toEqual(['example.com/a', 'example.com/b']);
  });

  it('returns an empty list when there are no imports', () => {
    expect(parseGoList('package main\n\nfunc main() {}\n')).toEqual([]);
  });
});

describe('getGoModules', () => {
  it('throws when Go is unavailable and failing loudly', async () => {
    const { getGoModules } = await import('./go-bridge');
    vi.stubEnv('PATH', '/nonexistent-go-binary-dir');
    expect(() => getGoModules(process.cwd(), false)).toThrow(/Command failed/u);
  });

  it('returns an empty string when Go is unavailable and failing silently', async () => {
    const { getGoModules } = await import('./go-bridge');
    vi.stubEnv('PATH', '/nonexistent-go-binary-dir');
    expect(getGoModules(process.cwd(), true)).toBe('');
  });
});
