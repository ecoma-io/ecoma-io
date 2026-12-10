import { isSemanticId, parseSemanticId } from '@workspace/domain-model';

export const artifactKinds = [
  'bounded-context',
  'subdomain',
  'module',
  'aggregate',
  'entity',
  'value-object',
  'invariant',
  'domain-event',
  'domain-service',
  'port',
  'use-case',
  'command',
  'query',
  'architecture-decision',
  'layer-contract',
  'verification',
] as const;

export type ArtifactKind = (typeof artifactKinds)[number];

export const artifactStatuses = [
  'draft',
  'proposed',
  'approved',
  'deprecated',
] as const;

export type ArtifactStatus = (typeof artifactStatuses)[number];

export const relationTypes = [
  'contains',
  'references',
  'implements',
  'depends-on',
  'documents',
  'verifies',
  'refines',
  'replaces',
] as const;

export type RelationType = (typeof relationTypes)[number];

export interface SourceMapping {
  readonly role: string;
  readonly path: string;
  readonly symbol: string;
}

export interface ArtifactRelation {
  readonly type: RelationType;
  readonly target: string;
}

export interface ArtifactApproval {
  readonly approvedBy: string;
  readonly approvedAt: string;
}

export interface ArtifactProvenance {
  readonly origin: 'authored' | 'generated';
  readonly author: string;
  readonly createdAt: string;
  readonly approval: ArtifactApproval | null;
}

export interface VerificationSpec {
  readonly project: string;
  readonly runner: 'vitest';
  readonly config: string;
  readonly testNames: readonly string[];
}

export interface KnowledgeArtifact {
  readonly id: string;
  readonly kind: ArtifactKind;
  readonly title: string;
  readonly context: string;
  readonly status: ArtifactStatus;
  readonly summary: string;
  readonly relations: readonly ArtifactRelation[];
  readonly sourceMappings: readonly SourceMapping[];
  readonly verification?: VerificationSpec;
  readonly provenance: ArtifactProvenance;
}

export interface ArtifactFinding {
  readonly path: string;
  readonly message: string;
}

export function validateArtifactSemantics(
  artifact: KnowledgeArtifact,
): readonly ArtifactFinding[] {
  const findings: ArtifactFinding[] = [];
  const parsed = parseSemanticId(artifact.id);
  if (parsed === undefined) {
    findings.push({
      path: 'id',
      message: `Artifact id "${artifact.id}" is not a semantic id.`,
    });
  } else {
    if (parsed.kind !== artifact.kind) {
      findings.push({
        path: 'kind',
        message: `Artifact kind "${artifact.kind}" does not match id kind "${parsed.kind}".`,
      });
    }
    if (parsed.context !== artifact.context) {
      findings.push({
        path: 'context',
        message: `Artifact context "${artifact.context}" does not match id context "${parsed.context}".`,
      });
    }
  }
  if (artifact.relations.some((relation) => !isSemanticId(relation.target))) {
    findings.push({
      path: 'relations',
      message: 'Every relation target must be a semantic id.',
    });
  }
  const mappingRoles = artifact.sourceMappings.map((mapping) => mapping.role);
  if (new Set(mappingRoles).size !== mappingRoles.length) {
    findings.push({
      path: 'sourceMappings',
      message: 'Source mapping roles must be unique inside one artifact.',
    });
  }
  if (artifact.kind === 'verification' && artifact.verification === undefined) {
    findings.push({
      path: 'verification',
      message: 'Verification artifacts must declare a verification spec.',
    });
  }
  if (artifact.kind !== 'verification' && artifact.verification !== undefined) {
    findings.push({
      path: 'verification',
      message: 'Only verification artifacts may declare a verification spec.',
    });
  }
  if (artifact.verification?.testNames.length === 0) {
    findings.push({
      path: 'verification.testNames',
      message: 'A verification spec must name at least one test.',
    });
  }
  if (artifact.status === 'approved' && artifact.provenance.approval === null) {
    findings.push({
      path: 'provenance.approval',
      message: 'Approved artifacts require an explicit approval record.',
    });
  }
  return findings;
}

export const knowledgeArtifactSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://ecoma.io/know/artifact.schema.json',
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'kind',
    'title',
    'context',
    'status',
    'summary',
    'relations',
    'sourceMappings',
    'provenance',
  ],
  properties: {
    id: { type: 'string', minLength: 1 },
    kind: { enum: [...artifactKinds] },
    title: { type: 'string', minLength: 1 },
    context: { type: 'string', minLength: 1 },
    status: { enum: [...artifactStatuses] },
    summary: { type: 'string', minLength: 1 },
    relations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'target'],
        properties: {
          type: { enum: [...relationTypes] },
          target: { type: 'string', minLength: 1 },
        },
      },
    },
    sourceMappings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['role', 'path', 'symbol'],
        properties: {
          role: { type: 'string', minLength: 1 },
          path: { type: 'string', minLength: 1 },
          symbol: { type: 'string', minLength: 1 },
        },
      },
    },
    verification: {
      type: 'object',
      additionalProperties: false,
      required: ['project', 'runner', 'config', 'testNames'],
      properties: {
        project: { type: 'string', minLength: 1 },
        runner: { const: 'vitest' },
        config: { type: 'string', minLength: 1 },
        testNames: {
          type: 'array',
          minItems: 1,
          items: { type: 'string', minLength: 1 },
        },
      },
    },
    provenance: {
      type: 'object',
      additionalProperties: false,
      required: ['origin', 'author', 'createdAt', 'approval'],
      properties: {
        origin: { enum: ['authored', 'generated'] },
        author: { type: 'string', minLength: 1 },
        createdAt: { type: 'string', minLength: 1 },
        approval: {
          anyOf: [
            { type: 'null' },
            {
              type: 'object',
              additionalProperties: false,
              required: ['approvedBy', 'approvedAt'],
              properties: {
                approvedBy: { type: 'string', minLength: 1 },
                approvedAt: { type: 'string', minLength: 1 },
              },
            },
          ],
        },
      },
    },
  },
} as const;
