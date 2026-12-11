import type { SchemaObject } from 'ajv/dist/types';

import {
  artifactKinds,
  artifactStatuses,
  relationTypes,
  type ArtifactKind,
  type ArtifactStatus,
  type RelationType,
} from '@workspace/knowledge-model';

import { ArtifactError } from '../errors';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { checkEvidenceGroups } from '../evidence';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export interface KnowledgeMapSource {
  readonly path: string;
  readonly symbol: string;
  readonly role?: string;
}

export interface KnowledgeMapNode {
  readonly id: string;
  readonly label: string;
  readonly kind: ArtifactKind;
  readonly context: string;
  readonly status: ArtifactStatus;
  readonly summary?: string;
  readonly sources?: readonly KnowledgeMapSource[];
}

export interface KnowledgeMapEdge {
  readonly from: string;
  readonly to: string;
  readonly kind: RelationType;
}

export interface KnowledgeMapPayload {
  readonly title: string;
  readonly nodes: readonly KnowledgeMapNode[];
  readonly edges: readonly KnowledgeMapEdge[];
}

const SEMANTIC_ID_SEGMENT = '[a-z][a-z0-9]*(-[a-z0-9]+)*';
const SEMANTIC_ID_PATTERN = `^${SEMANTIC_ID_SEGMENT}:${SEMANTIC_ID_SEGMENT}:${SEMANTIC_ID_SEGMENT}$`;

const SOURCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    symbol: {
      type: 'string',
      pattern: '^[A-Za-z_][A-Za-z0-9_.]*$',
      maxLength: 200,
    },
    role: { type: 'string', minLength: 1, maxLength: 64 },
  },
  required: ['path', 'symbol'],
  additionalProperties: false,
};

const NODE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: SEMANTIC_ID_PATTERN, maxLength: 200 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    kind: { type: 'string', enum: [...artifactKinds] },
    context: {
      type: 'string',
      pattern: `^${SEMANTIC_ID_SEGMENT}$`,
      maxLength: 64,
    },
    status: { type: 'string', enum: [...artifactStatuses] },
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    sources: { type: 'array', items: SOURCE_SCHEMA },
  },
  required: ['id', 'label', 'kind', 'context', 'status'],
  additionalProperties: false,
};

const EDGE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: SEMANTIC_ID_PATTERN, maxLength: 200 },
    to: { type: 'string', pattern: SEMANTIC_ID_PATTERN, maxLength: 200 },
    kind: { type: 'string', enum: [...relationTypes] },
  },
  required: ['from', 'to', 'kind'],
  additionalProperties: false,
};

export const KNOWLEDGE_MAP_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    nodes: { type: 'array', minItems: 1, items: NODE_SCHEMA },
    edges: { type: 'array', items: EDGE_SCHEMA },
  },
  required: ['title', 'nodes', 'edges'],
  additionalProperties: false,
};

const validateKnowledgeMapPayload = ajv.compile<KnowledgeMapPayload>(
  KNOWLEDGE_MAP_PAYLOAD_SCHEMA,
);

function validateReferences(payload: KnowledgeMapPayload): void {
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
}

export function parseKnowledgeMapPayload(value: unknown): KnowledgeMapPayload {
  if (!validateKnowledgeMapPayload(value)) {
    throw new ArtifactError(
      `knowledge-map payload does not match its schema: ${formatAjvErrors(validateKnowledgeMapPayload.errors)}`,
    );
  }
  validateReferences(value);
  return value;
}

export const knowledgeMapArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'knowledge-map',
  payloadSchema: KNOWLEDGE_MAP_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  contentChecks: [
    {
      id: 'source-symbol-resolution',
      check: (payload, context) =>
        checkEvidenceGroups(
          parseKnowledgeMapPayload(payload).nodes.map((node) => ({
            containerLabel: 'nodes',
            entityId: node.id,
            evidence: (node.sources ?? []).map((source) => ({
              kind: 'file' as const,
              ref: source.path,
              path: source.path,
              symbol: source.symbol,
            })),
          })),
          createEvidenceProbe(context.workspaceRoot),
        ),
    },
  ],
  fixtures: [
    {
      title: 'Knowledge graph',
      nodes: [
        {
          id: 'visual-artifacts:aggregate:artifact-publication',
          label: 'Artifact publication',
          kind: 'aggregate',
          context: 'visual-artifacts',
          status: 'approved',
          summary:
            'Publishes an artifact and its sidecar as one consistent pair.',
          sources: [
            {
              path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
              symbol: 'buildSidecar',
              role: 'implementation',
            },
          ],
        },
        {
          id: 'visual-artifacts:entity:sidecar',
          label: 'Sidecar',
          kind: 'entity',
          context: 'visual-artifacts',
          status: 'approved',
          sources: [
            {
              path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
              symbol: 'buildSidecar',
              role: 'implementation',
            },
          ],
        },
      ],
      edges: [
        {
          from: 'visual-artifacts:aggregate:artifact-publication',
          to: 'visual-artifacts:entity:sidecar',
          kind: 'contains',
        },
      ],
    },
  ],
});
