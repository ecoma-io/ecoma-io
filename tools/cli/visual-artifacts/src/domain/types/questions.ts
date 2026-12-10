import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';

export const DEFAULT_MASTERY_PERCENTAGE = 80;

export type QuestionKind = 'single' | 'multiple' | 'true-false';

export type QuestionStimulusKind = 'code' | 'terminal' | 'prose';

export interface QuestionStimulus {
  readonly kind: QuestionStimulusKind;
  readonly text: string;
  readonly language?: string;
}

export interface QuestionOption {
  readonly id: string;
  readonly label: string;
  readonly correct?: boolean;
  readonly feedback?: string;
}

export interface Question {
  readonly id: string;
  readonly prompt: string;
  readonly type: QuestionKind;
  readonly options: readonly QuestionOption[];
  readonly stimulus?: QuestionStimulus;
  readonly explanation?: string;
  readonly points?: number;
}

export const QUESTION_ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

export const QUESTION_STIMULUS_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['code', 'terminal', 'prose'] },
    text: { type: 'string', minLength: 1, maxLength: 20000 },
    language: {
      type: 'string',
      pattern: QUESTION_ID_PATTERN,
      maxLength: 32,
    },
  },
  required: ['kind', 'text'],
  additionalProperties: false,
};

export const QUESTION_OPTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      pattern: QUESTION_ID_PATTERN,
      maxLength: 64,
    },
    label: { type: 'string', minLength: 1, maxLength: 500 },
    correct: { type: 'boolean' },
    feedback: { type: 'string', minLength: 1, maxLength: 2000 },
  },
  required: ['id', 'label'],
  additionalProperties: false,
};

export const QUESTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      pattern: QUESTION_ID_PATTERN,
      maxLength: 64,
    },
    prompt: { type: 'string', minLength: 1, maxLength: 2000 },
    type: { type: 'string', enum: ['single', 'multiple', 'true-false'] },
    options: {
      type: 'array',
      minItems: 2,
      maxItems: 8,
      items: QUESTION_OPTION_SCHEMA,
    },
    stimulus: QUESTION_STIMULUS_SCHEMA,
    explanation: { type: 'string', minLength: 1, maxLength: 4000 },
    points: { type: 'integer', minimum: 1, maximum: 100 },
  },
  required: ['id', 'prompt', 'type', 'options'],
  additionalProperties: false,
};

export const QUESTIONS_SCHEMA: SchemaObject = {
  type: 'array',
  minItems: 1,
  items: QUESTION_SCHEMA,
};

function correctCountOf(question: Question): number {
  return question.options.filter((option) => option.correct === true).length;
}

export function validateQuestionShapes(
  questions: readonly Question[],
  path: string,
): void {
  const questionIds = new Set<string>();
  for (const [questionIndex, question] of questions.entries()) {
    const questionPath = `${path}/${questionIndex}`;
    if (questionIds.has(question.id)) {
      throw new ArtifactError(
        `${questionPath}/id question id "${question.id}" is used more than once`,
      );
    }
    questionIds.add(question.id);
    const correct = correctCountOf(question);
    if (question.type === 'multiple') {
      if (correct < 1) {
        throw new ArtifactError(
          `${questionPath} type "multiple" requires at least one option with "correct": true`,
        );
      }
    } else if (correct !== 1) {
      throw new ArtifactError(
        `${questionPath} type "${question.type}" requires exactly one option with "correct": true`,
      );
    }
    const optionIds = new Set<string>();
    for (const [optionIndex, option] of question.options.entries()) {
      if (optionIds.has(option.id)) {
        throw new ArtifactError(
          `${questionPath}/options/${optionIndex}/id option id "${option.id}" is used more than once`,
        );
      }
      optionIds.add(option.id);
    }
  }
}

export function quizMaxPoints(questions: readonly Question[]): number {
  return questions.reduce(
    (total, question) => total + (question.points ?? 1),
    0,
  );
}
