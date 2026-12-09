const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

export const fnv1a32 = (value: string): number => {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of Buffer.from(value, 'utf8')) {
    hash ^= byte;
    hash = Math.imul(hash, FNV_PRIME) >>> 0;
  }
  return hash;
};

export const deploymentSlug = (schema: string, length = 8): string =>
  fnv1a32(schema).toString(16).padStart(length, '0').slice(0, length);
