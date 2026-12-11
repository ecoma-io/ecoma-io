import { describe, expect, it } from 'vitest';

import { contentDeclaresSymbol, declaredNames } from './symbol-declaration';

const TYPESCRIPT_SOURCE = `
export interface PublishTarget {
  readonly name: string;
  get label(): string;
  set label(value: string);
  render(): string;
}
export class Publisher implements PublishTarget {
  #draft(): void {}
  get label(): string { return 'label'; }
  set label(value: string) { void value; }
  publish(): void {}
}
export type PublishState = 'draft' | 'live';
export function publishAll(targets: PublishTarget[]): void {}
export enum PublishMode { Draft, Live }
export const defaultMode = PublishMode.Draft;
const internal = 1;
let counter = 0;
`;

describe('declaredNames', () => {
  it('collects classes, interfaces, type aliases, functions, enums and variables', () => {
    const names = declaredNames(TYPESCRIPT_SOURCE, 'publisher.ts');
    for (const name of [
      'PublishTarget',
      'Publisher',
      'PublishState',
      'publishAll',
      'PublishMode',
      'defaultMode',
      'internal',
      'counter',
    ]) {
      expect(names.has(name)).toBe(true);
    }
    expect(names.has('PublisherPublishTarget')).toBe(false);
  });

  it('indexes class and interface members under their owner', () => {
    const names = declaredNames(TYPESCRIPT_SOURCE, 'publisher.ts');
    expect(names.has('Publisher.publish')).toBe(true);
    expect(names.has('Publisher.label')).toBe(true);
    expect(names.has('PublishTarget.render')).toBe(true);
    expect(names.has('publish')).toBe(false);
    expect(names.has('#draft')).toBe(false);
  });

  it('ignores mentions inside strings and comments', () => {
    const names = declaredNames(
      `const note = 'buildSidecar';\n// buildSidecar\n`,
      'notes.ts',
    );
    expect(names.has('buildSidecar')).toBe(false);
  });
});

describe('contentDeclaresSymbol', () => {
  it('requires a declaration in TypeScript files', () => {
    expect(
      contentDeclaresSymbol(TYPESCRIPT_SOURCE, 'publisher.ts', 'Publisher'),
    ).toBe(true);
    expect(
      contentDeclaresSymbol(
        `const note = 'Publisher';\n`,
        'publisher.ts',
        'Publisher',
      ),
    ).toBe(false);
    expect(
      contentDeclaresSymbol(TYPESCRIPT_SOURCE, 'publisher.ts', 'Publisher.x'),
    ).toBe(false);
  });

  it('falls back to a word-boundary match outside TypeScript files', () => {
    expect(
      contentDeclaresSymbol(
        'uses buildSidecar here',
        'notes.md',
        'buildSidecar',
      ),
    ).toBe(true);
    expect(
      contentDeclaresSymbol(
        'uses buildSidecars here',
        'notes.md',
        'buildSidecar',
      ),
    ).toBe(false);
  });

  it('treats regex metacharacters in the symbol literally', () => {
    expect(contentDeclaresSymbol('calls a.b only', 'notes.md', 'a.b')).toBe(
      true,
    );
    expect(contentDeclaresSymbol('calls axb only', 'notes.md', 'a.b')).toBe(
      false,
    );
  });
});
