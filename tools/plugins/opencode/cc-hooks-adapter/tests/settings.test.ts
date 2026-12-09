import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const WORKSPACE_SETTINGS = join(
  import.meta.dirname,
  '../../../../..',
  '.claude/settings.json',
);

interface SettingsShape {
  hooks?: Record<string, Array<{ matcher?: string }>>;
}

describe('workspace Claude hook settings', () => {
  it('uses matchers that compile as JavaScript regular expressions', () => {
    const settings = JSON.parse(
      readFileSync(WORKSPACE_SETTINGS, 'utf-8'),
    ) as SettingsShape;
    const matchers: string[] = [];
    for (const entries of Object.values(settings.hooks ?? {})) {
      for (const entry of entries) {
        if (!entry.matcher) continue;
        expect(
          () => new RegExp(entry.matcher ?? '', 'i'),
          `matcher ${JSON.stringify(entry.matcher)} must compile`,
        ).not.toThrow();
        matchers.push(entry.matcher);
      }
    }
    expect(matchers.length).toBeGreaterThan(0);
  });
});
