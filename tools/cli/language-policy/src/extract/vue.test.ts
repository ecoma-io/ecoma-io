import { describe, expect, it } from 'vitest';

import { extractVueComments, extractVueStrings } from './vue';

const SFC = [
  '<template>',
  '  <button aria-label="Tiếng Việt">Nút bấm</button>',
  '  <!-- Bình luận template không được trích xuất -->',
  '  <p>{{ dynamic }}</p>',
  '</template>',
  '<script setup lang="ts">',
  'const greeting = "Xin chào";',
  '</script>',
  '',
].join('\n');

function positions(strings: ReturnType<typeof extractVueStrings>) {
  return strings.map((entry) => ({
    text: entry.text,
    line: entry.line,
    column: entry.column,
  }));
}

describe('extractVueStrings', () => {
  it('extracts template TEXT nodes and static attribute values at real file positions', () => {
    const found = positions(extractVueStrings(SFC));
    expect(found).toContainEqual({ text: 'Tiếng Việt', line: 2, column: 23 });
    expect(found).toContainEqual({ text: 'Nút bấm', line: 2, column: 35 });
  });

  it('maps script block strings onto real SFC line positions', () => {
    const found = positions(extractVueStrings(SFC));
    expect(found).toContainEqual({ text: 'Xin chào', line: 7, column: 18 });
  });

  it('skips template comments and interpolation expressions', () => {
    const strings = extractVueStrings(SFC);
    expect(strings.map((entry) => entry.text)).toEqual([
      'Xin chào',
      'Nút bấm',
      'Tiếng Việt',
    ]);
  });

  it('extracts plain script-only components', () => {
    const found = positions(
      extractVueStrings(
        '<script>\nexport default { name: "Không phải English" }\n</script>\n',
      ),
    );
    expect(found).toContainEqual({
      text: 'Không phải English',
      line: 2,
      column: 24,
    });
  });

  it('returns an empty result without throwing on unparseable input', () => {
    expect(extractVueStrings('<template><div></template')).toEqual([]);
  });
});

describe('extractVueComments', () => {
  it('extracts script comments and template HTML comments at real file positions', () => {
    const sfc = [
      '<template>',
      '  <p>x</p>',
      '  <!-- bình luận template -->',
      '</template>',
      '<script setup lang="ts">',
      '// bình luận script',
      'const a = 1;',
      '</script>',
    ].join('\n');
    const comments = extractVueComments(sfc);
    expect(comments.map((c) => c.text.trim())).toEqual([
      'bình luận script',
      'bình luận template',
    ]);
    expect(comments[0]).toMatchObject({ line: 6 });
    expect(comments[1]).toMatchObject({ line: 3 });
  });

  it('closes a template HTML comment on the bang form too', () => {
    const sfc = [
      '<template>',
      '  <p>x</p>',
      '  <!-- bang end --!>',
      '</template>',
    ].join('\n');
    expect(extractVueComments(sfc)).toEqual([]);
  });
});
