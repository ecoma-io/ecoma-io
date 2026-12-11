import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { ajv, formatAjvErrors } from '../schemas';

export type DiagramEdgeVariant = 'emphasis' | 'async' | 'control' | 'implicit';

export interface DiagramNode {
  readonly id: string;
  readonly label: string;
  readonly kind?: string;
  readonly description?: string;
  readonly sublabel?: string;
}

export interface DiagramEdge {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly variant?: DiagramEdgeVariant;
}

export interface DiagramBoundary {
  readonly id: string;
  readonly label: string;
  readonly contains: readonly string[];
}

export interface DiagramPayload {
  readonly title: string;
  readonly nodes: readonly DiagramNode[];
  readonly edges: readonly DiagramEdge[];
  readonly boundaries?: readonly DiagramBoundary[];
}

export const DIAGRAM_ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const DIAGRAM_NODE_MAX = 120;
const DIAGRAM_EDGE_MAX = 300;
const DIAGRAM_BOUNDARY_MAX = 30;

const DIAGRAM_NODE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: DIAGRAM_ID_PATTERN, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    kind: { type: 'string', pattern: DIAGRAM_ID_PATTERN, maxLength: 40 },
    description: { type: 'string', minLength: 1, maxLength: 500 },
    sublabel: { type: 'string', minLength: 1, maxLength: 120 },
  },
  required: ['id', 'label'],
  additionalProperties: false,
};

const DIAGRAM_EDGE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: DIAGRAM_ID_PATTERN, maxLength: 64 },
    to: { type: 'string', pattern: DIAGRAM_ID_PATTERN, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 80 },
    variant: {
      type: 'string',
      enum: ['emphasis', 'async', 'control', 'implicit'],
    },
  },
  required: ['from', 'to'],
  additionalProperties: false,
};

const DIAGRAM_BOUNDARY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: DIAGRAM_ID_PATTERN, maxLength: 64 },
    label: { type: 'string', minLength: 1, maxLength: 120 },
    contains: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: DIAGRAM_ID_PATTERN, maxLength: 64 },
    },
  },
  required: ['id', 'label', 'contains'],
  additionalProperties: false,
};

export const DIAGRAM_PAYLOAD_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    nodes: {
      type: 'array',
      minItems: 1,
      maxItems: DIAGRAM_NODE_MAX,
      items: DIAGRAM_NODE_SCHEMA,
    },
    edges: {
      type: 'array',
      maxItems: DIAGRAM_EDGE_MAX,
      items: DIAGRAM_EDGE_SCHEMA,
    },
    boundaries: {
      type: 'array',
      maxItems: DIAGRAM_BOUNDARY_MAX,
      items: DIAGRAM_BOUNDARY_SCHEMA,
    },
  },
  required: ['title', 'nodes', 'edges'],
  additionalProperties: false,
};

const validateShape = ajv.compile<DiagramPayload>(DIAGRAM_PAYLOAD_SCHEMA);

function validateReferences(payload: DiagramPayload): void {
  const nodeIds = new Set<string>();
  for (const [index, node] of payload.nodes.entries()) {
    if (nodeIds.has(node.id)) {
      throw new ArtifactError(
        `nodes/${index}/id node id "${node.id}" is used more than once`,
      );
    }
    nodeIds.add(node.id);
  }
  for (const [index, edge] of payload.edges.entries()) {
    for (const endpoint of ['from', 'to'] as const) {
      if (!nodeIds.has(edge[endpoint])) {
        throw new ArtifactError(
          `edges/${index}/${endpoint} "${edge[endpoint]}" does not match any node id`,
        );
      }
    }
  }
  const boundaryIds = new Set<string>();
  const boundaryOfNode = new Map<string, string>();
  for (const [index, boundary] of (payload.boundaries ?? []).entries()) {
    const boundaryPath = `boundaries/${index}`;
    if (boundaryIds.has(boundary.id)) {
      throw new ArtifactError(
        `${boundaryPath}/id boundary id "${boundary.id}" is used more than once`,
      );
    }
    boundaryIds.add(boundary.id);
    for (const [memberIndex, memberId] of boundary.contains.entries()) {
      const memberPath = `${boundaryPath}/contains/${memberIndex}`;
      if (!nodeIds.has(memberId)) {
        throw new ArtifactError(
          `${memberPath} "${memberId}" does not match any node id`,
        );
      }
      const owner = boundaryOfNode.get(memberId);
      if (owner !== undefined) {
        throw new ArtifactError(
          `${memberPath} node "${memberId}" is already contained by boundary "${owner}"`,
        );
      }
      boundaryOfNode.set(memberId, boundary.id);
    }
  }
}

export function parseDiagramPayload(
  value: unknown,
  path: string,
): DiagramPayload {
  if (!validateShape(value)) {
    throw new ArtifactError(`${path} ${formatAjvErrors(validateShape.errors)}`);
  }
  const payload = value;
  validateReferences(payload);
  return payload;
}
