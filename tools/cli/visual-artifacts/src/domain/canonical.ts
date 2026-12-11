import { createHash } from 'node:crypto';

export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortDeep);
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value).sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0,
    );
    return Object.fromEntries(
      entries.map(([key, nested]) => [key, sortDeep(nested)]),
    );
  }
  return value;
}

export function canonicalize(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

export function normalizeSourceText(text: string): string {
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return withoutBom
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeStrings(value: unknown): unknown {
  if (typeof value === 'string') {
    return normalizeSourceText(value);
  }
  if (Array.isArray(value)) {
    return value.map(normalizeStrings);
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        normalizeStrings(nested),
      ]),
    );
  }
  return value;
}

export function fingerprint(value: unknown): string {
  const hex = createHash('sha256')
    .update(canonicalize(normalizeStrings(value)))
    .digest('hex');
  return `sha256:${hex}`;
}

export function serializeEmbeddedJson(value: unknown): string {
  return canonicalize(value).replaceAll('<', '\\u003c');
}
