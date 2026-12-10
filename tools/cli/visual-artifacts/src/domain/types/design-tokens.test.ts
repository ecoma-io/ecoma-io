import { describe, expect, it } from 'vitest';

import {
  designTokensArtifactType,
  parseDesignTokensPayload,
  type DesignTokensPayload,
} from './design-tokens';

function payloadWith(
  overrides: Partial<DesignTokensPayload>,
): DesignTokensPayload {
  const fixture = designTokensArtifactType.fixtures[0] as DesignTokensPayload;
  return { ...fixture, ...overrides };
}

describe('design-tokens payload schema', () => {
  it('accepts the registered fixture', () => {
    expect(() =>
      parseDesignTokensPayload(designTokensArtifactType.fixtures[0]),
    ).not.toThrow();
  });

  it('rejects a token name outside the --ecoma namespace', () => {
    expect(() =>
      parseDesignTokensPayload(
        payloadWith({
          motion: [{ name: '--other-duration', value: '150ms' }],
        }),
      ),
    ).toThrow(/does not match its schema/);
  });

  it('rejects a digest that is not 64 hex characters', () => {
    expect(() =>
      parseDesignTokensPayload(payloadWith({ digest: 'abc' })),
    ).toThrow(/does not match its schema/);
  });

  it('rejects a ratio outside the WCAG range', () => {
    expect(() =>
      parseDesignTokensPayload(
        payloadWith({
          contrast: [
            {
              theme: 'light',
              foreground: '--ecoma-color-background',
              background: '--ecoma-color-foreground',
              ratio: 42,
            },
          ],
        }),
      ),
    ).toThrow(/does not match its schema/);
  });

  it('rejects duplicate contrast pairs', () => {
    const entry = {
      theme: 'light' as const,
      foreground: '--ecoma-color-background',
      background: '--ecoma-color-foreground',
      ratio: 17.19,
    };
    expect(() =>
      parseDesignTokensPayload(payloadWith({ contrast: [entry, entry] })),
    ).toThrow(/does not match its schema/);
  });

  it('rejects a duplicated theme id', () => {
    const theme = {
      id: 'light' as const,
      tokens: [
        { name: '--ecoma-color-background', value: 'oklch(1 0 0)' },
        { name: '--ecoma-color-foreground', value: 'oklch(0.145 0 0)' },
      ],
    };
    expect(() =>
      parseDesignTokensPayload(payloadWith({ themes: [theme, theme] })),
    ).toThrow(/does not match its schema/);
  });

  it('rejects a contrast entry referencing an absent token', () => {
    expect(() =>
      parseDesignTokensPayload(
        payloadWith({
          contrast: [
            {
              theme: 'light',
              foreground: '--ecoma-color-card',
              background: '--ecoma-color-foreground',
              ratio: 4.5,
            },
          ],
        }),
      ),
    ).toThrow(/references token "--ecoma-color-card" missing/);
  });

  it('rejects a contrast entry for a theme that has no token list', () => {
    const payload = payloadWith({});
    const themes = payload.themes.filter((theme) => theme.id !== 'dark');
    expect(() =>
      parseDesignTokensPayload({
        ...payload,
        themes,
        contrast: [
          {
            theme: 'dark',
            foreground: '--ecoma-color-background',
            background: '--ecoma-color-foreground',
            ratio: 2.5,
          },
        ],
      }),
    ).toThrow(/has no token list/);
  });
});
