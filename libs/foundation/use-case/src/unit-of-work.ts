import type { Result } from '@workspace/domain-model';

export interface UnitOfWork {
  withTransaction<T>(work: () => Promise<Result<T>>): Promise<Result<T>>;
}
