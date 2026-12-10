import { describe, expect, it } from 'vitest';

import {
  interactiveBookArtifactType,
  parseInteractiveBookPayload,
} from './interactive-book';

function bookPayload(overrides: Record<string, unknown> = {}): unknown {
  return {
    title: 'A book',
    chapters: [
      {
        id: 'chapter-one',
        heading: 'Chapter one',
        sections: [
          {
            id: 'section-one',
            heading: 'Section one',
            blocks: [{ kind: 'prose', text: 'Body.' }],
          },
        ],
      },
    ],
    ...overrides,
  };
}

describe('interactive book payload parsing', () => {
  it('ships a fixtures payload that passes its own schema', () => {
    expect(interactiveBookArtifactType.fixtures.length).toBeGreaterThan(0);
    for (const fixture of interactiveBookArtifactType.fixtures) {
      expect(() => parseInteractiveBookPayload(fixture)).not.toThrow();
    }
  });

  it('accepts a minimal payload', () => {
    expect(parseInteractiveBookPayload(bookPayload()).chapters).toHaveLength(1);
  });

  it('rejects an empty chapter list', () => {
    expect(() =>
      parseInteractiveBookPayload(bookPayload({ chapters: [] })),
    ).toThrow(/interactive-book payload does not match its schema/u);
  });

  it('rejects a duplicated chapter id', () => {
    expect(() =>
      parseInteractiveBookPayload(
        bookPayload({
          chapters: [
            {
              id: 'chapter-one',
              heading: 'One',
              sections: [
                {
                  id: 'a',
                  heading: 'A',
                  blocks: [{ kind: 'prose', text: 'A.' }],
                },
              ],
            },
            {
              id: 'chapter-one',
              heading: 'Two',
              sections: [
                {
                  id: 'b',
                  heading: 'B',
                  blocks: [{ kind: 'prose', text: 'B.' }],
                },
              ],
            },
          ],
        }),
      ),
    ).toThrow(
      /chapters\/1\/id chapter id "chapter-one" is used more than once/u,
    );
  });

  it('rejects a duplicated section id within one chapter', () => {
    expect(() =>
      parseInteractiveBookPayload(
        bookPayload({
          chapters: [
            {
              id: 'chapter-one',
              heading: 'One',
              sections: [
                {
                  id: 'a',
                  heading: 'A',
                  blocks: [{ kind: 'prose', text: 'A.' }],
                },
                {
                  id: 'a',
                  heading: 'B',
                  blocks: [{ kind: 'prose', text: 'B.' }],
                },
              ],
            },
          ],
        }),
      ),
    ).toThrow(
      /section id "a" is used more than once within chapter "chapter-one"/u,
    );
  });

  it('rejects a duplicated interactive block id across chapters', () => {
    expect(() =>
      parseInteractiveBookPayload(
        bookPayload({
          chapters: [
            {
              id: 'one',
              heading: 'One',
              sections: [
                {
                  id: 'a',
                  heading: 'A',
                  blocks: [
                    {
                      kind: 'reveal',
                      id: 'shared',
                      summary: 'S',
                      detail: 'D.',
                    },
                  ],
                },
              ],
            },
            {
              id: 'two',
              heading: 'Two',
              sections: [
                {
                  id: 'b',
                  heading: 'B',
                  blocks: [
                    {
                      kind: 'reveal',
                      id: 'shared',
                      summary: 'S',
                      detail: 'D.',
                    },
                  ],
                },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/interactive block id "shared" is used more than once/u);
  });
});
