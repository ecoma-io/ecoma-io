import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { SchemaObject } from 'ajv/dist/types';

import {
  engFindingEvidenceCheck,
  engFindingGateCheck,
  engFindingSchema,
  engPayloadSchema,
  engRecordsCheck,
  engSubjectCheck,
  ENG_EVIDENCE_SCHEMA,
  ENG_SOURCE_SCHEMA,
  ENG_SEVERITIES,
  type EngEnvelope,
  type EngFinding,
  type EngSeverity,
  type EngSource,
} from '../engineering-report';
import { ArtifactError } from '../errors';
import type { EvidenceRef } from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, Finding } from '../types';

export type ArchitectureFindingCategory =
  | 'conformance'
  | 'boundary-violation'
  | 'coupling'
  | 'cohesion'
  | 'tech-debt'
  | 'risk';

export const ARCHITECTURE_FINDING_CATEGORIES: readonly ArchitectureFindingCategory[] =
  [
    'conformance',
    'boundary-violation',
    'coupling',
    'cohesion',
    'tech-debt',
    'risk',
  ];

export interface ArchitectureRule {
  readonly id: string;
  readonly statement: string;
  readonly severity_if_violated: EngSeverity;
}

export interface ArchitectureTargetModel {
  readonly layers: readonly string[];
  readonly rules: readonly ArchitectureRule[];
}

export interface GraphSnapshot {
  readonly path: string;
  readonly sha256?: string;
}

export type ArchitectureMetricName =
  'fan-in' | 'fan-out' | 'static-deps' | 'implicit-deps' | 'project-count';

export interface ArchitectureMetric {
  readonly project: string;
  readonly metric: ArchitectureMetricName;
  readonly value: number;
  readonly source: EngSource;
}

export interface ArchitectureRecommendation {
  readonly id: string;
  readonly statement: string;
  readonly finding_ids?: readonly string[];
  readonly evidence?: readonly EvidenceRef[];
}

export interface ArchitectureFinding extends EngFinding {
  readonly project?: string;
  readonly rule_id?: string;
}

export interface ArchitectureAssessmentPayload extends EngEnvelope {
  readonly kind: 'architecture';
  readonly target_model: ArchitectureTargetModel;
  readonly graph_snapshot?: GraphSnapshot;
  readonly metrics?: readonly ArchitectureMetric[];
  readonly recommendations?: readonly ArchitectureRecommendation[];
  readonly findings: readonly ArchitectureFinding[];
}

export const ENG_ARCH_RULE_MISSING = 'VA-ENG-ARCH-RULE-MISSING';
export const ENG_ARCH_RULE_UNKNOWN = 'VA-ENG-ARCH-RULE-UNKNOWN';
export const ENG_ARCH_FINDING_UNKNOWN = 'VA-ENG-ARCH-FINDING-UNKNOWN';
export const ENG_ARCH_PROJECT_UNKNOWN = 'VA-ENG-ARCH-PROJECT-UNKNOWN';
export const ENG_ARCH_SNAPSHOT_INVALID = 'VA-ENG-ARCH-SNAPSHOT-INVALID';
export const ENG_ARCH_SNAPSHOT_HASH_MISMATCH =
  'VA-ENG-ARCH-SNAPSHOT-HASH-MISMATCH';

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

const RULE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
    statement: { type: 'string', minLength: 1, maxLength: 2000 },
    severity_if_violated: { type: 'string', enum: [...ENG_SEVERITIES] },
  },
  required: ['id', 'statement', 'severity_if_violated'],
  additionalProperties: false,
};

const TARGET_MODEL_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    layers: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 64 },
      uniqueItems: true,
    },
    rules: { type: 'array', minItems: 1, items: RULE_SCHEMA },
  },
  required: ['layers', 'rules'],
  additionalProperties: false,
};

const GRAPH_SNAPSHOT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  },
  required: ['path'],
  additionalProperties: false,
};

const METRIC_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    project: { type: 'string', minLength: 1, maxLength: 128 },
    metric: {
      type: 'string',
      enum: [
        'fan-in',
        'fan-out',
        'static-deps',
        'implicit-deps',
        'project-count',
      ],
    },
    value: { type: 'number', minimum: 0 },
    source: ENG_SOURCE_SCHEMA,
  },
  required: ['project', 'metric', 'value', 'source'],
  additionalProperties: false,
};

const RECOMMENDATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
    statement: { type: 'string', minLength: 1, maxLength: 2000 },
    finding_ids: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
      uniqueItems: true,
    },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['id', 'statement'],
  additionalProperties: false,
};

const BASE_FINDING_SCHEMA = engFindingSchema(ARCHITECTURE_FINDING_CATEGORIES);

const ARCHITECTURE_FINDING_SCHEMA: SchemaObject = {
  ...BASE_FINDING_SCHEMA,
  properties: {
    ...(BASE_FINDING_SCHEMA.properties as Record<string, SchemaObject>),
    project: { type: 'string', minLength: 1, maxLength: 128 },
    rule_id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
  },
};

export const ARCHITECTURE_PAYLOAD_SCHEMA: SchemaObject = engPayloadSchema(
  'architecture',
  { type: 'array', items: ARCHITECTURE_FINDING_SCHEMA },
  {
    target_model: TARGET_MODEL_SCHEMA,
    graph_snapshot: GRAPH_SNAPSHOT_SCHEMA,
    metrics: { type: 'array', items: METRIC_SCHEMA },
    recommendations: { type: 'array', items: RECOMMENDATION_SCHEMA },
  },
  ['target_model'],
);

const validateArchitecturePayload = ajv.compile<ArchitectureAssessmentPayload>(
  ARCHITECTURE_PAYLOAD_SCHEMA,
);

export function parseArchitectureAssessmentPayload(
  value: unknown,
): ArchitectureAssessmentPayload {
  if (!validateArchitecturePayload(value)) {
    throw new ArtifactError(
      `architecture-assessment payload does not match its schema: ${formatAjvErrors(validateArchitecturePayload.errors)}`,
    );
  }
  return value;
}

const RULE_CATEGORIES: readonly ArchitectureFindingCategory[] = [
  'conformance',
  'boundary-violation',
];

function parseGraphProjectIds(
  workspaceRoot: string,
  snapshot: GraphSnapshot,
  findings: Finding[],
): Set<string> {
  const probe = createEvidenceProbe(workspaceRoot);
  const path = 'graph_snapshot/path';
  if (!probe.fileExists(snapshot.path)) {
    findings.push({
      code: ENG_ARCH_SNAPSHOT_INVALID,
      severity: 'error',
      path,
      message: `graph snapshot "${snapshot.path}" does not exist under the workspace root`,
    });
    return new Set();
  }
  let bytes: Buffer;
  try {
    bytes = readFileSync(resolve(workspaceRoot, snapshot.path));
  } catch {
    findings.push({
      code: ENG_ARCH_SNAPSHOT_INVALID,
      severity: 'error',
      path,
      message: `graph snapshot "${snapshot.path}" could not be read`,
    });
    return new Set();
  }
  if (snapshot.sha256 !== undefined) {
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== snapshot.sha256) {
      findings.push({
        code: ENG_ARCH_SNAPSHOT_HASH_MISMATCH,
        severity: 'error',
        path: 'graph_snapshot/sha256',
        message: `graph snapshot sha256 ${snapshot.sha256} does not match the file content ${actual}`,
      });
    }
  }
  let value: unknown;
  try {
    value = JSON.parse(bytes.toString('utf8'));
  } catch {
    findings.push({
      code: ENG_ARCH_SNAPSHOT_INVALID,
      severity: 'error',
      path,
      message: `graph snapshot "${snapshot.path}" is not valid JSON`,
    });
    return new Set();
  }
  const graph =
    typeof value === 'object' && value !== null && 'graph' in value
      ? (value as { graph?: unknown }).graph
      : undefined;
  const nodes =
    typeof graph === 'object' && graph !== null && 'nodes' in graph
      ? (graph as { nodes?: unknown }).nodes
      : undefined;
  if (typeof nodes !== 'object' || nodes === null || Array.isArray(nodes)) {
    findings.push({
      code: ENG_ARCH_SNAPSHOT_INVALID,
      severity: 'error',
      path,
      message:
        'graph snapshot must contain an nx graph document with a "graph.nodes" object',
    });
    return new Set();
  }
  return new Set(Object.keys(nodes));
}

function checkArchitectureSemantics(
  payload: ArchitectureAssessmentPayload,
  workspaceRoot: string,
): Finding[] {
  const findings: Finding[] = [];
  const ruleIds = new Set(payload.target_model.rules.map((rule) => rule.id));
  const findingIds = new Set(payload.findings.map((entry) => entry.id));
  const projectIds =
    payload.graph_snapshot === undefined
      ? undefined
      : parseGraphProjectIds(workspaceRoot, payload.graph_snapshot, findings);
  for (const finding of payload.findings) {
    const path = `findings/${finding.id}`;
    if (
      RULE_CATEGORIES.includes(finding.category as ArchitectureFindingCategory)
    ) {
      if (finding.rule_id === undefined) {
        findings.push({
          code: ENG_ARCH_RULE_MISSING,
          severity: 'error',
          path,
          message: `finding "${finding.id}" category "${finding.category}" requires a "rule_id"`,
        });
      } else if (!ruleIds.has(finding.rule_id)) {
        findings.push({
          code: ENG_ARCH_RULE_UNKNOWN,
          severity: 'error',
          path: `${path}/rule_id`,
          message: `finding "${finding.id}" references unknown rule "${finding.rule_id}"`,
        });
      }
    }
    if (
      finding.project !== undefined &&
      projectIds !== undefined &&
      !projectIds.has(finding.project)
    ) {
      findings.push({
        code: ENG_ARCH_PROJECT_UNKNOWN,
        severity: 'error',
        path: `${path}/project`,
        message: `finding "${finding.id}" references project "${finding.project}" that is not in the graph snapshot`,
      });
    }
  }
  for (const [index, metric] of (payload.metrics ?? []).entries()) {
    if (projectIds !== undefined && !projectIds.has(metric.project)) {
      findings.push({
        code: ENG_ARCH_PROJECT_UNKNOWN,
        severity: 'error',
        path: `metrics/${index}/project`,
        message: `metric references project "${metric.project}" that is not in the graph snapshot`,
      });
    }
  }
  for (const recommendation of payload.recommendations ?? []) {
    for (const findingId of recommendation.finding_ids ?? []) {
      if (!findingIds.has(findingId)) {
        findings.push({
          code: ENG_ARCH_FINDING_UNKNOWN,
          severity: 'error',
          path: `recommendations/${recommendation.id}/finding_ids`,
          message: `recommendation "${recommendation.id}" references unknown finding "${findingId}"`,
        });
      }
    }
  }
  return findings;
}

export const architectureAssessmentArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'architecture-assessment',
    payloadSchema: ARCHITECTURE_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [
      engFindingEvidenceCheck(
        'finding-evidence',
        (payload) => (payload as ArchitectureAssessmentPayload).findings,
      ),
      engFindingGateCheck(
        'finding-semantics',
        (payload) => (payload as ArchitectureAssessmentPayload).findings,
      ),
      engSubjectCheck(
        'subject-commit',
        (payload) => (payload as ArchitectureAssessmentPayload).subject,
      ),
      engRecordsCheck(
        'recommendation-evidence',
        'recommendations',
        (payload) =>
          (payload as ArchitectureAssessmentPayload).recommendations ?? [],
      ),
      {
        id: 'architecture-semantics',
        check: (payload, context) =>
          checkArchitectureSemantics(
            payload as ArchitectureAssessmentPayload,
            context.workspaceRoot,
          ),
      },
    ],
    fixtures: [
      {
        kind: 'architecture',
        title: 'Artifact registry architecture assessment',
        summary:
          'Assessment of the visual artifacts registry boundary: one accepted tech-debt finding about the centralized registration site and one follow-up recommendation.',
        subject: {
          commit:
            '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3',
          scope: 'tools/cli/visual-artifacts',
          projects: ['visual-artifacts-cli'],
        },
        target_model: {
          layers: ['command', 'domain', 'renderer', 'validator'],
          rules: [
            {
              id: 'single-registration-site',
              statement:
                'Artifact types, renderers and validators are registered at exactly one composition site.',
              severity_if_violated: 'medium',
            },
            {
              id: 'no-domain-renderer-imports',
              statement:
                'Domain modules must not import renderer, validator or command modules.',
              severity_if_violated: 'high',
            },
          ],
        },
        findings: [
          {
            id: 'centralized-registration',
            title:
              'Registration site is a shared file every artifact type edits',
            category: 'tech-debt',
            severity: 'info',
            status: 'accepted',
            confidence: 'high',
            summary:
              'Every artifact type adds imports and registration calls to src/index.ts, so parallel workstreams touch the same lines.',
            impact:
              'Merge conflicts on the registration block grow with the number of artifact types.',
            disposition_rationale:
              'Accepted for the pilot: a single composition root keeps the registry explicit and the conflict cost is still small at four pairs.',
            evidence: [
              {
                kind: 'file',
                ref: 'tools/cli/visual-artifacts/src/index.ts',
                path: 'tools/cli/visual-artifacts/src/index.ts',
                line: 33,
                detail:
                  'Registration calls live in one block below the imports.',
              },
            ],
            remediation: {
              summary:
                'Introduce one registration module per artifact family imported by the composition root.',
              effort: 'small',
            },
          },
        ],
        recommendations: [
          {
            id: 'publish-registration-contract',
            statement:
              'Document the composition-root registration contract in the skill so new types do not invent their own wiring.',
            finding_ids: ['centralized-registration'],
            evidence: [
              {
                kind: 'file',
                ref: '.opengrep/project.json',
                path: '.opengrep/project.json',
                line: 1,
              },
            ],
          },
        ],
        sections: [
          {
            id: 'method',
            title: 'Method',
            paragraphs: [
              'The assessment covers module boundaries visible from source and project configuration; a graph snapshot was not captured for this run.',
            ],
          },
        ],
        limitations: [
          'Coupling metrics require an nx graph snapshot and are therefore absent.',
        ],
      },
    ],
  });
