import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { brandTokenNames } from './brand-tokens';
import { semanticTokenNames } from './semantic-tokens';

const foundationCss = readFileSync(
  new URL('../styles/foundation.css', import.meta.url),
  'utf8',
).replace(/"/g, "'"); // normal hoá quote để test không phụ thuộc formatter
const tokensCss = readFileSync(
  new URL('../styles/tokens.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');
const themeCss = readFileSync(
  new URL('../styles/theme.css', import.meta.url),
  'utf8',
).replace(/\/\*[\s\S]*?\*\//g, '');

describe('foundation.css entrypoint', () => {
  it('imports tailwind and both style files', () => {
    expect(foundationCss).toContain("@import 'tailwindcss'");
    expect(foundationCss).toContain('./tokens.css');
    expect(foundationCss).toContain('./theme.css');
  });
});

describe('semantic tokens CSS contract', () => {
  it('defines every semantic token in both :root and .dark', () => {
    const counts = Object.fromEntries(
      semanticTokenNames.map((name) => [
        name,
        tokensCss.split(`--ecoma-color-${name}:`).length - 1,
      ]),
    );
    expect(counts).toEqual(
      Object.fromEntries(semanticTokenNames.map((name) => [name, 2])),
    );
  });

  it('maps every semantic token to a Tailwind color in theme.css', () => {
    for (const name of semanticTokenNames) {
      expect(themeCss).toContain(`--color-${name}: var(--ecoma-color-${name})`);
    }
  });

  it('defines no unknown semantic variables in tokens.css', () => {
    const defined = [
      ...new Set(
        [...tokensCss.matchAll(/--ecoma-color-([\w-]+)\s*:/g)].map(
          (match) => match[1],
        ),
      ),
    ].sort();
    expect(defined).toEqual([...semanticTokenNames].sort());
  });
});

describe('brand tokens CSS contract', () => {
  it('defines every brand token variable in :root', () => {
    for (const name of brandTokenNames) {
      expect(tokensCss).toContain(`--ecoma-brand-${name}:`);
    }
  });

  it('maps every brand token to a Tailwind color in theme.css', () => {
    for (const name of brandTokenNames) {
      expect(themeCss).toContain(
        `--color-brand-${name}: var(--ecoma-brand-${name})`,
      );
    }
  });
});
