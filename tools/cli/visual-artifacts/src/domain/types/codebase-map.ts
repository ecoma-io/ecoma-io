import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type CodebaseMapNodeKind =
  'app' | 'lib' | 'tool' | 'infra' | 'e2e' | 'external';

export type CodebaseMapEdgeKind = 'static' | 'implicit';

export type CodebaseMapEdgeVariant = 'emphasis' | 'async' | 'control';

export interface CodebaseMapNode {
  readonly id: string;
  readonly label: string;
  readonly kind: CodebaseMapNodeKind;
  readonly group: string;
  readonly description?: string;
  readonly sublabel?: string;
  readonly tag?: string;
}

export interface CodebaseMapEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: CodebaseMapEdgeKind;
  readonly label?: string;
  readonly variant?: CodebaseMapEdgeVariant;
}

export interface CodebaseMapBoundary {
  readonly id: string;
  readonly label: string;
  readonly wraps: readonly string[];
}

export interface CodebaseMapLayout {
  readonly algorithm: string;
  readonly options: Record<string, string | number | boolean>;
}

export interface CodebaseMapPayload {
  readonly title: string;
  readonly nodes: CodebaseMapNode[];
  readonly edges: CodebaseMapEdge[];
  readonly boundaries?: CodebaseMapBoundary[];
  readonly layout: CodebaseMapLayout;
}

export const CODEBASE_MAP_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    nodes: {
      type: 'array',
      minItems: 0,
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1 },
          kind: {
            type: 'string',
            enum: ['app', 'lib', 'tool', 'infra', 'e2e', 'external'],
          },
          group: { type: 'string' },
          description: { type: 'string' },
          sublabel: { type: 'string', minLength: 1, maxLength: 48 },
          tag: { type: 'string', minLength: 1, maxLength: 48 },
        },
        required: ['id', 'label', 'kind', 'group'],
        additionalProperties: false,
      },
    },
    edges: {
      type: 'array',
      minItems: 0,
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', minLength: 1 },
          to: { type: 'string', minLength: 1 },
          kind: { type: 'string', enum: ['static', 'implicit'] },
          label: { type: 'string', minLength: 1, maxLength: 64 },
          variant: { type: 'string', enum: ['emphasis', 'async', 'control'] },
        },
        required: ['from', 'to', 'kind'],
        additionalProperties: false,
      },
    },
    boundaries: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' },
          label: { type: 'string', minLength: 1, maxLength: 64 },
          wraps: {
            type: 'array',
            items: { type: 'string', minLength: 1 },
            minItems: 2,
          },
        },
        required: ['id', 'label', 'wraps'],
        additionalProperties: false,
      },
    },
    layout: {
      type: 'object',
      properties: {
        algorithm: { type: 'string', enum: ['elk-layered'] },
        options: { type: 'object', additionalProperties: true, required: [] },
      },
      required: ['algorithm', 'options'],
      additionalProperties: false,
    },
  },
  required: ['title', 'nodes', 'edges', 'layout'],
  additionalProperties: false,
};

const validateCodebaseMapPayload = ajv.compile<CodebaseMapPayload>(
  CODEBASE_MAP_PAYLOAD_SCHEMA,
);

function validateBoundaryReferences(payload: CodebaseMapPayload): void {
  if (payload.boundaries === undefined) {
    return;
  }
  const nodeIds = new Set(payload.nodes.map((node) => node.id));
  const boundaryIds = new Set<string>();
  const boundaryByNodeId = new Map<string, string>();
  for (const [index, boundary] of payload.boundaries.entries()) {
    if (boundaryIds.has(boundary.id)) {
      throw new ArtifactError(
        `boundaries/${index}/id boundary id "${boundary.id}" is used by more than one boundary`,
      );
    }
    if (nodeIds.has(boundary.id)) {
      throw new ArtifactError(
        `boundaries/${index}/id boundary id "${boundary.id}" collides with a node id`,
      );
    }
    boundaryIds.add(boundary.id);
    for (const [wrapIndex, nodeId] of boundary.wraps.entries()) {
      if (!nodeIds.has(nodeId)) {
        throw new ArtifactError(
          `boundaries/${index}/wraps/${wrapIndex} wraps unknown node "${nodeId}"`,
        );
      }
      const owningBoundary = boundaryByNodeId.get(nodeId);
      if (owningBoundary !== undefined) {
        throw new ArtifactError(
          `boundaries/${index}/wraps/${wrapIndex} node "${nodeId}" is already wrapped by boundary "${owningBoundary}"`,
        );
      }
      boundaryByNodeId.set(nodeId, boundary.id);
    }
  }
}

export function parseCodebaseMapPayload(value: unknown): CodebaseMapPayload {
  if (!validateCodebaseMapPayload(value)) {
    throw new ArtifactError(
      `codebase-map payload does not match its schema: ${formatAjvErrors(validateCodebaseMapPayload.errors)}`,
    );
  }
  validateBoundaryReferences(value);
  return value;
}

export const CODEBASE_MAP_AUTHORING_REF =
  'tools/cli/visual-artifacts/docs/design/contracts.md#codebase-map-payload-schema-v2';

export const codebaseMapArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'codebase-map',
  payloadSchema: CODEBASE_MAP_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 2,
  fixtures: [
    {
      title: 'Ecoma Workspace Project Graph',
      nodes: [
        {
          id: 'ui-badge',
          label: 'ui-badge',
          kind: 'lib',
          group: 'libs/ui/primitives',
          description:
            'Non-interactive status badge rendered as a styled span.',
        },
      ],
      edges: [{ from: 'ui-badge', to: 'ui-foundation', kind: 'static' }],
      layout: {
        algorithm: 'elk-layered',
        options: { 'elk.direction': 'RIGHT' },
      },
    },
  ],
  authoringRef: CODEBASE_MAP_AUTHORING_REF,
});
