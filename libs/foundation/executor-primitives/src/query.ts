import type { Result } from '@workspace/business-primitives';

export interface Query {
  readonly kind: 'query';
}

export interface QueryHandler<Q extends Query, R> {
  handle(query: Q): Promise<Result<R>>;
}
