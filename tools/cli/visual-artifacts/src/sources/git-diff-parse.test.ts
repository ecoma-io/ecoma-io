import { describe, expect, it } from 'vitest';

import { parseUnifiedDiff } from './git-diff-parse';

const SIMPLE_DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,4 +1,5 @@',
  ' import { start } from "./runtime";',
  '-const port = 3000;',
  '+const port = 4000;',
  '+const host = "localhost";',
  ' start(port);',
  '',
].join('\n');

describe('unified diff parser file boundaries', () => {
  it('parses a modified file with classified hunk lines', () => {
    const files = parseUnifiedDiff(SIMPLE_DIFF);
    expect(files).toHaveLength(1);
    const file = files[0];
    expect(file?.old_path).toBe('src/app.ts');
    expect(file?.new_path).toBe('src/app.ts');
    expect(file?.binary).toBe(false);
    expect(file?.hunks).toHaveLength(1);
    const hunk = file?.hunks[0];
    expect(hunk?.header).toBe('@@ -1,4 +1,5 @@');
    expect(hunk?.old_start).toBe(1);
    expect(hunk?.old_lines).toBe(4);
    expect(hunk?.new_start).toBe(1);
    expect(hunk?.new_lines).toBe(5);
    expect(hunk?.lines).toEqual([
      { t: ' ', o: 1, n: 1, x: 'import { start } from "./runtime";' },
      { t: '-', o: 2, x: 'const port = 3000;' },
      { t: '+', n: 2, x: 'const port = 4000;' },
      { t: '+', n: 3, x: 'const host = "localhost";' },
      { t: ' ', o: 3, n: 4, x: 'start(port);' },
    ]);
  });

  it('parses several files in one diff text', () => {
    const text = [
      SIMPLE_DIFF,
      'diff --git a/src/other.ts b/src/other.ts',
      'index 3333333..4444444 100644',
      '--- a/src/other.ts',
      '+++ b/src/other.ts',
      '@@ -10,2 +10,2 @@',
      '-old();',
      '+new();',
    ].join('\n');
    const files = parseUnifiedDiff(text);
    expect(files.map((file) => file.new_path)).toEqual([
      'src/app.ts',
      'src/other.ts',
    ]);
    expect(files[1]?.hunks[0]?.old_start).toBe(10);
  });

  it('parses a rename through rename from and rename to headers', () => {
    const text = [
      'diff --git a/src/before.ts b/src/after.ts',
      'similarity index 92%',
      'rename from src/before.ts',
      'rename to src/after.ts',
      'index 5555555..6666666 100644',
      '--- a/src/before.ts',
      '+++ b/src/after.ts',
      '@@ -1 +1 @@',
      '-export {};',
      '+export const marker = 1;',
    ].join('\n');
    const file = parseUnifiedDiff(text)[0];
    expect(file?.old_path).toBe('src/before.ts');
    expect(file?.new_path).toBe('src/after.ts');
  });

  it('keeps the old path for an added file and the new path for a deleted file', () => {
    const added = [
      'diff --git a/src/new.ts b/src/new.ts',
      'new file mode 100644',
      'index 0000000..7777777',
      '--- /dev/null',
      '+++ b/src/new.ts',
      '@@ -0,0 +1 @@',
      '+export {};',
    ].join('\n');
    const addedFile = parseUnifiedDiff(added)[0];
    expect(addedFile?.old_path).toBe('/dev/null');
    expect(addedFile?.new_path).toBe('src/new.ts');
    const deleted = [
      'diff --git a/src/gone.ts b/src/gone.ts',
      'deleted file mode 100644',
      'index 8888888..0000000',
      '--- a/src/gone.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-export {};',
    ].join('\n');
    const deletedFile = parseUnifiedDiff(deleted)[0];
    expect(deletedFile?.old_path).toBe('src/gone.ts');
    expect(deletedFile?.new_path).toBe('/dev/null');
    expect(deletedFile?.hunks[0]?.lines).toEqual([
      { t: '-', o: 1, x: 'export {};' },
    ]);
  });
});

describe('unified diff parser special content', () => {
  it('marks binary files without hunk lines', () => {
    const literal = [
      'diff --git a/assets/logo.png b/assets/logo.png',
      'index 9999999..aaaaaaa 100644',
      'Binary files a/assets/logo.png and b/assets/logo.png differ',
    ].join('\n');
    const literalFile = parseUnifiedDiff(literal)[0];
    expect(literalFile?.binary).toBe(true);
    expect(literalFile?.hunks).toHaveLength(0);
    const patch = [
      'diff --git a/assets/logo.png b/assets/logo.png',
      'index 9999999..aaaaaaa 100644',
      'GIT binary patch',
      'literal 10',
      'zcmb2<)l$%#z`K%#',
    ].join('\n');
    const patchFile = parseUnifiedDiff(patch)[0];
    expect(patchFile?.binary).toBe(true);
    expect(patchFile?.hunks).toHaveLength(0);
  });

  it('strips carriage returns from hunk line text', () => {
    const text = [
      'diff --git a/win/app.ts b/win/app.ts',
      'index bbbbbbb..ccccccc 100644',
      '--- a/win/app.ts',
      '+++ b/win/app.ts',
      '@@ -1,2 +1,2 @@',
      '-const kept = 1;\r',
      '+const kept = 2;\r',
      ' const rest = 3;\r',
      '',
    ].join('\n');
    const lines = parseUnifiedDiff(text)[0]?.hunks[0]?.lines;
    expect(lines).toEqual([
      { t: '-', o: 1, x: 'const kept = 1;' },
      { t: '+', n: 1, x: 'const kept = 2;' },
      { t: ' ', o: 2, n: 2, x: 'const rest = 3;' },
    ]);
  });

  it('skips the no-newline marker without disturbing counters', () => {
    const text = [
      'diff --git a/tail.ts b/tail.ts',
      'index ddddddd..eeeeeee 100644',
      '--- a/tail.ts',
      '+++ b/tail.ts',
      '@@ -1,2 +1,2 @@',
      '-const last = 1;',
      '\\ No newline at end of file',
      '+const last = 2;',
      '\\ No newline at end of file',
    ].join('\n');
    const lines = parseUnifiedDiff(text)[0]?.hunks[0]?.lines;
    expect(lines).toEqual([
      { t: '-', o: 1, x: 'const last = 1;' },
      { t: '+', n: 1, x: 'const last = 2;' },
    ]);
  });

  it('decodes quoted header paths with octal escapes', () => {
    const text = [
      'diff --git "a/src/caf\\303\\251.ts" "b/src/caf\\303\\251.ts"',
      'index fffffff..0000000 100644',
      '--- "a/src/caf\\303\\251.ts"',
      '+++ "b/src/caf\\303\\251.ts"',
      '@@ -1 +1 @@',
      '-old();',
      '+new();',
    ].join('\n');
    const file = parseUnifiedDiff(text)[0];
    expect(file?.old_path).toBe('src/café.ts');
    expect(file?.new_path).toBe('src/café.ts');
  });

  it('tolerates a truncated hunk with fewer lines than its header declares', () => {
    const text = [
      'diff --git a/src/app.ts b/src/app.ts',
      'index 1111111..2222222 100644',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1,4 +1,5 @@',
      ' import { start } from "./runtime";',
    ].join('\n');
    const file = parseUnifiedDiff(text)[0];
    expect(file?.hunks).toHaveLength(1);
    expect(file?.hunks[0]?.lines).toEqual([
      { t: ' ', o: 1, n: 1, x: 'import { start } from "./runtime";' },
    ]);
  });

  it('ignores stray preamble lines before the first diff header', () => {
    const text = [
      'commit 1111111111111111111111111111111111111111',
      'Author: Ada Lovelace',
      'Date:   Thu Dec 10 09:00:00 2026 +0000',
      '',
      '    subject line',
      '',
      SIMPLE_DIFF,
    ].join('\n');
    const files = parseUnifiedDiff(text);
    expect(files).toHaveLength(1);
    expect(files[0]?.new_path).toBe('src/app.ts');
  });
});
