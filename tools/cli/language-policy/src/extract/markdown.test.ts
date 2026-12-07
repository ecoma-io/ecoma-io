import { describe, expect, it } from 'vitest';

import { extractMarkdownProse } from './markdown';

describe('extractMarkdownProse', () => {
  it('keeps prose blocks and drops frontmatter, fences, headings and HTML', () => {
    const content = [
      '---',
      'title: meta',
      '---',
      '',
      '# Tiêu đề tiếng Anh-only',
      '',
      'Đoạn văn thứ nhất với `const x = 1` giữa câu.',
      '',
      '```ts',
      'const khong_tra_ve = "Tiếng";',
      '```',
      '',
      '<!-- comment HTML ẩn -->',
      '<img src="a.png" alt="x">',
      '',
      'Đoạn cuối.',
      '',
    ].join('\n');
    const blocks = extractMarkdownProse(content);
    expect(blocks.map((b) => b.text)).toEqual([
      'Đoạn văn thứ nhất với   giữa câu.',
      'Đoạn cuối.',
    ]);
    expect(blocks[0]).toMatchObject({ line: 7, column: 1 });
    expect(blocks[1]).toMatchObject({ line: 16, column: 1 });
  });

  it('keeps list, blockquote and table text for validation', () => {
    const content = [
      '- mục danh sách tiếng Việt',
      '> trích dẫn phần thân',
      '| cột một | cột hai |',
    ].join('\n');
    expect(extractMarkdownProse(content)).toHaveLength(1);
  });

  it('keeps prose after a multi-line HTML comment', () => {
    const content = ['<!--', 'ẩn hoàn toàn', '-->', '', 'hiện lại.'].join('\n');
    const blocks = extractMarkdownProse(content);
    expect(blocks.map((b) => b.text)).toEqual(['hiện lại.']);
  });

  it('closes a multi-line HTML comment on the bang form too', () => {
    const content = ['<!--', 'ẩn hoàn toàn', '--!>', '', 'hiện lại.'].join(
      '\n',
    );
    const blocks = extractMarkdownProse(content);
    expect(blocks.map((b) => b.text)).toEqual(['hiện lại.']);
    expect(blocks[0]).toMatchObject({ line: 5 });
  });
});
