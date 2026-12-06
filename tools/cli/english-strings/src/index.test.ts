import { describe, expect, it } from 'vitest';

import {
  collectFindings,
  extensionOf,
  extractFile,
  languageFor,
} from './index';

describe('extensionOf', () => {
  it('returns the last extension of posix and bare filenames', () => {
    expect(extensionOf('src/extract/go.ts')).toBe('ts');
    expect(extensionOf('a/b/component.vue')).toBe('vue');
    expect(extensionOf('main.go')).toBe('go');
    expect(extensionOf('lib.rs')).toBe('rs');
  });

  it('returns empty for dotfiles and extension-less names', () => {
    expect(extensionOf('.gitignore')).toBe('');
    expect(extensionOf('Dockerfile')).toBe('');
  });
});

describe('languageFor', () => {
  it('maps the ts/js family, vue, go and rust extensions', () => {
    expect(languageFor('a.ts')).toBe('ts');
    expect(languageFor('a.tsx')).toBe('ts');
    expect(languageFor('a.mts')).toBe('ts');
    expect(languageFor('a.cts')).toBe('ts');
    expect(languageFor('a.js')).toBe('ts');
    expect(languageFor('a.jsx')).toBe('ts');
    expect(languageFor('a.mjs')).toBe('ts');
    expect(languageFor('a.cjs')).toBe('ts');
    expect(languageFor('a.vue')).toBe('vue');
    expect(languageFor('a.go')).toBe('go');
    expect(languageFor('a.rs')).toBe('rust');
  });

  it('returns undefined for unknown extensions passed by the manifest class', () => {
    expect(languageFor('data.json')).toBeUndefined();
    expect(languageFor('notes.md')).toBeUndefined();
    expect(languageFor('config.yaml')).toBeUndefined();
  });
});

describe('extractFile', () => {
  it('dispatches to the language extractor and returns nothing for unknown extensions', () => {
    expect(extractFile('a.go', 'var s = "Tiếng";')).toHaveLength(1);
    expect(extractFile('a.rs', 'let s = "Tiếng";')).toHaveLength(1);
    expect(
      extractFile('a.vue', '<template><p>Tiếng</p></template>'),
    ).toHaveLength(1);
    expect(extractFile('a.ts', 'const s = "Tiếng";')).toHaveLength(1);
    expect(extractFile('a.json', '"Tiếng"')).toHaveLength(0);
  });
});

describe('collectFindings', () => {
  it('reports one entry per BLOCK validator finding at the string position', () => {
    const findings = collectFindings(
      'src/app.go',
      'package main\n\nvar s = "Tiếng Việt"\n',
      'go',
    );
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]).toMatchObject({
      path: 'src/app.go',
      line: 3,
      language: 'go',
    });
  });

  it('returns nothing when the verdict is REVIEW or ALLOW', () => {
    expect(
      collectFindings('src/app.ts', 'const s = "may nut bam";\n', 'ts'),
    ).toEqual([]);
    expect(
      collectFindings('src/app.ts', 'const s = "plain English";\n', 'ts'),
    ).toEqual([]);
  });
});
