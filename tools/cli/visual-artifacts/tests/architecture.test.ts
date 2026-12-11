import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = resolve(import.meta.dirname, '../src');

interface Layer {
  readonly name: string;
  readonly root: string;
  readonly banned: readonly string[];
}

const LAYERS: Layer[] = [
  {
    name: 'domain',
    root: join(SRC_ROOT, 'domain'),
    banned: ['commands', 'renderers', 'sources', 'validators'],
  },
  {
    name: 'renderers',
    root: join(SRC_ROOT, 'renderers'),
    banned: ['commands'],
  },
  { name: 'sources', root: join(SRC_ROOT, 'sources'), banned: ['commands'] },
  {
    name: 'validators',
    root: join(SRC_ROOT, 'validators'),
    banned: ['commands'],
  },
];

const IMPORT_PATTERNS: RegExp[] = [
  /\bfrom\s+'([^']+)'/gu,
  /\bimport\s+'([^']+)'/gu,
  /\bimport\s*\(\s*'([^']+)'/gu,
];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function importSpecifiersOf(source: string): string[] {
  const specifiers: string[] = [];
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      specifiers.push(match[1] ?? '');
    }
  }
  return specifiers;
}

function violationFor(
  file: string,
  banned: readonly string[],
): string | undefined {
  const source = readFileSync(file, 'utf8');
  for (const specifier of importSpecifiersOf(source)) {
    if (!specifier.startsWith('.')) {
      continue;
    }
    const relativeToSrc = relative(SRC_ROOT, resolve(dirname(file), specifier));
    const [firstSegment] = relativeToSrc.split(sep);
    if (banned.includes(firstSegment ?? '')) {
      return `${file} imports ${specifier}`;
    }
  }
  return undefined;
}

describe('layering', () => {
  for (const layer of LAYERS) {
    it(`walks a non-empty set of ${layer.name} source files`, () => {
      const files = walk(layer.root).filter((file) => file.endsWith('.ts'));
      expect(files.length).toBeGreaterThan(0);
    });

    it(`keeps every ${layer.name} file free of imports into ${layer.banned.join(' and ')}`, () => {
      const violations = walk(layer.root)
        .filter((file) => file.endsWith('.ts'))
        .map((file) => violationFor(file, layer.banned))
        .filter((violation) => violation !== undefined);
      expect(violations).toEqual([]);
    });
  }
});
