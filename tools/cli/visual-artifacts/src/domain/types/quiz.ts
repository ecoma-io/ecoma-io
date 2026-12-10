import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';
import {
  QUESTION_SCHEMA,
  type Question,
  validateQuestionShapes,
} from './questions';

export interface QuizAssessment {
  readonly masteryPercentage: number;
  readonly allowRetry: boolean;
}

export interface QuizPayload {
  readonly title: string;
  readonly summary?: string;
  readonly questions: readonly Question[];
  readonly assessment?: QuizAssessment;
}

const ASSESSMENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    masteryPercentage: { type: 'integer', minimum: 0, maximum: 100 },
    allowRetry: { type: 'boolean' },
  },
  required: ['masteryPercentage', 'allowRetry'],
  additionalProperties: false,
};

export const QUIZ_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 500 },
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: QUESTION_SCHEMA,
    },
    assessment: ASSESSMENT_SCHEMA,
  },
  required: ['title', 'questions'],
  additionalProperties: false,
};

const validateQuizPayload = ajv.compile<QuizPayload>(QUIZ_PAYLOAD_SCHEMA);

export function parseQuizPayload(value: unknown): QuizPayload {
  if (!validateQuizPayload(value)) {
    throw new ArtifactError(
      `quiz payload does not match its schema: ${formatAjvErrors(validateQuizPayload.errors)}`,
    );
  }
  validateQuestionShapes(value.questions, 'questions');
  return value;
}

export const quizArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'quiz',
  payloadSchema: QUIZ_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [
    {
      title: 'Artifact publication knowledge check',
      summary:
        'Three questions on the atomic publish and the standalone runtime contract.',
      questions: [
        {
          id: 'publish-order',
          prompt: 'Which order does the atomic publication use?',
          type: 'single',
          points: 2,
          options: [
            {
              id: 'output-first',
              label: 'Output rename first, sidecar rename second.',
              correct: true,
              feedback:
                'The pair degrades to a missing sidecar, which the validator reports.',
            },
            {
              id: 'sidecar-first',
              label: 'Sidecar rename first, output rename second.',
              feedback:
                'A crash then leaves stale metadata pointing at fresh bytes.',
            },
          ],
          explanation:
            'Output first keeps every interrupted state detectable by a missing sidecar.',
        },
        {
          id: 'runtime-contract',
          prompt:
            'Which guarantees does the canonical CSP give a standalone artifact?',
          type: 'multiple',
          points: 3,
          options: [
            {
              id: 'no-connect',
              label: 'The page cannot open network connections.',
              correct: true,
            },
            {
              id: 'no-remote-code',
              label: 'Scripts and styles must be inline.',
              correct: true,
              feedback:
                'script-src and style-src only allow inline code; nothing remote can load.',
            },
            {
              id: 'no-images',
              label: 'The page can never show images.',
            },
          ],
          explanation:
            'img-src data: still allows embedded images; network and remote code are the blocked paths.',
        },
        {
          id: 'drift-report',
          prompt: 'Rebuilding with an unchanged source reports source drift.',
          type: 'true-false',
          options: [
            { id: 'true', label: 'True.' },
            { id: 'false', label: 'False.', correct: true },
          ],
          explanation:
            'Drift is reported when a source fingerprint differs from the previous sidecar; an unchanged source never drifts.',
        },
      ],
      assessment: { masteryPercentage: 80, allowRetry: true },
    },
  ],
});
