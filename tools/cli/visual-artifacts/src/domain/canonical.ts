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

export function fingerprint(value: unknown): string {
  const hex = createHash('sha256').update(canonicalize(value)).digest('hex');
  return `sha256:${hex}`;
}

export function serializeEmbeddedJson(value: unknown): string {
  return canonicalize(value).replaceAll('<', '\\u003c');
}
