import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  CONFIG_FILENAME,
  createExemptionMatcher,
  loadIgnorePatterns,
} from './exemptions';

describe('createExemptionMatcher', () => {
  it('exempts the english-validator wordlist data by its workspace path', () => {
    const isExempt = createExemptionMatcher([]);
    expect(
      isExempt(
        'libs/foundation/quality/english-validator/src/words/vietnamese.ts',
      ),
    ).toBe(true);
    expect(isExempt('english-validator/src/words/latin.ts')).toBe(true);
  });

  it('does not exempt paths that merely contain similar segments', () => {
    const isExempt = createExemptionMatcher([]);
    expect(
      isExempt('libs/foundation/quality/english-validator/src/validator.ts'),
    ).toBe(false);
    expect(isExempt('tools/english-validator/src/words.ts')).toBe(false);
  });

  it('exempts test and spec files by filename suffix', () => {
    const isExempt = createExemptionMatcher([]);
    expect(isExempt('src/extract/ts.test.ts')).toBe(true);
    expect(isExempt('src/app.spec.tsx')).toBe(true);
    expect(isExempt('pkg/server_test.go')).toBe(true);
    expect(isExempt('crate/src/lib_test.rs')).toBe(true);
    expect(isExempt('src/component.stories.vue')).toBe(true);
  });

  it('exempts declaration files only on the .d.ts double suffix', () => {
    const isExempt = createExemptionMatcher([]);
    expect(isExempt('src/types/global.d.ts')).toBe(true);
    expect(isExempt('src/types/tree-sitter.d.ts')).toBe(true);
    expect(isExempt('src/nouns.d.dat')).toBe(false);
  });

  it('exempts snapshot and fixture directories at any depth', () => {
    const isExempt = createExemptionMatcher([]);
    expect(isExempt('src/extract/.snapshots/case.snap')).toBe(true);
    expect(isExempt('tests/.fixtures/go/string.go')).toBe(true);
    expect(isExempt('.snapshots/top.go')).toBe(true);
  });

  it('exempts locale and i18n directories at any depth', () => {
    const isExempt = createExemptionMatcher([]);
    expect(isExempt('apps/webs/home/locales/en.json')).toBe(true);
    expect(isExempt('apps/webs/home/src/i18n/messages.ts')).toBe(true);
    expect(isExempt('apps/webs/home/src/locales.ts')).toBe(false);
  });

  it('does not exempt ordinary source paths', () => {
    const isExempt = createExemptionMatcher([]);
    expect(isExempt('tools/cli/language-policy/src/extract/go.ts')).toBe(false);
    expect(isExempt('apps/webs/home/app/app.vue')).toBe(false);
    expect(isExempt('services/notify/main.go')).toBe(false);
  });

  it('adds configured globs on top of the built-in defaults', () => {
    const isExempt = createExemptionMatcher(['**/rules/docs/**', 'vendor/**']);
    expect(isExempt('tools/cli/code-review/internal/rules/docs/go.md')).toBe(
      true,
    );
    expect(isExempt('vendor/lib.go')).toBe(true);
    expect(isExempt('src/app.ts')).toBe(false);
    expect(isExempt('src/app.test.ts')).toBe(true);
  });
});

describe('loadIgnorePatterns', () => {
  let rootDir: string;

  beforeEach(() => {
    rootDir = mkdtempSync(join(tmpdir(), 'language-policy-exempt-'));
  });

  afterEach(() => {
    rmSync(rootDir, { recursive: true, force: true });
  });

  it('returns an empty list when no config file exists', () => {
    expect(loadIgnorePatterns(rootDir)).toEqual([]);
  });

  it('reads the ignore globs from language-policy.json', () => {
    writeFileSync(
      join(rootDir, CONFIG_FILENAME),
      JSON.stringify({ ignore: ['**/AGENTS.md', '**/.github/**'] }),
    );
    expect(loadIgnorePatterns(rootDir)).toEqual([
      '**/AGENTS.md',
      '**/.github/**',
    ]);
  });

  it('returns an empty list when the config has no ignore field', () => {
    writeFileSync(join(rootDir, CONFIG_FILENAME), JSON.stringify({}));
    expect(loadIgnorePatterns(rootDir)).toEqual([]);
  });

  it('rejects invalid JSON with the config path in the message', () => {
    writeFileSync(join(rootDir, CONFIG_FILENAME), '{ not json');
    expect(() => loadIgnorePatterns(rootDir)).toThrow(CONFIG_FILENAME);
  });

  it('rejects an ignore field that is not an array of strings', () => {
    writeFileSync(
      join(rootDir, CONFIG_FILENAME),
      JSON.stringify({ ignore: ['**/a.md', 7] }),
    );
    expect(() => loadIgnorePatterns(rootDir)).toThrow(
      'must be an array of glob strings',
    );
  });
});
