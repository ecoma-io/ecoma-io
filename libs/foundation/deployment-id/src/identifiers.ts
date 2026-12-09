import { createHash } from 'node:crypto';

export const PG_IDENTIFIER_MAX = 63;

export type EnvToken = 'local' | 'preview' | 'staging' | 'prod';

export type PersistentEnv = Extract<EnvToken, 'staging' | 'prod'>;

const ENV_TOKENS: readonly EnvToken[] = ['local', 'preview', 'staging', 'prod'];

const LOCAL_SCHEMA_PREFIX = 'local_';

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

export const localSchema = (worktreePath: string): string => {
  if (!worktreePath) {
    throw new Error('worktreePath must be a non-empty string');
  }
  return (
    LOCAL_SCHEMA_PREFIX +
    createHash('sha256').update(worktreePath, 'utf8').digest('base64url')
  );
};

export const localRole = localSchema;

export const roleSearchPath = (schema: string): string => `${schema}, public`;

export const quoteIdentifier = (name: string): string =>
  `"${name.replaceAll('"', '""')}"`;
