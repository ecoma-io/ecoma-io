import { describe, expect, it } from 'vitest';

import { DEFAULT_MASTERY_PERCENTAGE } from './questions';
import { quizArtifactType, parseQuizPayload } from './quiz';

function quizPayload(overrides: Record<string, unknown> = {}): unknown {
  return {
    title: 'A quiz',
    questions: [
      {
        id: 'only-question',
        prompt: 'Pick one.',
        type: 'single',
        options: [
          { id: 'a', label: 'First.', correct: true },
          { id: 'b', label: 'Second.' },
        ],
      },
    ],
    ...overrides,
  };
}

describe('quiz payload parsing', () => {
  it('ships a fixtures payload that passes its own schema', () => {
    expect(quizArtifactType.fixtures.length).toBeGreaterThan(0);
    for (const fixture of quizArtifactType.fixtures) {
      expect(() => parseQuizPayload(fixture)).not.toThrow();
    }
  });

  it('defaults the mastery threshold and retry allowance', () => {
    expect(DEFAULT_MASTERY_PERCENTAGE).toBe(80);
    const quiz = parseQuizPayload(quizPayload());
    expect(quiz.assessment).toBeUndefined();
  });

  it('rejects an empty question list', () => {
    expect(() => parseQuizPayload(quizPayload({ questions: [] }))).toThrow(
      /quiz payload does not match its schema/u,
    );
  });

  it('rejects an assessment missing allowRetry', () => {
    expect(() =>
      parseQuizPayload(quizPayload({ assessment: { masteryPercentage: 80 } })),
    ).toThrow(/quiz payload does not match its schema/u);
  });

  it('rejects a duplicated question id', () => {
    const duplicated = quizPayload() as { questions: unknown[] };
    expect(() =>
      parseQuizPayload({
        ...duplicated,
        questions: [...duplicated.questions, ...duplicated.questions],
      }),
    ).toThrow(/question id "only-question" is used more than once/u);
  });
});
