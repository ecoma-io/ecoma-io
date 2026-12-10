import { describe, expect, it } from 'vitest';

import { lessonArtifactType, parseLessonPayload } from './lesson';

function lessonPayload(overrides: Record<string, unknown> = {}): unknown {
  return {
    title: 'A lesson',
    sections: [
      {
        id: 'one',
        heading: 'One',
        blocks: [{ kind: 'prose', text: 'Body.' }],
      },
    ],
    ...overrides,
  };
}

describe('lesson payload parsing', () => {
  it('ships a fixtures payload that passes its own schema', () => {
    expect(lessonArtifactType.fixtures.length).toBeGreaterThan(0);
    for (const fixture of lessonArtifactType.fixtures) {
      expect(() => parseLessonPayload(fixture)).not.toThrow();
    }
  });

  it('accepts a minimal payload', () => {
    expect(parseLessonPayload(lessonPayload()).sections).toHaveLength(1);
  });

  it('rejects an empty section list', () => {
    expect(() => parseLessonPayload(lessonPayload({ sections: [] }))).toThrow(
      /lesson payload does not match its schema/u,
    );
  });

  it('rejects a duplicated section id', () => {
    expect(() =>
      parseLessonPayload(
        lessonPayload({
          sections: [
            {
              id: 'one',
              heading: 'One',
              blocks: [{ kind: 'prose', text: 'A.' }],
            },
            {
              id: 'one',
              heading: 'Two',
              blocks: [{ kind: 'prose', text: 'B.' }],
            },
          ],
        }),
      ),
    ).toThrow(/sections\/1\/id section id "one" is used more than once/u);
  });

  it('rejects a duplicated interactive block id across sections', () => {
    expect(() =>
      parseLessonPayload(
        lessonPayload({
          sections: [
            {
              id: 'one',
              heading: 'One',
              blocks: [
                { kind: 'reveal', id: 'shared', summary: 'S', detail: 'D.' },
              ],
            },
            {
              id: 'two',
              heading: 'Two',
              blocks: [
                { kind: 'reveal', id: 'shared', summary: 'S', detail: 'D.' },
              ],
            },
          ],
        }),
      ),
    ).toThrow(/interactive block id "shared" is used more than once/u);
  });

  it('rejects a section with the reserved diagram block', () => {
    expect(() =>
      parseLessonPayload(
        lessonPayload({
          sections: [
            {
              id: 'one',
              heading: 'One',
              blocks: [{ kind: 'diagram', diagram: {} }],
            },
          ],
        }),
      ),
    ).toThrow(/kind "diagram" is reserved but deferred/u);
  });
});
