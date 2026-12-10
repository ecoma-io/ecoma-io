import { describe, expect, it } from 'vitest';
import {
  domainError,
  err,
  ok,
  type Result,
} from '@workspace/business-primitives';
import { createInMemoryUnitOfWork } from './unit-of-work.ts';

interface Document {
  readonly title: string;
}

describe('createInMemoryUnitOfWork', () => {
  it('commits multiple writes when the work succeeds', async () => {
    const unit = createInMemoryUnitOfWork<Document>();

    const result = await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'first' });
      unit.store.set('doc-2', { title: 'second' });
      return ok('done');
    });

    expect(result).toEqual({ ok: true, value: 'done' });
    expect(unit.store.get('doc-1')).toEqual({ title: 'first' });
    expect(unit.store.get('doc-2')).toEqual({ title: 'second' });
    expect(unit.store.keys()).toEqual(['doc-1', 'doc-2']);
  });

  it('discards every write when the work returns a failed result', async () => {
    const unit = createInMemoryUnitOfWork<Document>();
    await unit.withTransaction(async () => {
      unit.store.set('doc-0', { title: 'committed' });
      return ok('seed');
    });

    const outcome: Result<string> = err(
      domainError('conflict', 'session.expired', 'Session expired.'),
    );
    const result = await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'uncommitted' });
      unit.store.delete('doc-0');
      return outcome;
    });

    expect(result).toEqual({
      ok: false,
      error: domainError('conflict', 'session.expired', 'Session expired.'),
    });
    expect(unit.store.has('doc-1')).toBe(false);
    expect(unit.store.get('doc-0')).toEqual({ title: 'committed' });
  });

  it('rethrows a thrown error and leaves the store unchanged', async () => {
    const unit = createInMemoryUnitOfWork<Document>();

    await expect(
      unit.withTransaction(async () => {
        unit.store.set('doc-1', { title: 'uncommitted' });
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(unit.store.has('doc-1')).toBe(false);
  });

  it('exposes writes to readers inside the transaction before commit', async () => {
    const unit = createInMemoryUnitOfWork<Document>();

    const observed = await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'draft' });
      return ok(unit.store.get('doc-1'));
    });

    expect(observed).toEqual({ ok: true, value: { title: 'draft' } });
  });

  it('hides committed keys deleted inside the transaction', async () => {
    const unit = createInMemoryUnitOfWork<Document>();
    await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'committed' });
      return ok('seed');
    });

    const observed = await unit.withTransaction(async () => {
      unit.store.delete('doc-1');
      return ok({
        deleted: unit.store.get('doc-1'),
        kept: unit.store.has('doc-1'),
      });
    });

    expect(observed).toEqual({
      ok: true,
      value: { deleted: undefined, kept: false },
    });
    expect(unit.store.has('doc-1')).toBe(false);
  });

  it('excludes keys deleted inside the transaction from keys()', async () => {
    const unit = createInMemoryUnitOfWork<Document>();
    await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'committed' });
      unit.store.set('doc-2', { title: 'committed' });
      return ok('seed');
    });

    const observed = await unit.withTransaction(async () => {
      unit.store.delete('doc-1');
      return ok(unit.store.keys());
    });

    expect(observed).toEqual({ ok: true, value: ['doc-2'] });
    expect(unit.store.keys()).toEqual(['doc-2']);
  });

  it('rejects an overlapping transaction on the same store', async () => {
    const unit = createInMemoryUnitOfWork<Document>();

    await expect(
      unit.withTransaction(async () => {
        return unit.withTransaction(async () => ok('nested'));
      }),
    ).rejects.toThrow('A transaction is already active on this store.');
  });

  it('rejects writes outside a transaction', () => {
    const unit = createInMemoryUnitOfWork<Document>();

    expect(() => {
      unit.store.set('doc-1', { title: 'orphan' });
    }).toThrow('Store writes require an active transaction.');
    expect(() => {
      unit.store.delete('doc-1');
    }).toThrow('Store writes require an active transaction.');
  });

  it('applies committed deletes in order of set and delete inside one transaction', async () => {
    const unit = createInMemoryUnitOfWork<Document>();
    await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'kept' });
      return ok('seed');
    });

    await unit.withTransaction(async () => {
      unit.store.delete('doc-1');
      unit.store.set('doc-1', { title: 'replaced' });
      unit.store.set('doc-2', { title: 'new' });
      unit.store.delete('doc-2');
      return ok('done');
    });

    expect(unit.store.get('doc-1')).toEqual({ title: 'replaced' });
    expect(unit.store.has('doc-2')).toBe(false);
  });

  it('accumulates state across sequential transactions', async () => {
    const unit = createInMemoryUnitOfWork<Document>();

    await unit.withTransaction(async () => {
      unit.store.set('doc-1', { title: 'first' });
      return ok('a');
    });
    await unit.withTransaction(async () => {
      unit.store.set('doc-2', { title: 'second' });
      return ok('b');
    });

    expect(unit.store.keys()).toEqual(['doc-1', 'doc-2']);
  });
});
