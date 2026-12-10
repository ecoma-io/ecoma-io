import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type DesignTokenThemeId = 'light' | 'dark';

export interface DesignTokenEntry {
  readonly name: string;
  readonly value: string;
}

export interface DesignTokenTheme {
  readonly id: DesignTokenThemeId;
  readonly tokens: readonly DesignTokenEntry[];
}

export interface DesignTokenContrast {
  readonly theme: DesignTokenThemeId;
  readonly foreground: string;
  readonly background: string;
  readonly ratio: number;
}

export interface DesignTokensPayload {
  readonly title: string;
  readonly source: string;
  readonly digest: string;
  readonly motion: readonly DesignTokenEntry[];
  readonly brand: readonly DesignTokenEntry[];
  readonly themes: readonly DesignTokenTheme[];
  readonly contrast: readonly DesignTokenContrast[];
}

export const DESIGN_TOKENS_AUTHORING_REF = 'docs/design/design-tokens.md';

const TOKEN_ENTRY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    name: {
      type: 'string',
      pattern: '^--ecoma-[a-z0-9-]+$',
      maxLength: 100,
    },
    value: { type: 'string', minLength: 1, maxLength: 200 },
  },
  required: ['name', 'value'],
  additionalProperties: false,
};

const THEME_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', enum: ['light', 'dark'] },
    tokens: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: TOKEN_ENTRY_SCHEMA,
    },
  },
  required: ['id', 'tokens'],
  additionalProperties: false,
};

const CONTRAST_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    theme: { type: 'string', enum: ['light', 'dark'] },
    foreground: {
      type: 'string',
      pattern: '^--ecoma-[a-z0-9-]+$',
      maxLength: 100,
    },
    background: {
      type: 'string',
      pattern: '^--ecoma-[a-z0-9-]+$',
      maxLength: 100,
    },
    ratio: { type: 'number', minimum: 1, maximum: 21 },
  },
  required: ['theme', 'foreground', 'background', 'ratio'],
  additionalProperties: false,
};

export const DESIGN_TOKENS_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    source: { type: 'string', minLength: 1, maxLength: 300 },
    digest: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    motion: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: TOKEN_ENTRY_SCHEMA,
    },
    brand: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: TOKEN_ENTRY_SCHEMA,
    },
    themes: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: THEME_SCHEMA,
    },
    contrast: {
      type: 'array',
      minItems: 1,
      uniqueItems: true,
      items: CONTRAST_SCHEMA,
    },
  },
  required: [
    'title',
    'source',
    'digest',
    'motion',
    'brand',
    'themes',
    'contrast',
  ],
  additionalProperties: false,
};

const validateDesignTokensPayload = ajv.compile<DesignTokensPayload>(
  DESIGN_TOKENS_PAYLOAD_SCHEMA,
);

function validateContrastReferences(payload: DesignTokensPayload): void {
  const tokensByTheme = new Map<DesignTokenThemeId, Set<string>>();
  for (const [themeIndex, theme] of payload.themes.entries()) {
    if (tokensByTheme.has(theme.id)) {
      throw new ArtifactError(
        `themes/${themeIndex}/id theme "${theme.id}" appears more than once`,
      );
    }
    tokensByTheme.set(
      theme.id,
      new Set(theme.tokens.map((token) => token.name)),
    );
  }
  for (const [index, entry] of payload.contrast.entries()) {
    const names = tokensByTheme.get(entry.theme);
    if (names === undefined) {
      throw new ArtifactError(
        `contrast/${index}/theme references theme "${entry.theme}" which has no token list`,
      );
    }
    if (!names.has(entry.foreground)) {
      throw new ArtifactError(
        `contrast/${index}/foreground references token "${entry.foreground}" missing from theme "${entry.theme}"`,
      );
    }
    if (!names.has(entry.background)) {
      throw new ArtifactError(
        `contrast/${index}/background references token "${entry.background}" missing from theme "${entry.theme}"`,
      );
    }
  }
}

export function parseDesignTokensPayload(value: unknown): DesignTokensPayload {
  if (!validateDesignTokensPayload(value)) {
    throw new ArtifactError(
      `design-tokens payload does not match its schema: ${formatAjvErrors(validateDesignTokensPayload.errors)}`,
    );
  }
  validateContrastReferences(value);
  return value;
}

export const designTokensArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'design-tokens',
  payloadSchema: DESIGN_TOKENS_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [designTokensFixture()],
  authoringRef: DESIGN_TOKENS_AUTHORING_REF,
});

function designTokensFixture(): DesignTokensPayload {
  return {
    title: 'Design tokens fixture',
    source: 'libs/foundation/ui-foundation/src/styles/tokens.css',
    digest: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    motion: [{ name: '--ecoma-duration-standard', value: '150ms' }],
    brand: [
      { name: '--ecoma-brand-primary', value: 'oklch(0.571 0.236 260.256)' },
    ],
    themes: [
      {
        id: 'light',
        tokens: [
          { name: '--ecoma-color-background', value: 'oklch(1 0 0)' },
          { name: '--ecoma-color-foreground', value: 'oklch(0.145 0 0)' },
        ],
      },
      {
        id: 'dark',
        tokens: [
          { name: '--ecoma-color-background', value: 'oklch(0.145 0 0)' },
          { name: '--ecoma-color-foreground', value: 'oklch(0.985 0 0)' },
        ],
      },
    ],
    contrast: [
      {
        theme: 'light',
        foreground: '--ecoma-color-background',
        background: '--ecoma-color-foreground',
        ratio: 17.19,
      },
      {
        theme: 'dark',
        foreground: '--ecoma-color-background',
        background: '--ecoma-color-foreground',
        ratio: 2.5,
      },
    ],
  };
}
