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

export interface LessonAssessment {
  readonly masteryPercentage: number;
}

export interface LessonSection {
  readonly id: string;
  readonly heading: string;
  readonly blocks: readonly LessonBlock[];
}

export interface LessonPayload {
  readonly title: string;
  readonly summary?: string;
  readonly learningObjectives?: readonly string[];
  readonly sections: readonly LessonSection[];
  readonly assessment?: LessonAssessment;
}

const ASSESSMENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    masteryPercentage: { type: 'integer', minimum: 0, maximum: 100 },
  },
  required: ['masteryPercentage'],
  additionalProperties: false,
};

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

export const LESSON_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 500 },
    learningObjectives: {
      type: 'array',
      maxItems: 10,
      items: { type: 'string', minLength: 1, maxLength: 200 },
    },
    sections: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: SECTION_SCHEMA,
    },
    assessment: ASSESSMENT_SCHEMA,
  },
  required: ['title', 'sections'],
  additionalProperties: false,
};

const validateLessonPayload = ajv.compile<LessonPayload>(LESSON_PAYLOAD_SCHEMA);

function validateSections(sections: readonly LessonSection[]): void {
  const sectionIds = new Set<string>();
  const blockIds = new Set<string>();
  for (const [index, section] of sections.entries()) {
    if (sectionIds.has(section.id)) {
      throw new ArtifactError(
        `sections/${index}/id section id "${section.id}" is used more than once`,
      );
    }
    sectionIds.add(section.id);
    parseLessonBlocks(section.blocks, `sections/${index}/blocks`);
    for (const [blockIndex, block] of section.blocks.entries()) {
      const blockId = interactiveBlockId(block);
      if (blockId === undefined) {
        continue;
      }
      if (blockIds.has(blockId)) {
        throw new ArtifactError(
          `sections/${index}/blocks/${blockIndex}/id interactive block id "${blockId}" is used more than once in this lesson`,
        );
      }
      blockIds.add(blockId);
    }
  }
}

export function parseLessonPayload(value: unknown): LessonPayload {
  if (!validateLessonPayload(value)) {
    throw new ArtifactError(
      `lesson payload does not match its schema: ${formatAjvErrors(validateLessonPayload.errors)}`,
    );
  }
  validateSections(value.sections);
  return value;
}

export const lessonArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'lesson',
  payloadSchema: LESSON_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  fixtures: [
    {
      title: 'Reading the artifact publication path',
      summary:
        'A guided lesson through the atomic output and sidecar pair with a knowledge check.',
      learningObjectives: [
        'Explain why the sidecar rename follows the output rename.',
        'Locate the canonical CSP in a rendered artifact.',
      ],
      sections: [
        {
          id: 'why-order-matters',
          heading: 'Why the publication order matters',
          blocks: [
            {
              kind: 'prose',
              text: 'A build publishes two files: the output and its `sidecar`. Writing the **sidecar last** keeps an interrupted build from pairing fresh bytes with stale metadata.',
            },
            {
              kind: 'callout',
              variant: 'tip',
              title: 'Read the rename order',
              text: 'The output rename lands first; the sidecar rename closes the pair. A crash between them leaves a missing sidecar, never a mismatched one.',
            },
            {
              kind: 'quiz',
              id: 'publication-check',
              questions: [
                {
                  id: 'sidecar-last',
                  prompt:
                    'What does a build leave behind when it is interrupted between the two renames?',
                  type: 'single',
                  options: [
                    {
                      id: 'missing-sidecar',
                      label: 'A fresh output with a missing sidecar.',
                      correct: true,
                      feedback:
                        'Correct: the output rename lands first, so the pair is incomplete, not mismatched.',
                    },
                    {
                      id: 'stale-pair',
                      label: 'A fresh output paired with stale metadata.',
                      feedback:
                        'The sidecar is never written under a new name before the output, so stale metadata cannot pair with fresh bytes.',
                    },
                  ],
                  explanation:
                    'Output first, sidecar second: interruption degrades to a missing sidecar that the validator reports.',
                },
                {
                  id: 'sidecar-carries',
                  prompt: 'The sidecar records the hash of the output bytes.',
                  type: 'true-false',
                  options: [
                    { id: 'true', label: 'True.', correct: true },
                    { id: 'false', label: 'False.' },
                  ],
                  explanation:
                    'The sidecar carries output_sha256 so a rebuilt pair can be verified.',
                },
              ],
              masteryPercentage: 80,
            },
          ],
        },
        {
          id: 'walk-the-path',
          heading: 'Walk the code path',
          blocks: [
            {
              kind: 'walkthrough',
              id: 'renames',
              language: 'ts',
              code: [
                'renameSync(outputTemp, outputPath);',
                'outputPublished = true;',
                'renameSync(sidecarTemp, sidecarPath);',
              ].join('\n'),
              steps: [
                {
                  id: 'publish-output',
                  title: 'Publish the output',
                  lineStart: 1,
                  lineEnd: 2,
                  text: 'The output wins the name first and the flag records it.',
                },
                {
                  id: 'publish-sidecar',
                  title: 'Close the pair',
                  lineStart: 3,
                  lineEnd: 3,
                  text: 'Only now may the sidecar take its final name.',
                },
              ],
            },
            {
              kind: 'terminal',
              id: 'verify-pair',
              title: 'Verify the pair',
              steps: [
                {
                  command: 'visual-artifacts validate map.html',
                  output:
                    'map.html: no findings; the output and sidecar pair is valid.',
                  note: 'No findings means the embedded metadata, CSP and sidecar hash agree.',
                },
              ],
            },
            {
              kind: 'reveal',
              id: 'csp',
              summary: 'Where does the canonical CSP live in the document?',
              label: 'Reveal the answer',
              detail:
                'A meta element with http-equiv="Content-Security-Policy" inside head carries the canonical policy.',
            },
          ],
        },
      ],
      assessment: { masteryPercentage: 80 },
    },
  ],
});
