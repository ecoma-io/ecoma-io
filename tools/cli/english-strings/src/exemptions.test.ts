import { describe, expect, it } from 'vitest';

import { isExempt } from './exemptions';

describe('isExempt', () => {
  it('exempts the english-validator wordlist data by its workspace path', () => {
    expect(
      isExempt(
        'libs/foundation/quality/english-validator/src/words/vietnamese.ts',
      ),
    ).toBe(true);
    expect(isExempt('english-validator/src/words/latin.ts')).toBe(true);
  });

  it('does not exempt paths that merely contain similar segments', () => {
    expect(
      isExempt('libs/foundation/quality/english-validator/src/validator.ts'),
    ).toBe(false);
    expect(isExempt('tools/english-validator/src/words.ts')).toBe(false);
  });

  it('exempts test and spec files by filename suffix', () => {
    expect(isExempt('src/extract/ts.test.ts')).toBe(true);
    expect(isExempt('src/app.spec.tsx')).toBe(true);
    expect(isExempt('pkg/server_test.go')).toBe(true);
    expect(isExempt('crate/src/lib_test.rs')).toBe(true);
    expect(isExempt('src/component.stories.vue')).toBe(true);
  });

  it('exempts declaration files only on the .d.ts double suffix', () => {
    expect(isExempt('src/types/global.d.ts')).toBe(true);
    expect(isExempt('src/types/tree-sitter.d.ts')).toBe(true);
    expect(isExempt('src/nouns.d.dat')).toBe(false);
  });

  it('exempts snapshot and fixture directories at any depth', () => {
    expect(isExempt('src/extract/.snapshots/case.snap')).toBe(true);
    expect(isExempt('tests/.fixtures/go/string.go')).toBe(true);
    expect(isExempt('.snapshots/top.go')).toBe(true);
  });

  it('exempts locale and i18n directories at any depth', () => {
    expect(isExempt('apps/webs/home/locales/en.json')).toBe(true);
    expect(isExempt('apps/webs/home/src/i18n/messages.ts')).toBe(true);
    expect(isExempt('apps/webs/home/src/locales.ts')).toBe(false);
  });

  it('does not exempt ordinary source paths', () => {
    expect(isExempt('tools/cli/english-strings/src/extract/go.ts')).toBe(false);
    expect(isExempt('apps/webs/home/app/app.vue')).toBe(false);
    expect(isExempt('services/notify/main.go')).toBe(false);
  });
});
