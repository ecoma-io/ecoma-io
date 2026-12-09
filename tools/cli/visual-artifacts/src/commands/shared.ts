import { canonicalize } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import type { Finding } from '../domain/types';

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export function runCommandHandler(
  handler: () => void | Promise<void>,
): Promise<void> {
  return Promise.resolve()
    .then(handler)
    .catch((error: unknown) => {
      if (error instanceof UsageError || error instanceof ArtifactError) {
        console.error(`visual-artifacts: ${error.message}`);
        process.exitCode = 2;
        return;
      }
      throw error;
    });
}

export function requirePositional(
  value: string | undefined,
  label: string,
): string {
  if (value === undefined || value === '') {
    throw new UsageError(`missing required argument: ${label}`);
  }
  return value;
}

export function requireOption(
  value: string | undefined,
  label: string,
): string {
  if (value === undefined || value === '') {
    throw new UsageError(`missing required option: --${label}`);
  }
  return value;
}

export function formatFinding(finding: Finding): string {
  const location = finding.path ?? '(document)';
  return `${location}: ${finding.severity} ${finding.code}: ${finding.message}`;
}

export function printJson(value: unknown): void {
  console.log(canonicalize(value));
}

export function printPrettyJson(value: unknown): void {
  console.log(JSON.stringify(value, null, 2));
}
