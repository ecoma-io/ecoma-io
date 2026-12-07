import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { extractTsComments, extractTsStrings, scriptKindFor } from './ts';

describe('scriptKindFor', () => {
  it('maps tsx and jsx to their parser dialects and everything else to TS', () => {
    expect(scriptKindFor('tsx')).toBe(ts.ScriptKind.TSX);
    expect(scriptKindFor('jsx')).toBe(ts.ScriptKind.JSX);
    expect(scriptKindFor('ts')).toBe(ts.ScriptKind.TS);
    expect(scriptKindFor('mjs')).toBe(ts.ScriptKind.TS);
  });
});

describe('extractTsStrings', () => {
  it('extracts string literals at the opening-quote position', () => {
    const strings = extractTsStrings(
      'const a = 1;\nconst greeting = "Tiếng Việt";\n',
    );
    expect(strings).toHaveLength(1);
    expect(strings[0]).toMatchObject({
      text: 'Tiếng Việt',
      line: 2,
      column: 18,
    });
    expect(strings[0]?.offset).toBe(30);
  });

  it('keeps the raw text between the quotes for string literals', () => {
    const strings = extractTsStrings('const s = "Ti\\u1ebfng";');
    expect(strings).toHaveLength(1);
    expect(strings[0]?.text).toBe('Ti\\u1ebfng');
  });

  it('extracts cooked quasi values from template literals', () => {
    const strings = extractTsStrings(
      'const s = `Thế giới $' + '{name}!`;\nconst t = `một mình`;',
    );
    expect(strings.map((entry) => entry.text)).toEqual([
      'Thế giới ',
      '!',
      'một mình',
    ]);
    expect(strings[2]).toMatchObject({ line: 2 });
  });

  it('resolves escapes inside template literals through the cooked value', () => {
    const strings = extractTsStrings('const s = `Ti\\u1ebfng Việt`;');
    expect(strings[0]?.text).toBe('Tiếng Việt');
  });

  it('reports template quasi positions including multi-line templates', () => {
    const strings = extractTsStrings('const s = `dòng đầu\ndòng sau`;\n');
    expect(strings).toHaveLength(1);
    expect(strings[0]).toMatchObject({
      text: 'dòng đầu\ndòng sau',
      line: 1,
      column: 11,
    });
  });

  it('extracts TSX attribute string literals but not JSX text children', () => {
    const strings = extractTsStrings(
      'export const App = () => <button aria-label="Nhãn tiếng Việt">Nút</button>;',
      scriptKindFor('tsx'),
    );
    expect(strings.map((entry) => entry.text)).toEqual(['Nhãn tiếng Việt']);
  });

  it('returns the parseable strings without throwing on malformed input', () => {
    const strings = extractTsStrings(
      'const s = "unterminated\nconst ok = "hoàn chỉnh";',
    );
    expect(strings.map((entry) => entry.text)).toContain('hoàn chỉnh');
  });
});

describe('extractTsComments', () => {
  it('extracts line and block comments with markers stripped and positions kept', () => {
    const content =
      '// mở đầu\nconst a = 1; // cuối dòng\n/* khối\nđa dòng */\nconst b = "/* không phải comment */";';
    const comments = extractTsComments(content);
    expect(comments.map((c) => c.text)).toEqual([
      ' mở đầu',
      ' cuối dòng',
      ' khối\nđa dòng ',
    ]);
    expect(comments.map((c) => c.line)).toEqual([1, 2, 3]);
  });

  it('does not duplicate comments shared by nested nodes', () => {
    const comments = extractTsComments('// một dòng duy nhất\nif (x) { y(); }');
    expect(comments.filter((c) => c.text.includes('một dòng'))).toHaveLength(1);
  });
});
