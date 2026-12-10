import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';
import {
  LEARNING_ID_PATTERN,
  LESSON_BLOCK_SCHEMA,
  parseLessonBlocks,
  type LessonBlock,
} from './lesson-blocks';

export type ScenarioNodeKind = 'decision' | 'end';

export interface ScenarioChoice {
  readonly id: string;
  readonly label: string;
  readonly feedback?: string;
  readonly next: string;
  readonly score?: number;
}

export interface ScenarioNode {
  readonly id: string;
  readonly kind: ScenarioNodeKind;
  readonly heading: string;
  readonly blocks?: readonly LessonBlock[];
  readonly choices?: readonly ScenarioChoice[];
  readonly score?: number;
}

export interface ScenarioAssessment {
  readonly masteryPercentage: number;
}

export interface BranchingScenarioPayload {
  readonly title: string;
  readonly brief?: string;
  readonly start: string;
  readonly nodes: readonly ScenarioNode[];
  readonly assessment?: ScenarioAssessment;
}

const DECISION_BLOCK_KINDS = ['prose', 'callout', 'code'] as const;

const CHOICE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    feedback: { type: 'string', minLength: 1, maxLength: 1000 },
    next: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    score: { type: 'integer' },
  },
  required: ['id', 'label', 'next'],
  additionalProperties: false,
};

const NODE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    kind: { type: 'string', enum: ['decision', 'end'] },
    heading: { type: 'string', minLength: 1, maxLength: 200 },
    blocks: {
      type: 'array',
      minItems: 0,
      maxItems: 20,
      items: LESSON_BLOCK_SCHEMA,
    },
    choices: {
      type: 'array',
      minItems: 2,
      maxItems: 8,
      items: CHOICE_SCHEMA,
    },
    score: { type: 'integer' },
  },
  required: ['id', 'kind', 'heading'],
  additionalProperties: false,
};

export const BRANCHING_SCENARIO_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    brief: { type: 'string', minLength: 1, maxLength: 1000 },
    start: { type: 'string', pattern: LEARNING_ID_PATTERN, maxLength: 64 },
    nodes: {
      type: 'array',
      minItems: 2,
      maxItems: 100,
      items: NODE_SCHEMA,
    },
    assessment: {
      type: 'object',
      properties: {
        masteryPercentage: { type: 'integer', minimum: 0, maximum: 100 },
      },
      required: ['masteryPercentage'],
      additionalProperties: false,
    },
  },
  required: ['title', 'start', 'nodes'],
  additionalProperties: false,
};

const validateScenarioPayload = ajv.compile<BranchingScenarioPayload>(
  BRANCHING_SCENARIO_PAYLOAD_SCHEMA,
);

function validateNodes(
  payload: BranchingScenarioPayload,
  nodesById: ReadonlyMap<string, ScenarioNode>,
): void {
  const nodeIds = new Set<string>();
  for (const [index, node] of payload.nodes.entries()) {
    const nodePath = `nodes/${index}`;
    if (nodeIds.has(node.id)) {
      throw new ArtifactError(
        `${nodePath}/id node id "${node.id}" is used more than once`,
      );
    }
    nodeIds.add(node.id);
    if (node.blocks !== undefined) {
      parseLessonBlocks(
        node.blocks,
        `${nodePath}/blocks`,
        DECISION_BLOCK_KINDS,
      );
    }
    if (node.kind === 'decision') {
      if (node.score !== undefined) {
        throw new ArtifactError(
          `${nodePath}/score decision nodes cannot carry a score; score the choices instead`,
        );
      }
      if (node.blocks === undefined) {
        throw new ArtifactError(
          `${nodePath} kind "decision" requires a "blocks" field with at least one block`,
        );
      }
      if (node.choices === undefined) {
        throw new ArtifactError(
          `${nodePath} kind "decision" requires a "choices" field`,
        );
      }
      const choiceIds = new Set<string>();
      for (const [choiceIndex, choice] of node.choices.entries()) {
        const choicePath = `${nodePath}/choices/${choiceIndex}`;
        if (choiceIds.has(choice.id)) {
          throw new ArtifactError(
            `${choicePath}/id choice id "${choice.id}" is used more than once within node "${node.id}"`,
          );
        }
        choiceIds.add(choice.id);
        if (!nodesById.has(choice.next)) {
          throw new ArtifactError(
            `${choicePath}/next references unknown node "${choice.next}"`,
          );
        }
      }
    } else {
      if (node.choices !== undefined) {
        throw new ArtifactError(
          `${nodePath}/choices end nodes cannot offer choices`,
        );
      }
    }
  }
}

function assertAcyclic(
  payload: BranchingScenarioPayload,
  nodesById: ReadonlyMap<string, ScenarioNode>,
): void {
  const visiting = new Set<string>();
  const done = new Set<string>();
  const walk = (nodeId: string, trail: readonly string[]): void => {
    if (done.has(nodeId)) {
      return;
    }
    if (visiting.has(nodeId)) {
      throw new ArtifactError(
        `start the branching scenario contains a cycle: ${[...trail, nodeId].join(' -> ')}`,
      );
    }
    visiting.add(nodeId);
    const node = nodesById.get(nodeId);
    for (const choice of node?.choices ?? []) {
      walk(choice.next, [...trail, nodeId]);
    }
    visiting.delete(nodeId);
    done.add(nodeId);
  };
  walk(payload.start, []);
}

function reachableFrom(
  start: string,
  nodesById: ReadonlyMap<string, ScenarioNode>,
): Set<string> {
  const reached = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    const nodeId = pending.pop();
    if (nodeId === undefined || reached.has(nodeId)) {
      continue;
    }
    reached.add(nodeId);
    const node = nodesById.get(nodeId);
    for (const choice of node?.choices ?? []) {
      pending.push(choice.next);
    }
  }
  return reached;
}

function validateGraph(payload: BranchingScenarioPayload): void {
  const nodesById = new Map<string, ScenarioNode>();
  for (const node of payload.nodes) {
    nodesById.set(node.id, node);
  }
  validateNodes(payload, nodesById);
  const startNode = nodesById.get(payload.start);
  if (startNode === undefined) {
    throw new ArtifactError(`start references unknown node "${payload.start}"`);
  }
  if (startNode.kind !== 'decision') {
    throw new ArtifactError(
      `start node "${payload.start}" must be a decision node, got "${startNode.kind}"`,
    );
  }
  assertAcyclic(payload, nodesById);
  const reached = reachableFrom(payload.start, nodesById);
  for (const [index, node] of payload.nodes.entries()) {
    if (!reached.has(node.id)) {
      throw new ArtifactError(
        `nodes/${index} node "${node.id}" is unreachable from start "${payload.start}"`,
      );
    }
  }
  const endCount = payload.nodes.filter((node) => node.kind === 'end').length;
  if (endCount === 0) {
    throw new ArtifactError(
      'nodes the branching scenario needs at least one end node',
    );
  }
}

export function parseBranchingScenarioPayload(
  value: unknown,
): BranchingScenarioPayload {
  if (!validateScenarioPayload(value)) {
    throw new ArtifactError(
      `branching-scenario payload does not match its schema: ${formatAjvErrors(validateScenarioPayload.errors)}`,
    );
  }
  validateGraph(value);
  return value;
}

export function scenarioMaxScore(payload: BranchingScenarioPayload): number {
  const nodesById = new Map<string, ScenarioNode>();
  for (const node of payload.nodes) {
    nodesById.set(node.id, node);
  }
  const memo = new Map<string, number>();
  const longest = (nodeId: string): number => {
    const cached = memo.get(nodeId);
    if (cached !== undefined) {
      return cached;
    }
    const node = nodesById.get(nodeId);
    if (node === undefined) {
      return 0;
    }
    let best = 0;
    if (node.kind === 'end') {
      best = node.score ?? 0;
    } else {
      for (const choice of node.choices ?? []) {
        best = Math.max(best, (choice.score ?? 0) + longest(choice.next));
      }
    }
    memo.set(nodeId, best);
    return best;
  };
  return longest(payload.start);
}

export const branchingScenarioArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'branching-scenario',
    payloadSchema: BRANCHING_SCENARIO_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [
      {
        title: 'A failing publication pipeline',
        brief:
          'A nightly build publishes an artifact but the sidecar hash no longer matches. Choose the checks that recover the pair.',
        start: 'triage',
        nodes: [
          {
            id: 'triage',
            kind: 'decision',
            heading: 'Triage the failure',
            blocks: [
              {
                kind: 'prose',
                text: 'The validator reports `VA-SIDECAR-HASH-MISMATCH`. The output bytes changed after the build wrote its sidecar.',
              },
            ],
            choices: [
              {
                id: 'rebuild',
                label: 'Rebuild the artifact and republish the pair.',
                feedback:
                  'A rebuild re-derives the hash from the bytes it writes, so the pair becomes consistent again.',
                next: 'rebuilt',
                score: 2,
              },
              {
                id: 'edit-sidecar',
                label: 'Edit the sidecar hash by hand.',
                feedback:
                  'The sidecar binds the bytes to a digest; rewriting the digest hides the tampering instead of fixing it.',
                next: 'hand-edited',
                score: 0,
              },
            ],
          },
          {
            id: 'rebuilt',
            kind: 'decision',
            heading: 'The pair is consistent again',
            blocks: [
              {
                kind: 'prose',
                text: 'A fresh pair validates. The build was green, so what keeps the next nightly honest?',
              },
            ],
            choices: [
              {
                id: 'validate-in-ci',
                label: 'Run validate in CI before publishing.',
                feedback:
                  'Validation rechecks the hash binding and the embedded metadata on every build.',
                next: 'recovered',
                score: 2,
              },
              {
                id: 'trust-timestamps',
                label: 'Trust the created_at timestamp.',
                feedback:
                  'A timestamp records when the sidecar was written; it cannot detect a changed output.',
                next: 'fragile',
                score: 0,
              },
            ],
          },
          {
            id: 'hand-edited',
            kind: 'end',
            heading: 'Tampering hides the symptom',
            blocks: [
              {
                kind: 'prose',
                text: 'The pair validates but the digest no longer describes the bytes that shipped. The next consumer inherits the mismatch.',
              },
            ],
            score: 0,
          },
          {
            id: 'recovered',
            kind: 'end',
            heading: 'The pair is guarded',
            blocks: [
              {
                kind: 'prose',
                text: 'Rebuild plus validation keeps the output and its sidecar bound to the same bytes.',
              },
            ],
            score: 3,
          },
          {
            id: 'fragile',
            kind: 'end',
            heading: 'Ordering habits remain',
            blocks: [
              {
                kind: 'prose',
                text: 'The pair happens to be consistent, but nothing checks it. A later release can drift unnoticed.',
              },
            ],
            score: 1,
          },
        ],
        assessment: { masteryPercentage: 100 },
      },
    ],
  });
