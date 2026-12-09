import { describe, expect, it } from 'vitest';

import {
  collectCommentFindings,
  collectFindings,
  collectProseFindings,
  extensionOf,
  extractComments,
  extractFile,
  extractProse,
  languageFor,
  validatePrBodyText,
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

  it('maps config, markdown, dotenv and dockerfile shapes to their kinds', () => {
    expect(languageFor('deploy/config.yaml')).toBe('yaml');
    expect(languageFor('compose.yml')).toBe('yaml');
    expect(languageFor('pyproject.toml')).toBe('toml');
    expect(languageFor('tsconfig.jsonc')).toBe('jsonc');
    expect(languageFor('docs/notes.md')).toBe('markdown');
    expect(languageFor('.env')).toBe('env');
    expect(languageFor('.env.local')).toBe('env');
    expect(languageFor('apps/api/Dockerfile')).toBe('dockerfile');
    expect(languageFor('apps/api/Dockerfile.dev')).toBe('dockerfile');
    expect(languageFor('infra/img.runtime.dockerfile')).toBe('dockerfile');
  });

  it('returns undefined for unknown extensions passed by the manifest class', () => {
    expect(languageFor('data.json')).toBeUndefined();
    expect(languageFor('styles.css')).toBeUndefined();
    expect(languageFor('.gitignore')).toBeUndefined();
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

describe('extractComments', () => {
  it('dispatches per language and returns nothing for markdown and unknown files', () => {
    expect(extractComments('a.go', '// dòng\nvar x = 1')).toHaveLength(1);
    expect(extractComments('a.rs', '// dòng\nlet x = 1;')).toHaveLength(1);
    expect(extractComments('a.ts', '// dòng\nconst x = 1;')).toHaveLength(1);
    expect(
      extractComments(
        'a.vue',
        '<template>\n  <!-- html -->\n</template>\n<script>\n// js\n</script>',
      ),
    ).toHaveLength(2);
    expect(extractComments('cfg.yaml', '# dòng\nkey: v')).toHaveLength(1);
    expect(extractComments('cfg.toml', '# dòng\nkey = 1')).toHaveLength(1);
    expect(extractComments('Dockerfile', '# dòng\nFROM node')).toHaveLength(1);
    expect(extractComments('.env', '# dòng\nKEY=v')).toHaveLength(1);
    expect(extractComments('a.jsonc', '// dòng\n{"a": 1}')).toHaveLength(1);
    expect(extractComments('notes.md', '# dòng\nvăn')).toEqual([]);
    expect(extractComments('data.json', '// không phải comment')).toEqual([]);
  });
});

describe('extractProse', () => {
  it('returns prose blocks only for markdown files', () => {
    expect(extractProse('notes.md', 'đoạn văn tiếng Việt.')).toHaveLength(1);
    expect(extractProse('a.ts', 'đoạn văn tiếng Việt.')).toEqual([]);
  });
});

describe('collectCommentFindings', () => {
  it('passes Vietnamese comments with English technical terms', () => {
    expect(
      collectCommentFindings(
        'a.ts',
        '// xử lý lỗi đăng nhập bằng google authenticator trên môi trường staging',
        'ts',
      ),
    ).toEqual([]);
  });

  it('passes an English comment block while the configured ratio starts at 0', () => {
    const content = [
      '// fix the bug in the parser module right now',
      '// and add regression coverage for the boundary case',
    ].join('\n');
    expect(collectCommentFindings('a.ts', content, 'ts')).toEqual([]);
  });

  it('measures one adjacent comment group instead of each single line', () => {
    const content = [
      '// thêm feature flag mới cho module thanh toán',
      '// kèm cấu hình mặc định trong file env của staging',
    ].join('\n');
    expect(collectCommentFindings('a.ts', content, 'ts')).toEqual([]);
  });

  it('blocks third-language scripts inside config comments', () => {
    const findings = collectCommentFindings('cfg.yaml', '# 设置完成', 'yaml');
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0]?.finding.layer).toBe('script');
  });
});

describe('collectProseFindings', () => {
  it('passes English and Vietnamese markdown prose while the ratio starts at 0', () => {
    const english = [
      'This document describes the deployment pipeline for the service.',
      'It covers staging, canary rollout and the rollback procedure.',
    ].join('\n');
    expect(collectProseFindings('docs/notes.md', english, 'markdown')).toEqual(
      [],
    );

    const vietnamese =
      'Tài liệu này mô tả pipeline triển khai của service, bao gồm staging và rollback.';
    expect(
      collectProseFindings('docs/notes.md', vietnamese, 'markdown'),
    ).toEqual([]);
  });
});

describe('validatePrBodyText', () => {
  it('accepts Vietnamese, English and Vietnamese-with-English-terms bodies silently', () => {
    expect(validatePrBodyText('Bản dịch mô tả merge queue.')).toEqual([]);
    expect(validatePrBodyText('Update the configuration defaults.')).toEqual(
      [],
    );
    expect(
      validatePrBodyText('Gate chạy trước khi mergedAt xuất hiện.'),
    ).toEqual([]);
  });

  it('fails an empty or whitespace-only body with the policy message', () => {
    for (const body of ['', '   \n\t ']) {
      const lines = validatePrBodyText(body);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('the pull request body is empty');
    }
  });

  it('fails a REVIEW body with its findings and the verdict line', () => {
    const lines = validatePrBodyText('Après le rapport de suppression du café');
    expect(lines[lines.length - 1]).toContain('verdict REVIEW');
    expect(lines.some((line) => line.startsWith('[pr-body] '))).toBe(true);
  });
});
