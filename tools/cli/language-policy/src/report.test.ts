import { describe, expect, it } from 'vitest';

import {
  formatCaveat,
  formatReportedFinding,
  type ReportedFinding,
} from './report';

function findingWith(overrides: Partial<ReportedFinding>): ReportedFinding {
  return {
    path: 'apps/webs/home/app/app.vue',
    line: 3,
    column: 15,
    language: 'vue',
    verdict: 'BLOCK',
    finding: {
      layer: 'diacritic',
      token: 'ế',
      language: 'vi',
      detail:
        "Vietnamese diacritic character 'ế' (U+1EBF). Text must be written in English.",
    },
    ...overrides,
  };
}

describe('formatReportedFinding', () => {
  it('renders path, position, verdict, quoted token, suspected language and advice', () => {
    expect(formatReportedFinding(findingWith({}))).toBe(
      'apps/webs/home/app/app.vue:3:15: BLOCK "ế" (vi) — Vietnamese diacritic character \'ế\' (U+1EBF). Text must be written in English.',
    );
  });

  it('omits the token part when the finding has no token', () => {
    const reported = findingWith({
      finding: {
        layer: 'word',
        detail:
          'Suspected vi words: "nut", "bam". Confirm the text is English.',
      },
    });
    expect(formatReportedFinding(reported)).toBe(
      'apps/webs/home/app/app.vue:3:15: BLOCK — Suspected vi words: "nut", "bam". Confirm the text is English.',
    );
  });

  it('omits the language when the finding carries no suspected language', () => {
    const reported = findingWith({
      finding: {
        layer: 'word',
        token: 'khong',
        detail:
          'Non-English Vietnamese word (written without diacritics) "khong". Rewrite the text in English.',
      },
    });
    expect(formatReportedFinding(reported)).toBe(
      'apps/webs/home/app/app.vue:3:15: BLOCK "khong" — Non-English Vietnamese word (written without diacritics) "khong". Rewrite the text in English.',
    );
  });
});

describe('formatCaveat', () => {
  it('mirrors the english-headings note about undetectable ASCII Vietnamese', () => {
    expect(formatCaveat()).toBe(
      'Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable. See the english-validator and vi-en-validator wordlist policies.',
    );
  });
});
