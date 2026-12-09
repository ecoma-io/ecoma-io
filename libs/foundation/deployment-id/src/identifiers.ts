export const PG_IDENTIFIER_MAX = 63;

export type EnvToken = 'local' | 'preview' | 'staging' | 'prod';

export type PersistentEnv = Extract<EnvToken, 'staging' | 'prod'>;

const ENV_TOKENS: readonly EnvToken[] = ['local', 'preview', 'staging', 'prod'];

const LOCAL_SCHEMA_PREFIX = 'local_';

const B64_GROUP_LENGTH = 4;

const MAX_ENCODED_LENGTH =
  Math.floor(
    (PG_IDENTIFIER_MAX - LOCAL_SCHEMA_PREFIX.length) / B64_GROUP_LENGTH,
  ) * B64_GROUP_LENGTH;

export const envTokens = (): readonly EnvToken[] => ENV_TOKENS;

export const isEnvToken = (value: string): value is EnvToken =>
  (ENV_TOKENS as readonly string[]).includes(value);

export const isPersistentEnv = (value: string): value is PersistentEnv =>
  value === 'staging' || value === 'prod';

const assertPr = (pr: number): void => {
  if (!Number.isInteger(pr) || pr < 1) {
    throw new RangeError(`pr must be a positive integer, got ${pr}`);
  }
};

export const previewSchema = (pr: number): string => {
  assertPr(pr);
  return `pr_${pr}`;
};

export const previewStack = (pr: number): string => {
  assertPr(pr);
  return `pr-${pr}`;
};

export const previewRole = (pr: number): string => `${previewSchema(pr)}_rw`;

export const envRole = (env: PersistentEnv): string => `${env}_rw`;

const base64url = (value: string): string =>
  Buffer.from(value, 'utf8').toString('base64url');

export const localSchema = (worktreePath: string): string => {
  if (!worktreePath) {
    throw new Error('worktreePath must be a non-empty string');
  }
  return (
    LOCAL_SCHEMA_PREFIX + base64url(worktreePath).slice(0, MAX_ENCODED_LENGTH)
  );
};

export const localRole = localSchema;

export const decodeLocalSchema = (schema: string): string => {
  if (!schema.startsWith(LOCAL_SCHEMA_PREFIX)) {
    throw new Error(`not a local schema name: ${schema}`);
  }
  const encoded = schema.slice(LOCAL_SCHEMA_PREFIX.length);
  const padding = '='.repeat(
    (B64_GROUP_LENGTH - (encoded.length % B64_GROUP_LENGTH)) % B64_GROUP_LENGTH,
  );
  const std = encoded.replaceAll('-', '+').replaceAll('_', '/') + padding;
  return Buffer.from(std, 'base64').toString('utf8');
};

export const roleSearchPath = (schema: string): string => `${schema}, public`;

export const quoteIdentifier = (name: string): string =>
  `"${name.replaceAll('"', '""')}"`;
