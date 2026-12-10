export type DomainErrorCategory =
  'validation' | 'invariant' | 'not-found' | 'conflict' | 'unauthorized';

export interface DomainError {
  readonly code: string;
  readonly category: DomainErrorCategory;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
}

const codePattern = /^[a-z][a-z0-9]*\.[a-z0-9-]+(\.[a-z0-9-]+)*$/;

export function domainError(
  category: DomainErrorCategory,
  code: string,
  message: string,
  details: Readonly<Record<string, unknown>> = {},
): DomainError {
  if (!codePattern.test(code)) {
    throw new TypeError(
      `Domain error code must be dot-separated kebab-case, got "${code}".`,
    );
  }
  if (message.trim().length === 0) {
    throw new TypeError('Domain error message must not be empty.');
  }
  return Object.freeze({
    category,
    code,
    message,
    details: Object.freeze({ ...details }),
  });
}

export class DomainIntegrityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DomainIntegrityError';
  }
}
