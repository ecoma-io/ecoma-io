import { describe, expect, it } from 'vitest';
import { domainError, err, ok } from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from '@workspace/executor-primitives';
import type { DomainEventDispatcher } from '@workspace/executor-primitives';
import { ConsentArtifact } from '@workspace/consent-evidence-business';
import { transact } from './transaction.ts';

const occurredAt = new Date('2026-12-12T10:00:00.000Z');

function recordingDispatcher(): DomainEventDispatcher & {
  readonly names: string[];
} {
  const names: string[] = [];
  return {
    names,
    dispatch: async (events) => {
      names.push(...events.map((event) => event.name));
    },
  };
}

function appendedArtifact(): ConsentArtifact {
  const appended = ConsentArtifact.append({
    eventId: 'evt-1',
    sourceGrantId: 'grant-1',
    subjectId: 'subject-1',
    action: 'grant',
    policyVersion: '2026-06',
    purpose: 'marketing-email',
    surface: 'web-checkout',
    occurredAt,
    appendedAt: occurredAt,
  });
  if (!appended.ok) {
    throw new Error('fixture append failed');
  }
  return appended.value;
}

describe('transact', () => {
  it('commits the outcome and dispatches the drained events on success', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const artifact = appendedArtifact();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok({ artifactId: artifact.id }),
      touched: [artifact],
    }));

    expect(result).toMatchObject({
      ok: true,
      value: { artifactId: 'consent-artifact:evt-1' },
    });
    expect(dispatcher.names).toHaveLength(1);
    expect(artifact.pullDomainEvents()).toHaveLength(0);
  });

  it('dispatches nothing when the outcome fails', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();
    const artifact = appendedArtifact();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: err(
        domainError('validation', 'evidence.invalid-action', 'Bad action.'),
      ),
      touched: [artifact],
    }));

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-action' },
    });
    expect(dispatcher.names).toHaveLength(0);
    expect(artifact.pullDomainEvents()).toHaveLength(1);
  });

  it('propagates a unit-of-work failure without dispatching', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();

    const run = transact(unitOfWork, dispatcher, async () => {
      throw new Error('journal broke');
    });

    await expect(run).rejects.toThrow('journal broke');
    expect(dispatcher.names).toHaveLength(0);
  });

  it('dispatches an empty batch when nothing was touched', async () => {
    const unitOfWork = createInMemoryUnitOfWork();
    const dispatcher = recordingDispatcher();

    const result = await transact(unitOfWork, dispatcher, async () => ({
      outcome: ok(undefined),
      touched: [],
    }));

    expect(result).toMatchObject({ ok: true });
    expect(dispatcher.names).toHaveLength(0);
  });
});
