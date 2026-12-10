import { describe, expect, it } from 'vitest';

import { ADR_UNPARSED } from '../domain/codes';
import { ADR_STATUS_VALUES, parseAdrMarkdown } from './adr-log';

describe('adr markdown parsing', () => {
  const CONTENT = [
    '# Keep artifacts CLI-generated and standalone',
    '',
    '- Status: Accepted',
    '- Date: 2026-10-02',
    '',
    'Body text.',
  ].join('\n');

  it('extracts title, status and date from matching headings', () => {
    expect(parseAdrMarkdown('0001-cli-first.md', CONTENT)).toEqual({
      id: '0001-cli-first',
      date: '2026-10-02',
      title: 'Keep artifacts CLI-generated and standalone',
      status: 'accepted',
    });
  });

  it('slugs the file name into a kebab id', () => {
    expect(parseAdrMarkdown('My Fancy ADR.md', CONTENT)?.id).toBe(
      'my-fancy-adr',
    );
  });

  it('returns undefined when the status heading is missing', () => {
    expect(
      parseAdrMarkdown('0001.md', '# Title\n- Date: 2026-10-02\n'),
    ).toBeUndefined();
  });

  it('returns undefined when the date heading is missing', () => {
    expect(
      parseAdrMarkdown('0001.md', '# Title\n- Status: accepted\n'),
    ).toBeUndefined();
  });

  it('returns undefined when the status value is not a known decision status', () => {
    expect(
      parseAdrMarkdown(
        '0001.md',
        '# Title\n- Status: onhold\n- Date: 2026-10-02\n',
      ),
    ).toBeUndefined();
  });

  it('recognizes every declared status value', () => {
    for (const status of ADR_STATUS_VALUES) {
      expect(
        parseAdrMarkdown(
          '0001.md',
          `# Title\n- Status: ${status}\n- Date: 2026-10-02\n`,
        )?.status,
      ).toBe(status);
    }
  });

  it('declares the unparsed finding code', () => {
    expect(ADR_UNPARSED).toBe('VA-ADR-UNPARSED');
  });
});
