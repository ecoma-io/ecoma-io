import { describe, expect, it } from 'vitest';

import { contrastRatio, parseCssColor } from '@workspace/ui-foundation';

import { ArtifactError } from '../domain/errors';
import {
  buildDesignTokensPayload,
  UI_FOUNDATION_TOKENS_PATH,
} from './ui-foundation';

const BASE_CSS = `
:root { --ecoma-duration-standard: 150ms; }
:root, .light { --ecoma-brand-primary: oklch(0.571 0.236 260.256); --ecoma-color-background: oklch(1 0 0); --ecoma-color-foreground: oklch(0.145 0 0); }
.dark { --ecoma-color-background: oklch(0.145 0 0); --ecoma-color-foreground: oklch(0.985 0 0); }
`;

describe('ui-foundation payload builder', () => {
  it('builds the payload with source and digest passthrough', () => {
    const payload = buildDesignTokensPayload(BASE_CSS, 'a'.repeat(64));
    expect(payload.title).toBe('UI Foundation Design Tokens');
    expect(payload.source).toBe(UI_FOUNDATION_TOKENS_PATH);
    expect(payload.digest).toBe('a'.repeat(64));
    expect(payload.themes).toHaveLength(2);
    expect(payload.contrast).toHaveLength(2);
    const white = parseCssColor('oklch(1 0 0)');
    const nearBlack = parseCssColor('oklch(0.145 0 0)');
    expect(white).not.toBeNull();
    expect(nearBlack).not.toBeNull();
    expect(payload.contrast[0]).toEqual({
      theme: 'light',
      foreground: '--ecoma-color-background',
      background: '--ecoma-color-foreground',
      ratio: contrastRatio(
        white as NonNullable<typeof white>,
        nearBlack as NonNullable<typeof nearBlack>,
      ),
    });
  });

  it('rejects a color value that is not parseable', () => {
    expect(() =>
      buildDesignTokensPayload(
        BASE_CSS.replace(
          '--ecoma-color-foreground: oklch(0.145 0 0);',
          '--ecoma-color-foreground: teal;',
        ),
        'a'.repeat(64),
      ),
    ).toThrow(/not a parseable color/);
  });

  it('rejects a translucent color token with a named-token error', () => {
    expect(() =>
      buildDesignTokensPayload(
        BASE_CSS.replace(
          '--ecoma-color-foreground: oklch(0.145 0 0);',
          '--ecoma-color-foreground: oklch(0.145 0 0 / 40%);',
        ),
        'a'.repeat(64),
      ),
    ).toThrow(ArtifactError);
    expect(() =>
      buildDesignTokensPayload(
        BASE_CSS.replace(
          '--ecoma-color-foreground: oklch(0.145 0 0);',
          '--ecoma-color-foreground: oklch(0.145 0 0 / 40%);',
        ),
        'a'.repeat(64),
      ),
    ).toThrow(/token --ecoma-color-foreground in theme light/);
  });
});
