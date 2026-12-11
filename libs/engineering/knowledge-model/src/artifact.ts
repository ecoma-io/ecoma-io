import {
  isSemanticId,
  parseSemanticId,
  semanticIdKinds,
  type SemanticIdKind,
} from '@workspace/business-primitives';

export const artifactKinds = semanticIdKinds;

export type ArtifactKind = SemanticIdKind;

export const artifactStatuses = [
  'draft',
  'proposed',
  'reviewed',
  'approved',
  'deprecated',
  'superseded',
  'rejected',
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
  'upstream-of',
  'enforces',
  'emits',
  'targets',
  'reacts-to',
  'issues',
  'violates',
  'exercises',
  'names',
  'handles',
  'aligns-with',
  'distinct-from',
  'reshapes',
  'composes',
  'reaches',
  'requires',
] as const;

export type RelationType = (typeof relationTypes)[number];

export const transportKinds = [
  'tcp',
  'http',
  'service-binding',
  'queue',
] as const;

export type TransportKind = (typeof transportKinds)[number];

export const deploymentRuntimes = ['workers', 'on-prem', 'any'] as const;

export type DeploymentRuntime = (typeof deploymentRuntimes)[number];

export interface SourceMapping {
  readonly role: string;
  readonly path: string;
  readonly symbol: string;
}

export interface RelationProvenance {
  readonly origin: 'authored' | 'generated' | 'derived';
  readonly author: string;
  readonly recordedAt: string;
}

export interface ArtifactRelation {
  readonly type: RelationType;
  readonly target: string;
  readonly via?: TransportKind;
  readonly provenance?: RelationProvenance;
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

export const invariantEnforcementRungs = [
  'boundary-change',
  'pre-commit-port-check',
  'database-constraint',
  'atomic-transfer',
  'eventual-detection',
] as const;

export type InvariantEnforcementRung =
  (typeof invariantEnforcementRungs)[number];

export interface InvariantSpec {
  readonly statement: string;
  readonly scope: string;
  readonly guarantee: 'transactional' | 'eventual';
  readonly enforcement?: InvariantEnforcementRung;
  readonly detection?: string;
}

export interface AssumptionSpec {
  readonly claim: string;
  readonly owner: string;
  readonly resolvingCheckpoint: string;
  readonly resolvedBy?: string;
  readonly resolvedAt?: string;
}

export interface HotSpotSpec {
  readonly question: string;
  readonly owner: string;
  readonly evidenceNeeded: string;
  readonly blocks?: string;
}

export interface PivotalEventSpec {
  readonly statement: string;
  readonly occurredAt: string;
  readonly instance: string;
  readonly significance: string;
}

export interface DecisionAlternative {
  readonly option: string;
  readonly whyNot: string;
}

export interface AcceptedRisk {
  readonly risk: string;
  readonly mitigation?: string;
}

export interface ArchitectureDecisionSpec {
  readonly decision: string;
  readonly decidedBy: string;
  readonly decidedAt: string;
  readonly alternatives: readonly DecisionAlternative[];
  readonly acceptedRisks?: readonly AcceptedRisk[];
}

export interface BoundedContextSpec {
  readonly ownership: string;
}

export interface ServiceSpec {
  readonly ownership: string;
  readonly runtime: DeploymentRuntime;
}

export interface InfrastructureSpec {
  readonly capability: string;
}

export interface SubdomainClassification {
  readonly tier: 'core' | 'supporting' | 'generic';
  readonly evidence: string;
  readonly classifiedAt: string;
}

export interface AggregateLifecycle {
  readonly states: readonly string[];
  readonly transitions?: readonly {
    readonly from: string;
    readonly to: string;
  }[];
}

export const contextPatterns = [
  'partnership',
  'shared-kernel',
  'customer-supplier',
  'conformist',
  'anticorruption-layer',
  'open-host-service',
  'published-language',
  'separate-ways',
  'big-ball-of-mud',
] as const;

export type ContextPattern = (typeof contextPatterns)[number];

export interface ContextRelationshipSpec {
  readonly pattern: ContextPattern;
  readonly contractOwner?: 'upstream' | 'downstream' | 'joint';
  readonly translation?: string;
  readonly coordination?: string;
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
  readonly invariant?: InvariantSpec;
  readonly classification?: SubdomainClassification;
  readonly lifecycle?: AggregateLifecycle;
  readonly relationship?: ContextRelationshipSpec;
  readonly boundedContext?: BoundedContextSpec;
  readonly service?: ServiceSpec;
  readonly infrastructure?: InfrastructureSpec;
  readonly decision?: ArchitectureDecisionSpec;
  readonly assumption?: AssumptionSpec;
  readonly hotSpot?: HotSpotSpec;
  readonly pivotalEvent?: PivotalEventSpec;
  readonly supersededBy?: string;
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
  if (artifact.kind === 'invariant' && artifact.invariant === undefined) {
    findings.push({
      path: 'invariant',
      message: 'Invariant artifacts must declare an invariant spec.',
    });
  }
  if (artifact.kind !== 'invariant' && artifact.invariant !== undefined) {
    findings.push({
      path: 'invariant',
      message: 'Only invariant artifacts may declare an invariant spec.',
    });
  }
  if (
    artifact.invariant?.guarantee === 'eventual' &&
    artifact.invariant.detection === undefined
  ) {
    findings.push({
      path: 'invariant.detection',
      message:
        'An eventually consistent invariant must declare how violations are detected.',
    });
  }
  if (
    artifact.invariant?.guarantee === 'transactional' &&
    artifact.invariant.detection !== undefined
  ) {
    findings.push({
      path: 'invariant.detection',
      message:
        'A transactionally enforced invariant must not declare violation detection.',
    });
  }
  if (
    artifact.invariant?.enforcement !== undefined &&
    artifact.invariant.guarantee === 'eventual' &&
    artifact.invariant.enforcement !== 'eventual-detection'
  ) {
    findings.push({
      path: 'invariant.enforcement',
      message:
        'An eventually consistent invariant must use the "eventual-detection" enforcement rung.',
    });
  }
  if (
    artifact.invariant?.enforcement !== undefined &&
    artifact.invariant.guarantee === 'transactional' &&
    artifact.invariant.enforcement === 'eventual-detection'
  ) {
    findings.push({
      path: 'invariant.enforcement',
      message:
        'A transactionally enforced invariant cannot use the "eventual-detection" enforcement rung.',
    });
  }
  if (artifact.kind === 'assumption' && artifact.assumption === undefined) {
    findings.push({
      path: 'assumption',
      message: 'Assumption artifacts must declare an assumption spec.',
    });
  }
  if (artifact.kind !== 'assumption' && artifact.assumption !== undefined) {
    findings.push({
      path: 'assumption',
      message: 'Only assumption artifacts may declare an assumption spec.',
    });
  }
  if (
    artifact.assumption?.resolvedAt !== undefined &&
    artifact.assumption.resolvedBy === undefined
  ) {
    findings.push({
      path: 'assumption.resolvedAt',
      message: 'An assumption resolution must name the resolving artifact.',
    });
  }
  if (
    artifact.assumption?.resolvedBy !== undefined &&
    (!isSemanticId(artifact.assumption.resolvedBy) ||
      artifact.assumption.resolvedBy === artifact.id)
  ) {
    findings.push({
      path: 'assumption.resolvedBy',
      message: 'resolvedBy must be the semantic id of a different artifact.',
    });
  }
  if (artifact.kind === 'hot-spot' && artifact.hotSpot === undefined) {
    findings.push({
      path: 'hotSpot',
      message: 'Hot spot artifacts must declare a hot spot spec.',
    });
  }
  if (artifact.kind !== 'hot-spot' && artifact.hotSpot !== undefined) {
    findings.push({
      path: 'hotSpot',
      message: 'Only hot spot artifacts may declare a hot spot spec.',
    });
  }
  if (
    artifact.kind === 'pivotal-event' &&
    artifact.pivotalEvent === undefined
  ) {
    findings.push({
      path: 'pivotalEvent',
      message: 'Pivotal event artifacts must declare a pivotal event spec.',
    });
  }
  if (
    artifact.kind !== 'pivotal-event' &&
    artifact.pivotalEvent !== undefined
  ) {
    findings.push({
      path: 'pivotalEvent',
      message: 'Only pivotal event artifacts may declare a pivotal event spec.',
    });
  }
  if (
    artifact.pivotalEvent !== undefined &&
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(artifact.pivotalEvent.occurredAt) ===
      false
  ) {
    findings.push({
      path: 'pivotalEvent.occurredAt',
      message: 'Occurred at must be an ISO date (YYYY-MM-DD).',
    });
  }
  if (
    artifact.kind === 'architecture-decision' &&
    artifact.decision === undefined
  ) {
    findings.push({
      path: 'decision',
      message: 'Architecture decision artifacts must declare a decision spec.',
    });
  }
  if (
    artifact.kind !== 'architecture-decision' &&
    artifact.decision !== undefined
  ) {
    findings.push({
      path: 'decision',
      message:
        'Only architecture decision artifacts may declare a decision spec.',
    });
  }
  if (
    artifact.kind === 'bounded-context' &&
    artifact.boundedContext === undefined
  ) {
    findings.push({
      path: 'boundedContext',
      message: 'Bounded context artifacts must declare a bounded context spec.',
    });
  }
  if (
    artifact.kind !== 'bounded-context' &&
    artifact.boundedContext !== undefined
  ) {
    findings.push({
      path: 'boundedContext',
      message:
        'Only bounded context artifacts may declare a bounded context spec.',
    });
  }
  if (artifact.kind === 'service' && artifact.service === undefined) {
    findings.push({
      path: 'service',
      message: 'Service artifacts must declare a service spec.',
    });
  }
  if (artifact.kind !== 'service' && artifact.service !== undefined) {
    findings.push({
      path: 'service',
      message: 'Only service artifacts may declare a service spec.',
    });
  }
  if (
    artifact.kind === 'infrastructure' &&
    artifact.infrastructure === undefined
  ) {
    findings.push({
      path: 'infrastructure',
      message: 'Infrastructure artifacts must declare an infrastructure spec.',
    });
  }
  if (
    artifact.kind !== 'infrastructure' &&
    artifact.infrastructure !== undefined
  ) {
    findings.push({
      path: 'infrastructure',
      message:
        'Only infrastructure artifacts may declare an infrastructure spec.',
    });
  }
  if (artifact.kind === 'subdomain' && artifact.classification === undefined) {
    findings.push({
      path: 'classification',
      message: 'Subdomain artifacts must declare a classification.',
    });
  }
  if (artifact.kind !== 'subdomain' && artifact.classification !== undefined) {
    findings.push({
      path: 'classification',
      message: 'Only subdomain artifacts may declare a classification.',
    });
  }
  if (artifact.kind === 'aggregate' && artifact.lifecycle !== undefined) {
    const declared = new Set(artifact.lifecycle.states);
    for (const transition of artifact.lifecycle.transitions ?? []) {
      if (!declared.has(transition.from) || !declared.has(transition.to)) {
        findings.push({
          path: 'lifecycle.transitions',
          message: `Lifecycle transition "${transition.from}" -> "${transition.to}" uses an undeclared state.`,
        });
        break;
      }
    }
  }
  if (artifact.kind !== 'aggregate' && artifact.lifecycle !== undefined) {
    findings.push({
      path: 'lifecycle',
      message: 'Only aggregate artifacts may declare a lifecycle.',
    });
  }
  if (
    artifact.kind === 'context-relationship' &&
    artifact.relationship === undefined
  ) {
    findings.push({
      path: 'relationship',
      message:
        'Context relationship artifacts must declare a relationship spec.',
    });
  }
  if (
    artifact.kind !== 'context-relationship' &&
    artifact.relationship !== undefined
  ) {
    findings.push({
      path: 'relationship',
      message:
        'Only context relationship artifacts may declare a relationship spec.',
    });
  }
  if (artifact.status === 'superseded' && artifact.supersededBy === undefined) {
    findings.push({
      path: 'supersededBy',
      message: 'Superseded artifacts must name their replacing artifact.',
    });
  }
  if (artifact.status !== 'superseded' && artifact.supersededBy !== undefined) {
    findings.push({
      path: 'supersededBy',
      message: 'Only superseded artifacts may name a replacing artifact.',
    });
  }
  if (
    artifact.supersededBy !== undefined &&
    (artifact.supersededBy === artifact.id ||
      !isSemanticId(artifact.supersededBy))
  ) {
    findings.push({
      path: 'supersededBy',
      message: 'supersededBy must be the semantic id of a different artifact.',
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
          via: { enum: [...transportKinds] },
          provenance: {
            type: 'object',
            additionalProperties: false,
            required: ['origin', 'author', 'recordedAt'],
            properties: {
              origin: { enum: ['authored', 'generated', 'derived'] },
              author: { type: 'string', minLength: 1 },
              recordedAt: { type: 'string', minLength: 1 },
            },
          },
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
    invariant: {
      type: 'object',
      additionalProperties: false,
      required: ['statement', 'scope', 'guarantee'],
      properties: {
        statement: { type: 'string', minLength: 1 },
        scope: { type: 'string', minLength: 1 },
        guarantee: { enum: ['transactional', 'eventual'] },
        enforcement: { enum: [...invariantEnforcementRungs] },
        detection: { type: 'string', minLength: 1 },
      },
    },
    classification: {
      type: 'object',
      additionalProperties: false,
      required: ['tier', 'evidence', 'classifiedAt'],
      properties: {
        tier: { enum: ['core', 'supporting', 'generic'] },
        evidence: { type: 'string', minLength: 1 },
        classifiedAt: { type: 'string', minLength: 1 },
      },
    },
    lifecycle: {
      type: 'object',
      additionalProperties: false,
      required: ['states'],
      properties: {
        states: {
          type: 'array',
          minItems: 2,
          items: { type: 'string', minLength: 1 },
        },
        transitions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['from', 'to'],
            properties: {
              from: { type: 'string', minLength: 1 },
              to: { type: 'string', minLength: 1 },
            },
          },
        },
      },
    },
    relationship: {
      type: 'object',
      additionalProperties: false,
      required: ['pattern'],
      properties: {
        pattern: { enum: [...contextPatterns] },
        contractOwner: { enum: ['upstream', 'downstream', 'joint'] },
        translation: { type: 'string', minLength: 1 },
        coordination: { type: 'string', minLength: 1 },
      },
    },
    boundedContext: {
      type: 'object',
      additionalProperties: false,
      required: ['ownership'],
      properties: {
        ownership: { type: 'string', minLength: 1 },
      },
    },
    service: {
      type: 'object',
      additionalProperties: false,
      required: ['ownership', 'runtime'],
      properties: {
        ownership: { type: 'string', minLength: 1 },
        runtime: { enum: [...deploymentRuntimes] },
      },
    },
    infrastructure: {
      type: 'object',
      additionalProperties: false,
      required: ['capability'],
      properties: {
        capability: { type: 'string', minLength: 1 },
      },
    },
    decision: {
      type: 'object',
      additionalProperties: false,
      required: ['decision', 'decidedBy', 'decidedAt', 'alternatives'],
      properties: {
        decision: { type: 'string', minLength: 1 },
        decidedBy: { type: 'string', minLength: 1 },
        decidedAt: { type: 'string', minLength: 1 },
        alternatives: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['option', 'whyNot'],
            properties: {
              option: { type: 'string', minLength: 1 },
              whyNot: { type: 'string', minLength: 1 },
            },
          },
        },
        acceptedRisks: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['risk'],
            properties: {
              risk: { type: 'string', minLength: 1 },
              mitigation: { type: 'string', minLength: 1 },
            },
          },
        },
      },
    },
    assumption: {
      type: 'object',
      additionalProperties: false,
      required: ['claim', 'owner', 'resolvingCheckpoint'],
      properties: {
        claim: { type: 'string', minLength: 1 },
        owner: { type: 'string', minLength: 1 },
        resolvingCheckpoint: { type: 'string', minLength: 1 },
        resolvedBy: { type: 'string', minLength: 1 },
        resolvedAt: { type: 'string', minLength: 1 },
      },
    },
    hotSpot: {
      type: 'object',
      additionalProperties: false,
      required: ['question', 'owner', 'evidenceNeeded'],
      properties: {
        question: { type: 'string', minLength: 1 },
        owner: { type: 'string', minLength: 1 },
        evidenceNeeded: { type: 'string', minLength: 1 },
        blocks: { type: 'string', minLength: 1 },
      },
    },
    pivotalEvent: {
      type: 'object',
      additionalProperties: false,
      required: ['statement', 'occurredAt', 'instance', 'significance'],
      properties: {
        statement: { type: 'string', minLength: 1 },
        occurredAt: { type: 'string', pattern: '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' },
        instance: { type: 'string', minLength: 1 },
        significance: { type: 'string', minLength: 1 },
      },
    },
    supersededBy: { type: 'string', minLength: 1 },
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
