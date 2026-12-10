import { describe, expect, it } from 'vitest';

import { BEHAVIOR_KIT_JS, UI_CHROME_CSS } from './behavior-kit';

const SCRIPT_SINK_PATTERNS: {
  readonly label: string;
  readonly pattern: RegExp;
}[] = [
  { label: 'fetch', pattern: /\bfetch\(/u },
  { label: 'XMLHttpRequest', pattern: /XMLHttpRequest/u },
  { label: 'WebSocket', pattern: /WebSocket/u },
  { label: 'Worker', pattern: /new\s+Worker/u },
  { label: 'dynamic import', pattern: /import\(/u },
  { label: 'eval', pattern: /\beval\(/u },
  { label: 'Function constructor', pattern: /\bFunction\(/u },
  { label: 'document.write', pattern: /document\.write/u },
  { label: 'sendBeacon', pattern: /sendBeacon/u },
  { label: 'javascript url', pattern: /javascript:/u },
  { label: 'String.fromCharCode', pattern: /String\.fromCharCode/u },
  { label: 'atob', pattern: /\batob\(/u },
  { label: 'unescape', pattern: /\bunescape\(/u },
  { label: 'string timer', pattern: /setTimeout\(\s*['"`]/u },
  { label: 'string timer', pattern: /setInterval\(\s*['"`]/u },
];

describe('behavior kit script', () => {
  it('avoids every restricted browser API pattern', () => {
    for (const sink of SCRIPT_SINK_PATTERNS) {
      expect(BEHAVIOR_KIT_JS).not.toMatch(sink.pattern);
    }
  });

  it('drives accessible controls through aria state instead of URLs', () => {
    expect(BEHAVIOR_KIT_JS).toContain('aria-pressed');
    expect(BEHAVIOR_KIT_JS).toContain('aria-expanded');
    expect(BEHAVIOR_KIT_JS).toContain('hidden');
    expect(BEHAVIOR_KIT_JS).toContain('.focus()');
  });

  it('reports the filter result as a visible count', () => {
    expect(BEHAVIOR_KIT_JS).toContain("' of '");
    expect(BEHAVIOR_KIT_JS).toContain("' shown.'");
  });
});

describe('chrome stylesheet', () => {
  it('carries no external references', () => {
    expect(UI_CHROME_CSS).not.toMatch(/url\(/u);
    expect(UI_CHROME_CSS).not.toMatch(/@import/u);
  });

  it('defines both theme palettes for the dark toggle', () => {
    expect(UI_CHROME_CSS).toContain('.dark');
    expect(UI_CHROME_CSS).toContain('color-scheme: light');
    expect(UI_CHROME_CSS).toContain('color-scheme: dark');
  });

  it('keeps a visible focus ring for keyboard users', () => {
    expect(UI_CHROME_CSS).toContain('focus-visible');
  });
});
