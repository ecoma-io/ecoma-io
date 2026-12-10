import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { errorMessage } from '@workspace/process';
import {
  contrastRatio,
  parseCssColor,
  type RgbColor,
} from '@workspace/ui-foundation';

import { fingerprint } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { sha256Hex } from '../domain/sidecar';
import { parseTokensCss } from '../domain/tokens-css';
import type {
  AdapterContext,
  AdapterOutput,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import {
  designTokensArtifactType,
  type DesignTokenContrast,
  type DesignTokenThemeId,
  type DesignTokensPayload,
} from '../domain/types/design-tokens';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';

export const UI_FOUNDATION_TOKENS_PATH =
  'libs/foundation/ui-foundation/src/styles/tokens.css';

interface ParsedColorToken {
  readonly name: string;
  readonly color: RgbColor;
}

function parsedColors(
  themeId: DesignTokenThemeId,
  tokens: readonly { readonly name: string; readonly value: string }[],
): ParsedColorToken[] {
  return tokens.map((token) => {
    const color = parseCssColor(token.value);
    if (color === null) {
      throw new ArtifactError(
        `design-tokens contrast: token ${token.name} in theme ${themeId} has a value "${token.value}" that is not a parseable color`,
      );
    }
    if (color.alpha !== 1) {
      throw new ArtifactError(
        `design-tokens contrast: token ${token.name} in theme ${themeId} has a translucent value "${token.value}"; only opaque colors participate in the contrast matrix`,
      );
    }
    return { name: token.name, color };
  });
}

function contrastForTheme(
  themeId: DesignTokenThemeId,
  tokens: readonly { readonly name: string; readonly value: string }[],
): DesignTokenContrast[] {
  const parsed = parsedColors(themeId, tokens);
  const entries: DesignTokenContrast[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    for (let j = i + 1; j < parsed.length; j += 1) {
      const foreground = parsed[i];
      const background = parsed[j];
      if (foreground === undefined || background === undefined) {
        continue;
      }
      const ratio =
        Math.round(contrastRatio(foreground.color, background.color) * 100) /
        100;
      entries.push({
        theme: themeId,
        foreground: foreground.name,
        background: background.name,
        ratio,
      });
    }
  }
  return entries;
}

export function buildDesignTokensPayload(
  tokensCss: string,
  digest: string,
): DesignTokensPayload {
  const document = parseTokensCss(tokensCss);
  return {
    title: 'UI Foundation Design Tokens',
    source: UI_FOUNDATION_TOKENS_PATH,
    digest,
    motion: document.motion,
    brand: document.brand,
    themes: [
      { id: 'light', tokens: document.light },
      { id: 'dark', tokens: document.dark },
    ],
    contrast: [
      ...contrastForTheme('light', document.light),
      ...contrastForTheme('dark', document.dark),
    ],
  };
}

export const uiFoundationSourceAdapter: SourceAdapter = {
  sourceType: 'ui-foundation',
  sourceArgument: 'none',
  artifactTypeIds: ['design-tokens'],
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    if (ref.kind !== 'ui-foundation') {
      throw new ArtifactError(
        `source adapter ui-foundation requires a source ref of kind ui-foundation, got ${ref.kind}`,
      );
    }
    const tokensPath = join(context.workspaceRoot, UI_FOUNDATION_TOKENS_PATH);
    let raw: Buffer;
    try {
      raw = readFileSync(tokensPath);
    } catch (error) {
      throw new ArtifactError(
        `cannot read ui-foundation tokens file ${tokensPath}: ${errorMessage(error)}`,
      );
    }
    const payload = buildDesignTokensPayload(
      raw.toString('utf8'),
      sha256Hex(raw),
    );
    return Promise.resolve({
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: designTokensArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'ui-foundation', ref },
    });
  },
};
