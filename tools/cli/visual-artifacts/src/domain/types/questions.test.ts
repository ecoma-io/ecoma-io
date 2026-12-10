import { describe, expect, it } from 'vitest';

import {
  type Question,
  quizMaxPoints,
  validateQuestionShapes,
} from './questions';

function question(overrides: Partial<Question> = {}): Question {
  return {
    id: 'sample-question',
    prompt: 'Which option holds?',
    type: 'single',
    options: [
      { id: 'a', label: 'First', correct: true },
      { id: 'b', label: 'Second' },
    ],
    ...overrides,
  };
}

describe('question shape validation', () => {
  it('accepts a valid question list', () => {
    expect(() => {
      validateQuestionShapes([question()], 'questions');
    }).not.toThrow();
  });

  it('rejects a duplicated question id', () => {
    expect(() => {
      validateQuestionShapes(
        [question(), question({ id: 'sample-question' })],
        'questions',
      );
    }).toThrow(
      /questions\/1\/id question id "sample-question" is used more than once/u,
    );
  });

  it('rejects a multiple question without a correct option', () => {
    expect(() => {
      validateQuestionShapes(
        [
          question({
            type: 'multiple',
            options: [
              { id: 'a', label: 'First' },
              { id: 'b', label: 'Second' },
            ],
          }),
        ],
        'questions',
      );
    }).toThrow(/type "multiple" requires at least one option/u);
  });

  it('rejects a single question with two correct options', () => {
    expect(() => {
      validateQuestionShapes(
        [
          question({
            options: [
              { id: 'a', label: 'First', correct: true },
              { id: 'b', label: 'Second', correct: true },
            ],
          }),
        ],
        'questions',
      );
    }).toThrow(/type "single" requires exactly one option/u);
  });

  it('rejects a true-false question with no correct option', () => {
    expect(() => {
      validateQuestionShapes(
        [
          question({
            type: 'true-false',
            options: [
              { id: 'true', label: 'True.' },
              { id: 'false', label: 'False.' },
            ],
          }),
        ],
        'questions',
      );
    }).toThrow(/type "true-false" requires exactly one option/u);
  });

  it('rejects a duplicated option id within one question', () => {
    expect(() => {
      validateQuestionShapes(
        [
          question({
            options: [
              { id: 'a', label: 'First', correct: true },
              { id: 'a', label: 'Second' },
            ],
          }),
        ],
        'questions',
      );
    }).toThrow(/options\/1\/id option id "a" is used more than once/u);
  });
});

describe('quiz max points', () => {
  it('sums explicit points and defaults unstated points to one', () => {
    expect(
      quizMaxPoints([
        question({ points: 3 }),
        question({ points: 2 }),
        question(),
      ]),
    ).toBe(6);
  });

  it('returns zero for an empty list', () => {
    expect(quizMaxPoints([])).toBe(0);
  });
});
