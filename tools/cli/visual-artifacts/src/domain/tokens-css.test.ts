import { describe, expect, it } from 'vitest';

import { parseTokensCss } from './tokens-css';

const SAMPLE_CSS = `/*
 * Comment with { braces } and --ecoma-like text.
 */
:root {
  --ecoma-duration-standard: 150ms;
  --ecoma-ease-enter: cubic-bezier(0, 0, 0.2, 1);
  --ecoma-delay-step: 60ms;
}
:root,
.light {
  --ecoma-brand-primary: oklch(0.571 0.236 260.256);
  --ecoma-color-background: oklch(1 0 0);
  --ecoma-color-foreground: oklch(0.145 0 0);
}
.dark {
  --ecoma-color-background: oklch(0.145 0 0);
  --ecoma-color-foreground: oklch(0.985 0 0);
}`;

function namesOf(tokens: readonly { readonly name: string }[]): string[] {
  return tokens.map((token) => token.name);
}

describe('tokens.css parser', () => {
  it('sorts every token bin by name', () => {
    const document = parseTokensCss(`
      :root { --ecoma-ease-exit: cubic-bezier(0.4, 0, 1, 1); --ecoma-duration-micro: 100ms; }
      :root, .light { --ecoma-color-foreground: oklch(0.145 0 0); --ecoma-color-background: oklch(1 0 0); --ecoma-brand-accent: oklch(0.627 0.194 149.214); }
      .dark { --ecoma-color-foreground: oklch(0.985 0 0); --ecoma-color-background: oklch(0.145 0 0); }
    `);
    expect(namesOf(document.motion)).toEqual([
      '--ecoma-duration-micro',
      '--ecoma-ease-exit',
    ]);
    expect(namesOf(document.light)).toEqual([
      '--ecoma-color-background',
      '--ecoma-color-foreground',
    ]);
    expect(namesOf(document.dark)).toEqual([
      '--ecoma-color-background',
      '--ecoma-color-foreground',
    ]);
    expect(namesOf(document.brand)).toEqual(['--ecoma-brand-accent']);
  });

  it('splits brand tokens out of the light block and strips comments from values', () => {
    const document = parseTokensCss(`
      :root { --ecoma-duration-standard: 150ms /* trailing note */; }
      :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
      .dark { --ecoma-color-muted: oklch(0.269 0 0); }
    `);
    expect(document.brand).toEqual([
      { name: '--ecoma-brand-primary', value: 'oklch(0.5 0.2 260)' },
    ]);
    expect(document.motion).toEqual([
      { name: '--ecoma-duration-standard', value: '150ms' },
    ]);
  });

  it('ignores blocks that declare no --ecoma tokens', () => {
    const document = parseTokensCss(`
      .unrelated { color: red; }
      :root { --ecoma-duration-standard: 150ms; }
      :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
      .dark { --ecoma-color-muted: oklch(0.269 0 0); }
    `);
    expect(namesOf(document.motion)).toEqual(['--ecoma-duration-standard']);
  });

  it('rejects a duplicated token inside one block', () => {
    expect(() =>
      parseTokensCss(`
        :root { --ecoma-duration-standard: 150ms; --ecoma-duration-standard: 200ms; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/declared more than once/);
  });

  it('rejects a duplicated token across two blocks of the same bin', () => {
    expect(() =>
      parseTokensCss(`
        :root { --ecoma-duration-standard: 150ms; }
        :root { --ecoma-duration-standard: 200ms; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/declared more than once/);
  });

  it('rejects tokens nested inside an at-rule block', () => {
    expect(() =>
      parseTokensCss(`
        @media (prefers-reduced-motion: reduce) { :root { --ecoma-duration-standard: 0ms; } }
        :root { --ecoma-duration-standard: 150ms; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/inside at-rule/);
  });

  it('rejects a token outside its axis', () => {
    expect(() =>
      parseTokensCss(`
        .dark { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.269 0 0); }
        :root { --ecoma-duration-standard: 150ms; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
      `),
    ).toThrow(/does not belong to the semantic color axis/);
  });

  it('rejects a non --ecoma declaration', () => {
    expect(() =>
      parseTokensCss(`
        :root { color: red; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/is not an --ecoma-\* token/);
  });

  it('rejects an unknown selector that declares tokens', () => {
    expect(() =>
      parseTokensCss(`
        .theme-tomato { --ecoma-color-muted: oklch(0.97 0 0); }
        :root { --ecoma-duration-standard: 150ms; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/is not a known token block/);
  });

  it('rejects a missing dark block', () => {
    expect(() =>
      parseTokensCss(`
        :root { --ecoma-duration-standard: 150ms; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
      `),
    ).toThrow(/missing its dark tokens/);
  });

  it('rejects an empty token value', () => {
    expect(() =>
      parseTokensCss(`
        :root { --ecoma-duration-standard: ; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/empty or oversized/);
  });

  it('rejects a declaration without a ":" separator', () => {
    expect(() =>
      parseTokensCss(`
        :root { --ecoma-duration-standard; }
        :root, .light { --ecoma-brand-primary: oklch(0.5 0.2 260); --ecoma-color-muted: oklch(0.97 0 0); }
        .dark { --ecoma-color-muted: oklch(0.269 0 0); }
      `),
    ).toThrow(/has no ":" separator/);
  });

  it('keeps every token of the reference document', () => {
    const document = parseTokensCss(SAMPLE_CSS);
    expect(document.motion).toHaveLength(3);
    expect(document.brand).toHaveLength(1);
    expect(document.light).toHaveLength(2);
    expect(document.dark).toHaveLength(2);
    expect(document.motion[0]).toEqual({
      name: '--ecoma-delay-step',
      value: '60ms',
    });
  });
});
