import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';
import {
  LEARNING_ID_PATTERN,
  LESSON_BLOCK_SCHEMA,
  interactiveBlockId,
  parseLessonBlocks,
  type LessonBlock,
} from './lesson-blocks';

export interface BookSection {
  readonly id: string;
  readonly heading: string;
  readonly blocks: readonly LessonBlock[];
}

export interface BookChapter {
  readonly id: string;
  readonly heading: string;
  readonly summary?: string;
  readonly sections: readonly BookSection[];
}

export interface InteractiveBookPayload {
  readonly title: string;
  readonly summary?: string;
  readonly chapters: readonly BookChapter[];
}

const SECTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    heading: { type: 'string', minLength: 1, maxLength: 200 },
    blocks: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: LESSON_BLOCK_SCHEMA,
    },
  },
  required: ['id', 'heading', 'blocks'],
  additionalProperties: false,
};

const CHAPTER_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    heading: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 500 },
    sections: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: SECTION_SCHEMA,
    },
  },
  required: ['id', 'heading', 'sections'],
  additionalProperties: false,
};

export const INTERACTIVE_BOOK_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 500 },
    chapters: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: CHAPTER_SCHEMA,
    },
  },
  required: ['title', 'chapters'],
  additionalProperties: false,
};

const validateBookPayload = ajv.compile<InteractiveBookPayload>(
  INTERACTIVE_BOOK_PAYLOAD_SCHEMA,
);

function validateChapters(chapters: readonly BookChapter[]): void {
  const chapterIds = new Set<string>();
  const blockIds = new Set<string>();
  for (const [chapterIndex, chapter] of chapters.entries()) {
    if (chapterIds.has(chapter.id)) {
      throw new ArtifactError(
        `chapters/${chapterIndex}/id chapter id "${chapter.id}" is used more than once`,
      );
    }
    chapterIds.add(chapter.id);
    const sectionIds = new Set<string>();
    for (const [sectionIndex, section] of chapter.sections.entries()) {
      if (sectionIds.has(section.id)) {
        throw new ArtifactError(
          `chapters/${chapterIndex}/sections/${sectionIndex}/id section id "${section.id}" is used more than once within chapter "${chapter.id}"`,
        );
      }
      sectionIds.add(section.id);
      parseLessonBlocks(
        section.blocks,
        `chapters/${chapterIndex}/sections/${sectionIndex}/blocks`,
      );
      for (const [blockIndex, block] of section.blocks.entries()) {
        const blockId = interactiveBlockId(block);
        if (blockId === undefined) {
          continue;
        }
        if (blockIds.has(blockId)) {
          throw new ArtifactError(
            `chapters/${chapterIndex}/sections/${sectionIndex}/blocks/${blockIndex}/id interactive block id "${blockId}" is used more than once in this book`,
          );
        }
        blockIds.add(blockId);
      }
    }
  }
}

export function parseInteractiveBookPayload(
  value: unknown,
): InteractiveBookPayload {
  if (!validateBookPayload(value)) {
    throw new ArtifactError(
      `interactive-book payload does not match its schema: ${formatAjvErrors(validateBookPayload.errors)}`,
    );
  }
  validateChapters(value.chapters);
  return value;
}

export const interactiveBookArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'interactive-book',
    payloadSchema: INTERACTIVE_BOOK_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [
      {
        title: 'Standalone artifact reader',
        summary:
          'A two-chapter book about reading, verifying and sharing standalone visual artifacts.',
        chapters: [
          {
            id: 'reading',
            heading: 'Reading an artifact',
            summary: 'What the standalone file promises.',
            sections: [
              {
                id: 'one-file',
                heading: 'One file, no runtime',
                blocks: [
                  {
                    kind: 'prose',
                    text: 'A built artifact is a **single HTML file** whose scripts, styles and data are all inline; nothing is fetched at view time.',
                  },
                  {
                    kind: 'reveal',
                    id: 'why-csp',
                    summary: 'Why the file cannot phone home.',
                    detail:
                      'The embedded Content-Security-Policy declares `connect-src none`, so the page has no way to open a connection.',
                  },
                ],
              },
            ],
          },
          {
            id: 'verifying',
            heading: 'Verifying and sharing',
            sections: [
              {
                id: 'validate-first',
                heading: 'Validate before you trust',
                blocks: [
                  {
                    kind: 'prose',
                    text: 'The sidecar binds the file bytes to a sha256 digest; `visual-artifacts validate` rechecks the pair.',
                  },
                  {
                    kind: 'quiz',
                    id: 'sharing-check',
                    questions: [
                      {
                        id: 'sidecar-role',
                        prompt:
                          'What makes a rebuilt sidecar and output pair trustworthy?',
                        type: 'multiple',
                        options: [
                          {
                            id: 'hash-binding',
                            label: 'The sidecar records the output sha256.',
                            correct: true,
                          },
                          {
                            id: 'metadata-binding',
                            label:
                              'Static metadata matches the embedded metadata.',
                            correct: true,
                            feedback:
                              'Both the hash binding and the metadata equality are checked.',
                          },
                          {
                            id: 'timestamp',
                            label: 'The created_at timestamp is recent.',
                          },
                        ],
                        explanation:
                          'Trust comes from the hash binding plus metadata equality, never from a timestamp.',
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  });
