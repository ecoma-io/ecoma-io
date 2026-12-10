import type { Result } from '@workspace/business-primitives';

export interface UnitOfWork {
  withTransaction<T>(work: () => Promise<Result<T>>): Promise<Result<T>>;
}

export interface KeyValueStore<V> {
  get(key: string): V | undefined;
  has(key: string): boolean;
  set(key: string, value: V): void;
  delete(key: string): void;
  keys(): readonly string[];
}

export interface InMemoryUnitOfWork<V> extends UnitOfWork {
  readonly store: KeyValueStore<V>;
}

export function createInMemoryUnitOfWork<V>(): InMemoryUnitOfWork<V> {
  const committed = new Map<string, V>();
  const journal = new Map<string, V>();
  const deletions = new Set<string>();
  let active = false;

  const requireActive = (): void => {
    if (!active) {
      throw new Error('Store writes require an active transaction.');
    }
  };

  const store: KeyValueStore<V> = {
    get: (key) => {
      if (active) {
        const journaled = journal.get(key);
        if (journaled !== undefined) {
          return journaled;
        }
        if (deletions.has(key)) {
          return undefined;
        }
      }
      return committed.get(key);
    },
    has: (key) => store.get(key) !== undefined,
    set: (key, value) => {
      requireActive();
      journal.set(key, value);
      deletions.delete(key);
    },
    delete: (key) => {
      requireActive();
      deletions.add(key);
      journal.delete(key);
    },
    keys: () => {
      const keys = new Set(committed.keys());
      for (const key of journal.keys()) {
        keys.add(key);
      }
      for (const key of deletions) {
        keys.delete(key);
      }
      return [...keys];
    },
  };

  const begin = (): void => {
    active = true;
    journal.clear();
    deletions.clear();
  };

  const commit = (): void => {
    for (const key of deletions) {
      committed.delete(key);
    }
    for (const [key, value] of journal) {
      committed.set(key, value);
    }
  };

  const release = (): void => {
    journal.clear();
    deletions.clear();
    active = false;
  };

  return {
    store,
    withTransaction<T>(work: () => Promise<Result<T>>): Promise<Result<T>> {
      if (active) {
        throw new Error('A transaction is already active on this store.');
      }
      begin();
      return work().then(
        (result) => {
          if (result.ok) {
            commit();
          }
          release();
          return result;
        },
        (error: unknown) => {
          release();
          throw error;
        },
      );
    },
  };
}
