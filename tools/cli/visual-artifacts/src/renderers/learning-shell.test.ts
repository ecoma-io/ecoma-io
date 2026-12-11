import { JSDOM, VirtualConsole } from 'jsdom';
import { describe, expect, it } from 'vitest';

import {
  CONTENT_KEY_HEX_LENGTH,
  LEARNING_PROGRESS_STORE_FACTORY_JS,
  type ProgressStore,
  LEARNING_RUNTIME_JS,
  createProgressStore,
  learningBodyHtml,
  learningContentKey,
} from './learning-shell';
import { GRAPH_RUNTIME_JS } from './shared/graph-runtime';

export interface MemoryStorage {
  getItem(name: string): string | null;
  setItem(name: string, value: string): void;
  removeItem(name: string): void;
}

export function memoryStorage(): MemoryStorage {
  const values = new Map<string, string>();
  return {
    getItem(name) {
      return values.has(name) ? (values.get(name) as string) : null;
    },
    setItem(name, value) {
      values.set(name, value);
    },
    removeItem(name) {
      values.delete(name);
    },
  };
}

export function throwingStorage(failOn: 'load' | 'save'): MemoryStorage {
  const values = new Map<string, string>();
  return {
    getItem(name) {
      if (failOn === 'load') {
        throw new Error('storage read failed');
      }
      return values.has(name) ? (values.get(name) as string) : null;
    },
    setItem(name, value) {
      if (failOn === 'save') {
        throw new Error('storage write failed');
      }
      values.set(name, value);
    },
    removeItem(name) {
      values.delete(name);
    },
  };
}

export function testStore(
  storage: MemoryStorage | null,
  artifactType = 'quiz',
): ProgressStore {
  return createProgressStore(storage, 'va-learning', artifactType, 'abc12345');
}

export function openLearningDocument(
  html: string,
  storage: MemoryStorage | null = memoryStorage(),
): {
  dom: JSDOM;
  window: Window & typeof globalThis;
  document: Document;
  pageErrors: unknown[];
} {
  const pageErrors: unknown[] = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (error: unknown) => {
    pageErrors.push(error);
  });
  const dom = new JSDOM(
    html.replace(LEARNING_RUNTIME_JS, '').replace(GRAPH_RUNTIME_JS, ''),
    {
      runScripts: 'dangerously',
      virtualConsole,
    },
  );
  const window = dom.window;
  Object.defineProperty(window, 'localStorage', {
    value: storage,
    configurable: true,
  });
  const runtimeElement = window.document.createElement('script');
  runtimeElement.textContent = `${LEARNING_RUNTIME_JS}
${GRAPH_RUNTIME_JS}`;
  window.document.body.appendChild(runtimeElement);
  return { dom, window, document: window.document, pageErrors };
}

export function click(
  window: Window & typeof globalThis,
  element: Element,
): void {
  element.dispatchEvent(
    new window.MouseEvent('click', { bubbles: true, cancelable: true }),
  );
}

export function mustElement(root: ParentNode, selector: string): HTMLElement {
  const element = root.querySelector<HTMLElement>(selector);
  if (element === null) {
    throw new Error(`expected ${selector} to exist`);
  }
  return element;
}

describe('learning progress store factory', () => {
  it('derives the storage key from prefix, artifact type and content key', () => {
    const storage = memoryStorage();
    const store = testStore(storage, 'lesson');
    expect(store.key).toBe('va-learning/lesson/abc12345');
    expect(store.available()).toBe(true);
  });

  it('round-trips state through the storage double', () => {
    const storage = memoryStorage();
    const store = testStore(storage);
    store.save({ sectionsVisited: { one: true } });
    expect(store.load()).toEqual({ sectionsVisited: { one: true } });
    expect(storage.getItem(store.key)).not.toBeNull();
    store.clear();
    expect(store.load()).toBeNull();
  });

  it('reports no storage when the browser storage is unavailable', () => {
    const store = testStore(null);
    expect(store.available()).toBe(false);
    expect(store.load()).toBeNull();
    expect(store.save({ a: 1 })).toBe(false);
    expect(() => {
      store.clear();
    }).not.toThrow();
  });

  it('survives a storage that throws on read and on write', () => {
    const reading = testStore(throwingStorage('load'));
    expect(reading.load()).toBeNull();
    const writing = testStore(throwingStorage('save'));
    expect(writing.save({ a: 1 })).toBe(false);
  });

  it('treats corrupted stored values as empty state', () => {
    const storage = memoryStorage();
    const store = testStore(storage);
    storage.setItem(store.key, 'not-json{');
    expect(store.load()).toBeNull();
    storage.setItem(store.key, '42');
    expect(store.load()).toBeNull();
    storage.setItem(store.key, '[1,2]');
    expect(store.load()).toBeNull();
    storage.setItem(store.key, JSON.stringify({ scenario: 'garbage' }));
    expect(store.load()).toEqual({ scenario: 'garbage' });
  });

  it('embeds the factory source into the learning runtime', () => {
    expect(LEARNING_RUNTIME_JS).toContain(LEARNING_PROGRESS_STORE_FACTORY_JS);
  });
});

describe('learning content key', () => {
  it('matches the FNV-1a 32-bit golden values', () => {
    expect(learningContentKey('')).toBe('811c9dc5');
    expect(learningContentKey('a')).toBe('e40c292c');
    expect(learningContentKey('foobar')).toBe('bf9cf968');
  });

  it('emits a fixed-length lowercase hex key', () => {
    const key = learningContentKey('{"title":"A lesson"}');
    expect(key).toMatch(/^[0-9a-f]+$/u);
    expect(key).toHaveLength(CONTENT_KEY_HEX_LENGTH);
  });

  it('differs for different payloads', () => {
    expect(learningContentKey('{"a":1}')).not.toBe(
      learningContentKey('{"a":2}'),
    );
  });
});

describe('learning shell body html', () => {
  it('places the config json block after the va-root element', () => {
    const html = learningBodyHtml({
      mode: 'quiz',
      artifactType: 'quiz',
      contentKey: 'abc12345',
      storagePrefix: 'va-learning',
      masteryPercentage: 80,
      allowRetry: true,
    });
    expect(html).toContain('<main id="va-root" class="va-learning"></main>');
    expect(html).toContain(
      '<script type="application/json" id="va-learning-config">',
    );
    expect(html.indexOf('va-learning-config')).toBeGreaterThan(
      html.indexOf('va-root'),
    );
    expect(html).toContain('"masteryPercentage":80');
  });
});
