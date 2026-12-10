import { describe, expect, it } from 'vitest';

import {
  type LessonBlock,
  codeLineCount,
  interactiveBlockId,
  parseLessonBlocks,
} from './lesson-blocks';

function prose(text = 'Some prose.'): LessonBlock {
  return { kind: 'prose', text };
}

function walkthrough(
  overrides: Partial<Extract<LessonBlock, { kind: 'walkthrough' }>> = {},
): LessonBlock {
  return {
    kind: 'walkthrough',
    id: 'walk',
    language: 'ts',
    code: 'a\nb\nc',
    steps: [
      {
        id: 'first',
        title: 'First',
        lineStart: 1,
        lineEnd: 2,
        text: 'First step.',
      },
    ],
    ...overrides,
  };
}

describe('lesson block parsing', () => {
  it('accepts a valid block list', () => {
    expect(parseLessonBlocks([prose(), walkthrough()], 'blocks')).toHaveLength(
      2,
    );
  });

  it('rejects an empty block list', () => {
    expect(() => parseLessonBlocks([], 'blocks')).toThrow(
      /blocks carries at least one block/u,
    );
  });

  it('rejects a non-array value', () => {
    expect(() => parseLessonBlocks('text', 'blocks')).toThrow(
      /blocks must be an array of blocks/u,
    );
  });

  it('rejects a block kind outside the allowed set', () => {
    expect(() =>
      parseLessonBlocks([walkthrough()], 'blocks', ['prose']),
    ).toThrow(/blocks\/0 kind "walkthrough" is not allowed here/u);
  });

  it('rejects a block missing a required field for its kind', () => {
    expect(() =>
      parseLessonBlocks(
        [{ kind: 'callout', text: 'Body.' } as LessonBlock],
        'blocks',
      ),
    ).toThrow(/blocks\/0 kind "callout" requires a "variant" field/u);
  });

  it('rejects the reserved diagram kind with the deferral message', () => {
    expect(() =>
      parseLessonBlocks(
        [{ kind: 'diagram', diagram: {} } as LessonBlock],
        'blocks',
      ),
    ).toThrow(
      /kind "diagram" is reserved but deferred: the W4 diagram contract/u,
    );
  });
});

describe('walkthrough block validation', () => {
  it('rejects duplicate step ids', () => {
    expect(() =>
      parseLessonBlocks(
        [
          walkthrough({
            steps: [
              { id: 'step', title: 'A', lineStart: 1, lineEnd: 1, text: 'A.' },
              { id: 'step', title: 'B', lineStart: 2, lineEnd: 2, text: 'B.' },
            ],
          }),
        ],
        'blocks',
      ),
    ).toThrow(/steps\/1\/id step id "step" is used more than once/u);
  });

  it('rejects a step whose line range is reversed', () => {
    expect(() =>
      parseLessonBlocks(
        [
          walkthrough({
            steps: [
              { id: 'step', title: 'A', lineStart: 3, lineEnd: 1, text: 'A.' },
            ],
          }),
        ],
        'blocks',
      ),
    ).toThrow(/lineEnd 1 is below lineStart 3/u);
  });

  it('rejects a step beyond the walkthrough code', () => {
    expect(() =>
      parseLessonBlocks(
        [
          walkthrough({
            steps: [
              { id: 'step', title: 'A', lineStart: 1, lineEnd: 9, text: 'A.' },
            ],
          }),
        ],
        'blocks',
      ),
    ).toThrow(/lineEnd 9 is beyond the 3 lines of the walkthrough code/u);
  });

  it('rejects a walkthrough without steps', () => {
    expect(() =>
      parseLessonBlocks([walkthrough({ steps: [] })], 'blocks'),
    ).toThrow(/a walkthrough carries 1 to 40 steps, got 0/u);
  });
});

describe('terminal and quiz block bounds', () => {
  it('rejects a simulated terminal without steps', () => {
    expect(() =>
      parseLessonBlocks(
        [{ kind: 'terminal', id: 'term', title: 'Terminal', steps: [] }],
        'blocks',
      ),
    ).toThrow(/a simulated terminal carries 1 to 30 steps, got 0/u);
  });

  it('rejects an inline knowledge check without questions', () => {
    expect(() =>
      parseLessonBlocks(
        [{ kind: 'quiz', id: 'check', questions: [] }],
        'blocks',
      ),
    ).toThrow(/blocks\/0\/questions/u);
  });
});

describe('lesson block helpers', () => {
  it('counts code lines', () => {
    expect(codeLineCount('a\nb\nc')).toBe(3);
    expect(codeLineCount('one line')).toBe(1);
  });

  it('reports the interactive id only for stateful block kinds', () => {
    expect(interactiveBlockId(prose())).toBeUndefined();
    expect(interactiveBlockId(walkthrough())).toBe('walk');
    expect(
      interactiveBlockId({
        kind: 'reveal',
        id: 'r',
        summary: 'S',
        detail: 'D.',
      }),
    ).toBe('r');
  });
});
