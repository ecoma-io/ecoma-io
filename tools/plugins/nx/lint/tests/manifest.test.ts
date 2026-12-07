import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { MANIFEST_PATH, loadManifest, toolConfigGlobs } from '../src/manifest';
import { cleanupTempDirs, createFixture } from '../src/testing';

// Path tới manifest thật của workspace, pin ở parity test cuối file.
const REAL_MANIFEST = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../..',
  MANIFEST_PATH,
);

function writeManifest(root: string, content: string): void {
  const fullPath = join(root, MANIFEST_PATH);
  mkdirSync(dirname(fullPath), { recursive: true });
  writeFileSync(fullPath, content);
}

afterEach(cleanupTempDirs);

describe('loadManifest', () => {
  it('reads and caches the manifest per workspace root', () => {
    const dir = createFixture({});
    const first = loadManifest(dir);
    // Ghi đè file sau lần đọc đầu: cache phải trả kết quả của lần đầu.
    writeManifest(dir, 'schema_version: 2\n');
    expect(loadManifest(dir)).toBe(first);
  });

  it('throws a descriptive error when the manifest is unreadable YAML', () => {
    const dir = createFixture({
      [MANIFEST_PATH]: 'tools: [unclosed',
    });

    expect(() => loadManifest(dir)).toThrow(/Cannot read toolchain manifest/);
  });

  it('throws when the manifest is not a YAML mapping', () => {
    const dir = createFixture({
      [MANIFEST_PATH]: '[1, 2]',
    });

    expect(() => loadManifest(dir)).toThrow(/Malformed toolchain manifest/);
  });
});

describe('toolConfigGlobs', () => {
  it('unions and sorts config globs across tools', () => {
    const dir = createFixture({});

    expect(toolConfigGlobs(dir)).toEqual(['.sqlfluff', 'eslint.config.*']);
  });

  it('returns empty when no tool declares configs', () => {
    const dir = createFixture({
      [MANIFEST_PATH]: 'schema_version: 2\n',
    });

    expect(toolConfigGlobs(dir)).toEqual([]);
  });

  it('deduplicates globs shared by several tools', () => {
    const dir = createFixture({
      [MANIFEST_PATH]: [
        'schema_version: 2',
        'tools:',
        '  a:',
        '    configs:',
        '      - shared.config.*',
        '  b:',
        '    configs:',
        '      - shared.config.*',
        '',
      ].join('\n'),
    });

    expect(toolConfigGlobs(dir)).toEqual(['shared.config.*']);
  });
});

// Parity pin: config glob suy từ manifest thật của workspace. Danh sách này
// là hợp đồng giữa manifest và hash inputs của target lint; đổi manifest một
// cách chủ đích thì cập nhật pin cùng lúc.
describe('real workspace manifest parity', () => {
  it('derives the pinned tool config globs', () => {
    // Manifest nằm ngay workspace root nên dirname của nó là root.
    const workspaceRoot = dirname(REAL_MANIFEST);
    expect(toolConfigGlobs(workspaceRoot)).toEqual([
      '.editorconfig',
      '.golangci.y*ml',
      '.hadolint.yaml',
      '.opengrep/rules/**',
      '.prettierignore',
      '.semgrepignore',
      '.sqlfluff',
      '.sqlfluffignore',
      '.trivyignore',
      'eslint.config.*',
      'language-policy.json',
      'libs/foundation/quality/english-validator/**',
      'prettier.config.*',
      'rust-toolchain*',
      'tools/cli/language-policy/**',
      'tools/plugins/eslint/**',
      'trivy.yaml',
      'tsconfig*.json',
    ]);
  });
});
