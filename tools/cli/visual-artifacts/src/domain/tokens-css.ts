import { ArtifactError } from './errors';

export interface ParsedToken {
  readonly name: string;
  readonly value: string;
}

export interface TokensCssDocument {
  readonly motion: readonly ParsedToken[];
  readonly brand: readonly ParsedToken[];
  readonly light: readonly ParsedToken[];
  readonly dark: readonly ParsedToken[];
}

const TOKEN_NAME_PATTERN = /^--ecoma-[a-z0-9-]+$/;
const MOTION_AXIS_PREFIXES: readonly string[] = [
  '--ecoma-duration-',
  '--ecoma-ease-',
  '--ecoma-delay-',
];
const MAX_TOKEN_VALUE_LENGTH = 200;

type TokenBin = 'motion' | 'brand' | 'light' | 'dark';

interface RawBlock {
  readonly selector: string;
  readonly body: string;
  readonly atRule?: string;
}

function stripBlockComments(css: string): string {
  return css.replaceAll(/\/\*[\s\S]*?\*\//g, '');
}

function scanBlocks(
  css: string,
  atRule: string | undefined,
  out: RawBlock[],
): void {
  let position = 0;
  while (position < css.length) {
    const open = css.indexOf('{', position);
    if (open === -1) {
      return;
    }
    const selector = css.slice(position, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < css.length && depth > 0) {
      const char = css[cursor];
      if (char === '{') {
        depth += 1;
      } else if (char === '}') {
        depth -= 1;
      }
      cursor += 1;
    }
    const body = css.slice(open + 1, depth === 0 ? cursor - 1 : cursor);
    out.push({ selector, body, atRule });
    if (selector.startsWith('@')) {
      scanBlocks(body, selector, out);
    }
    position = cursor;
  }
}

function rawBlocks(css: string): RawBlock[] {
  const blocks: RawBlock[] = [];
  scanBlocks(css, undefined, blocks);
  return blocks;
}

function binFor(block: RawBlock): TokenBin | undefined {
  if (block.selector.startsWith('@')) {
    return undefined;
  }
  const normalized = block.selector.replaceAll(/\s+/gu, '');
  if (normalized === ':root') {
    return 'motion';
  }
  if (normalized === ':root,.light') {
    return 'light';
  }
  if (normalized === '.dark') {
    return 'dark';
  }
  if (block.body.includes('--ecoma-')) {
    throw new ArtifactError(
      `tokens.css selector "${block.selector}" is not a known token block`,
    );
  }
  return undefined;
}

function declarationsOf(block: RawBlock): ParsedToken[] {
  const tokens: ParsedToken[] = [];
  for (const raw of block.body.split(';')) {
    const declaration = raw.trim();
    if (declaration === '') {
      continue;
    }
    const separator = declaration.indexOf(':');
    if (separator === -1) {
      throw new ArtifactError(
        `tokens.css declaration "${declaration}" in selector "${block.selector}" has no ":" separator`,
      );
    }
    const name = declaration.slice(0, separator).trim();
    const value = declaration.slice(separator + 1).trim();
    if (!TOKEN_NAME_PATTERN.test(name)) {
      throw new ArtifactError(
        `tokens.css declaration "${declaration}" in selector "${block.selector}" is not an --ecoma-* token`,
      );
    }
    if (value === '' || value.length > MAX_TOKEN_VALUE_LENGTH) {
      throw new ArtifactError(
        `tokens.css token ${name} has an empty or oversized value`,
      );
    }
    tokens.push({ name, value });
  }
  return tokens;
}

function requireAxis(
  tokens: ParsedToken[],
  axis: string,
  matches: (name: string) => boolean,
): void {
  for (const token of tokens) {
    if (!matches(token.name)) {
      throw new ArtifactError(
        `tokens.css token ${token.name} does not belong to the ${axis} axis`,
      );
    }
  }
}

function requireNonEmpty(tokens: ParsedToken[], label: string): void {
  if (tokens.length === 0) {
    throw new ArtifactError(`tokens.css is missing its ${label} tokens`);
  }
}

function sortByName(tokens: ParsedToken[]): ParsedToken[] {
  return [...tokens].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  );
}

export function parseTokensCss(css: string): TokensCssDocument {
  const bins: Record<
    TokenBin,
    { tokens: ParsedToken[]; origins: Map<string, string> }
  > = {
    motion: { tokens: [], origins: new Map() },
    brand: { tokens: [], origins: new Map() },
    light: { tokens: [], origins: new Map() },
    dark: { tokens: [], origins: new Map() },
  };
  for (const block of rawBlocks(stripBlockComments(css))) {
    const bin = binFor(block);
    if (bin === undefined) {
      continue;
    }
    if (block.atRule !== undefined) {
      throw new ArtifactError(
        `tokens.css selector "${block.selector}" inside at-rule "${block.atRule}" is not supported: token blocks must be top-level`,
      );
    }
    for (const token of declarationsOf(block)) {
      const target =
        bin === 'motion' || bin === 'dark'
          ? bin
          : token.name.startsWith('--ecoma-brand-')
            ? 'brand'
            : 'light';
      const bucket = bins[target];
      const origin = bucket.origins.get(token.name);
      if (origin !== undefined) {
        throw new ArtifactError(
          `tokens.css token ${token.name} is declared more than once (in selector "${origin}" and selector "${block.selector}")`,
        );
      }
      bucket.origins.set(token.name, block.selector);
      bucket.tokens.push(token);
    }
  }
  requireAxis(bins.motion.tokens, 'motion', (name) =>
    MOTION_AXIS_PREFIXES.some((prefix) => name.startsWith(prefix)),
  );
  requireAxis(bins.brand.tokens, 'brand', (name) =>
    name.startsWith('--ecoma-brand-'),
  );
  requireAxis(bins.light.tokens, 'semantic color', (name) =>
    name.startsWith('--ecoma-color-'),
  );
  requireAxis(bins.dark.tokens, 'semantic color', (name) =>
    name.startsWith('--ecoma-color-'),
  );
  requireNonEmpty(bins.motion.tokens, 'motion');
  requireNonEmpty(bins.brand.tokens, 'brand');
  requireNonEmpty(bins.light.tokens, 'light');
  requireNonEmpty(bins.dark.tokens, 'dark');
  return {
    motion: sortByName(bins.motion.tokens),
    brand: sortByName(bins.brand.tokens),
    light: sortByName(bins.light.tokens),
    dark: sortByName(bins.dark.tokens),
  };
}
