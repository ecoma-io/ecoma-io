import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { DIAGRAM_PAYLOAD_SCHEMA, parseDiagramPayload } from './diagram';
import {
  QUESTION_ID_PATTERN,
  QUESTIONS_SCHEMA,
  type Question,
  validateQuestionShapes,
} from './questions';
import { SEQUENCE_PAYLOAD_SCHEMA, parseSequencePayload } from './sequence';

export type LessonBlockKind =
  | 'prose'
  | 'callout'
  | 'code'
  | 'walkthrough'
  | 'terminal'
  | 'reveal'
  | 'quiz'
  | 'diagram'
  | 'sequence';

export type CalloutVariant = 'note' | 'tip' | 'warning';

export interface ProseBlock {
  readonly kind: 'prose';
  readonly text: string;
}

export interface CalloutBlock {
  readonly kind: 'callout';
  readonly variant: CalloutVariant;
  readonly title?: string;
  readonly text: string;
}

export interface CodeBlock {
  readonly kind: 'code';
  readonly language: string;
  readonly code: string;
  readonly caption?: string;
}

export interface WalkthroughStep {
  readonly id: string;
  readonly title: string;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly text: string;
}

export interface WalkthroughBlock {
  readonly kind: 'walkthrough';
  readonly id: string;
  readonly language: string;
  readonly code: string;
  readonly steps: readonly WalkthroughStep[];
}

export interface TerminalStep {
  readonly command: string;
  readonly output: string;
  readonly note?: string;
}

export interface TerminalBlock {
  readonly kind: 'terminal';
  readonly id: string;
  readonly title: string;
  readonly steps: readonly TerminalStep[];
}

export interface RevealBlock {
  readonly kind: 'reveal';
  readonly id: string;
  readonly summary: string;
  readonly detail: string;
  readonly label?: string;
}

export interface QuizBlock {
  readonly kind: 'quiz';
  readonly id: string;
  readonly questions: readonly Question[];
  readonly masteryPercentage?: number;
}

export interface DiagramBlock {
  readonly kind: 'diagram';
  readonly diagram: Record<string, unknown>;
  readonly caption?: string;
}

export interface SequenceBlock {
  readonly kind: 'sequence';
  readonly sequence: Record<string, unknown>;
  readonly caption?: string;
}

export type LessonBlock =
  | ProseBlock
  | CalloutBlock
  | CodeBlock
  | WalkthroughBlock
  | TerminalBlock
  | RevealBlock
  | QuizBlock
  | DiagramBlock
  | SequenceBlock;

export const LEARNING_ID_PATTERN = QUESTION_ID_PATTERN;

const WALKTHROUGH_STEPS_MAX = 40;
const TERMINAL_STEPS_MAX = 30;
const QUIZ_QUESTIONS_MAX = 30;

export const LESSON_BLOCK_KINDS: readonly LessonBlockKind[] = [
  'prose',
  'callout',
  'code',
  'walkthrough',
  'terminal',
  'reveal',
  'quiz',
  'diagram',
  'sequence',
];

export const LESSON_BLOCK_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: [...LESSON_BLOCK_KINDS] },
    id: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    text: { type: 'string', minLength: 1, maxLength: 20000 },
    variant: { type: 'string', enum: ['note', 'tip', 'warning'] },
    title: { type: 'string', minLength: 1, maxLength: 120 },
    language: {
      type: 'string',
      pattern: LEARNING_ID_PATTERN,
      maxLength: 32,
    },
    code: { type: 'string', minLength: 1, maxLength: 50000 },
    caption: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 500 },
    detail: { type: 'string', minLength: 1, maxLength: 20000 },
    label: { type: 'string', minLength: 1, maxLength: 40 },
    command: { type: 'string', minLength: 1, maxLength: 2000 },
    output: { type: 'string', minLength: 1, maxLength: 20000 },
    note: { type: 'string', minLength: 1, maxLength: 2000 },
    lineStart: { type: 'integer', minimum: 1 },
    lineEnd: { type: 'integer', minimum: 1 },
    diagram: DIAGRAM_PAYLOAD_SCHEMA,
    sequence: SEQUENCE_PAYLOAD_SCHEMA,
    questions: QUESTIONS_SCHEMA,
    masteryPercentage: { type: 'integer', minimum: 0, maximum: 100 },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            pattern: LEARNING_ID_PATTERN,
            maxLength: 64,
          },
          title: { type: 'string', minLength: 1, maxLength: 200 },
          lineStart: { type: 'integer', minimum: 1 },
          lineEnd: { type: 'integer', minimum: 1 },
          text: { type: 'string', minLength: 1, maxLength: 2000 },
          command: { type: 'string', minLength: 1, maxLength: 2000 },
          output: { type: 'string', minLength: 1, maxLength: 20000 },
          note: { type: 'string', minLength: 1, maxLength: 2000 },
        },
        required: [],
        additionalProperties: false,
      },
    },
  },
  required: ['kind'],
  additionalProperties: false,
};

export function codeLineCount(code: string): number {
  return code.split('\n').length;
}

export function interactiveBlockId(block: LessonBlock): string | undefined {
  switch (block.kind) {
    case 'prose':
    case 'callout':
    case 'code':
    case 'diagram':
    case 'sequence':
      return undefined;
    case 'walkthrough':
    case 'terminal':
    case 'reveal':
    case 'quiz':
      return block.id;
  }
}

function requireFields(
  block: Record<string, unknown>,
  fields: readonly string[],
  path: string,
): void {
  for (const field of fields) {
    if (block[field] === undefined) {
      throw new ArtifactError(
        `${path} kind "${block.kind as string}" requires a "${field}" field`,
      );
    }
  }
}

function validateWalkthrough(block: WalkthroughBlock, path: string): void {
  if (block.steps.length < 1 || block.steps.length > WALKTHROUGH_STEPS_MAX) {
    throw new ArtifactError(
      `${path}/steps a walkthrough carries 1 to ${WALKTHROUGH_STEPS_MAX} steps, got ${block.steps.length}`,
    );
  }
  const lines = codeLineCount(block.code);
  const stepIds = new Set<string>();
  for (const [stepIndex, step] of block.steps.entries()) {
    const stepPath = `${path}/steps/${stepIndex}`;
    if (stepIds.has(step.id)) {
      throw new ArtifactError(
        `${stepPath}/id step id "${step.id}" is used more than once`,
      );
    }
    stepIds.add(step.id);
    if (step.lineEnd < step.lineStart) {
      throw new ArtifactError(
        `${stepPath}/lineEnd ${step.lineEnd} is below lineStart ${step.lineStart}`,
      );
    }
    if (step.lineEnd > lines) {
      throw new ArtifactError(
        `${stepPath}/lineEnd ${step.lineEnd} is beyond the ${lines} lines of the walkthrough code`,
      );
    }
  }
}

function validateTerminal(block: TerminalBlock, path: string): void {
  if (block.steps.length < 1 || block.steps.length > TERMINAL_STEPS_MAX) {
    throw new ArtifactError(
      `${path}/steps a simulated terminal carries 1 to ${TERMINAL_STEPS_MAX} steps, got ${block.steps.length}`,
    );
  }
}

function validateQuizBlock(block: QuizBlock, path: string): void {
  if (
    block.questions.length < 1 ||
    block.questions.length > QUIZ_QUESTIONS_MAX
  ) {
    throw new ArtifactError(
      `${path}/questions an inline knowledge check carries 1 to ${QUIZ_QUESTIONS_MAX} questions, got ${block.questions.length}`,
    );
  }
  validateQuestionShapes(block.questions, `${path}/questions`);
}

function validateBlock(block: LessonBlock, path: string): void {
  const record = block as unknown as Record<string, unknown>;
  switch (block.kind) {
    case 'prose':
      requireFields(record, ['text'], path);
      return;
    case 'callout':
      requireFields(record, ['variant', 'text'], path);
      return;
    case 'code':
      requireFields(record, ['language', 'code'], path);
      return;
    case 'walkthrough':
      requireFields(record, ['id', 'language', 'code', 'steps'], path);
      validateWalkthrough(block, path);
      return;
    case 'terminal':
      requireFields(record, ['id', 'title', 'steps'], path);
      validateTerminal(block, path);
      return;
    case 'reveal':
      requireFields(record, ['id', 'summary', 'detail'], path);
      return;
    case 'quiz':
      requireFields(record, ['id', 'questions'], path);
      validateQuizBlock(block, path);
      return;
    case 'diagram':
      requireFields(record, ['diagram'], path);
      parseDiagramPayload(block.diagram, `${path}/diagram`);
      return;
    case 'sequence':
      requireFields(record, ['sequence'], path);
      parseSequencePayload(block.sequence, `${path}/sequence`);
      return;
  }
}

export function validateBlocks(
  blocks: readonly LessonBlock[],
  path: string,
  allowedKinds?: readonly LessonBlockKind[],
): void {
  if (blocks.length < 1) {
    throw new ArtifactError(`${path} carries at least one block`);
  }
  for (const [index, block] of blocks.entries()) {
    const blockPath = `${path}/${index}`;
    if (allowedKinds !== undefined && !allowedKinds.includes(block.kind)) {
      throw new ArtifactError(
        `${blockPath} kind "${block.kind}" is not allowed here (allowed kinds: ${allowedKinds.join(', ')})`,
      );
    }
    validateBlock(block, blockPath);
  }
}

export function parseLessonBlocks(
  value: unknown,
  path: string,
  allowedKinds?: readonly LessonBlockKind[],
): LessonBlock[] {
  if (!Array.isArray(value)) {
    throw new ArtifactError(`${path} must be an array of blocks`);
  }
  validateBlocks(value as LessonBlock[], path, allowedKinds);
  return value as LessonBlock[];
}
