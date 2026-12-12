import type { AggregateRoot, Result } from '@workspace/business-primitives';
import type {
  DomainEventDispatcher,
  UnitOfWork,
} from '@workspace/executor-primitives';

export interface TransactionStep<T> {
  readonly outcome: Result<T>;
  readonly touched: readonly AggregateRoot[];
}

export async function transact<T>(
  unitOfWork: UnitOfWork,
  dispatcher: DomainEventDispatcher,
  work: () => Promise<TransactionStep<T>>,
): Promise<Result<T>> {
  let touched: readonly AggregateRoot[] = [];
  const outcome = await unitOfWork.withTransaction(async () => {
    const step = await work();
    touched = step.touched;
    return step.outcome;
  });
  if (outcome.ok) {
    await dispatcher.dispatch(
      touched.flatMap((aggregate) => aggregate.pullDomainEvents()),
    );
  }
  return outcome;
}
