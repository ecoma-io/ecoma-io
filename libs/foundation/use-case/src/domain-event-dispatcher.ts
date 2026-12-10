import type { DomainEvent } from '@workspace/domain-model';

export interface DomainEventDispatcher {
  dispatch(events: readonly DomainEvent[]): Promise<void>;
}

export const noopDomainEventDispatcher: DomainEventDispatcher = {
  dispatch: () => Promise.resolve(),
};
