import { describe, expect, it } from 'vitest';
import { noopDomainEventDispatcher } from './domain-event-dispatcher.ts';

describe('noopDomainEventDispatcher', () => {
  it('accepts domain events without performing any work', async () => {
    await expect(
      noopDomainEventDispatcher.dispatch([]),
    ).resolves.toBeUndefined();
  });
});
