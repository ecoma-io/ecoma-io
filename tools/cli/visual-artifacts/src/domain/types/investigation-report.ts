import type { SchemaObject } from 'ajv/dist/types';

import {
  checkClaimEvidenceResolution,
  checkClaimSourceRegistry,
  checkExperiments,
  checkRootCause,
  checkTimelineOrder,
  checkUrlReachability,
  runClaimGraphChecks,
} from '../claim-evidence';
import { CLAIM_RECORDS_SCHEMA, type ClaimRecord } from '../claims';
import {
  EVIDENCE_SCHEMA_V2,
  SOURCE_REGISTRY_SCHEMA,
  type EvidenceRef,
  type SourceRecord,
} from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export interface ProblemStatement {
  readonly context?: string;
  readonly impact: string;
  readonly scope?: string;
}

export type TimelinePhase =
  'detection' | 'diagnosis' | 'mitigation' | 'repair' | 'follow-up';

export interface TimelineEntry {
  readonly at: string;
  readonly phase: TimelinePhase;
  readonly title: string;
  readonly detail: string;
  readonly actor?: string;
}

export interface Observation {
  readonly id: string;
  readonly at?: string;
  readonly summary: string;
  readonly evidence: readonly EvidenceRef[];
}

export type ExperimentOutcome = 'confirmed' | 'refuted' | 'inconclusive';

export interface Experiment {
  readonly id: string;
  readonly hypothesisId: string;
  readonly question: string;
  readonly method: string;
  readonly outcome: ExperimentOutcome;
  readonly outcomeDetail?: string;
  readonly evidence: readonly EvidenceRef[];
}

export interface RootCause {
  readonly claimId: string;
  readonly narrative: string;
  readonly contributingFactors?: readonly string[];
}

export type ResolutionStatus =
  'resolved' | 'mitigated' | 'monitoring' | 'unresolved';

export interface Resolution {
  readonly summary: string;
  readonly status: ResolutionStatus;
  readonly evidence: readonly EvidenceRef[];
}

export type FollowUpStatus = 'proposed' | 'in-progress' | 'done' | 'dropped';

export interface FollowUp {
  readonly id: string;
  readonly action: string;
  readonly owner?: string;
  readonly status: FollowUpStatus;
  readonly tracking?: string;
}

export interface InvestigationSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export interface InvestigationReportPayload {
  readonly title: string;
  readonly summary: string;
  readonly scope?: string;
  readonly lang?: string;
  readonly problem: ProblemStatement;
  readonly timeline: readonly TimelineEntry[];
  readonly observations: readonly Observation[];
  readonly experiments: readonly Experiment[];
  readonly sources: readonly SourceRecord[];
  readonly claims: readonly ClaimRecord[];
  readonly rootCause: RootCause;
  readonly resolution: Resolution;
  readonly followUps: readonly FollowUp[];
  readonly limitations: readonly string[];
  readonly sections?: readonly InvestigationSection[];
}

const ID_SCHEMA: SchemaObject = {
  type: 'string',
  pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
  maxLength: 64,
};

const PROBLEM_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    context: { type: 'string', minLength: 1, maxLength: 4000 },
    impact: { type: 'string', minLength: 1, maxLength: 4000 },
    scope: { type: 'string', minLength: 1, maxLength: 2000 },
  },
  required: ['impact'],
  additionalProperties: false,
};

const TIMELINE_ENTRY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    at: { type: 'string', minLength: 1, maxLength: 64 },
    phase: {
      type: 'string',
      enum: ['detection', 'diagnosis', 'mitigation', 'repair', 'follow-up'],
    },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    detail: { type: 'string', minLength: 1, maxLength: 2000 },
    actor: { type: 'string', minLength: 1, maxLength: 100 },
  },
  required: ['at', 'phase', 'title', 'detail'],
  additionalProperties: false,
};

const OBSERVATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: ID_SCHEMA,
    at: { type: 'string', minLength: 1, maxLength: 64 },
    summary: { type: 'string', minLength: 1, maxLength: 2000 },
    evidence: {
      type: 'array',
      minItems: 1,
      maxItems: 30,
      items: EVIDENCE_SCHEMA_V2,
    },
  },
  required: ['id', 'summary', 'evidence'],
  additionalProperties: false,
};

const EXPERIMENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: ID_SCHEMA,
    hypothesisId: ID_SCHEMA,
    question: { type: 'string', minLength: 1, maxLength: 500 },
    method: { type: 'string', minLength: 1, maxLength: 2000 },
    outcome: {
      type: 'string',
      enum: ['confirmed', 'refuted', 'inconclusive'],
    },
    outcomeDetail: { type: 'string', minLength: 1, maxLength: 2000 },
    evidence: {
      type: 'array',
      minItems: 1,
      maxItems: 30,
      items: EVIDENCE_SCHEMA_V2,
    },
  },
  required: ['id', 'hypothesisId', 'question', 'method', 'outcome', 'evidence'],
  additionalProperties: false,
};

const ROOT_CAUSE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    claimId: ID_SCHEMA,
    narrative: { type: 'string', minLength: 1, maxLength: 4000 },
    contributingFactors: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
      items: ID_SCHEMA,
    },
  },
  required: ['claimId', 'narrative'],
  additionalProperties: false,
};

const RESOLUTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    status: {
      type: 'string',
      enum: ['resolved', 'mitigated', 'monitoring', 'unresolved'],
    },
    evidence: {
      type: 'array',
      minItems: 1,
      maxItems: 30,
      items: EVIDENCE_SCHEMA_V2,
    },
  },
  required: ['summary', 'status', 'evidence'],
  additionalProperties: false,
};

const FOLLOW_UP_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: ID_SCHEMA,
    action: { type: 'string', minLength: 1, maxLength: 500 },
    owner: { type: 'string', minLength: 1, maxLength: 100 },
    status: {
      type: 'string',
      enum: ['proposed', 'in-progress', 'done', 'dropped'],
    },
    tracking: { type: 'string', minLength: 1, maxLength: 100 },
  },
  required: ['id', 'action', 'status'],
  additionalProperties: false,
};

const SECTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: ID_SCHEMA,
    title: { type: 'string', minLength: 1, maxLength: 200 },
    paragraphs: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 6000 },
    },
  },
  required: ['id', 'title', 'paragraphs'],
  additionalProperties: false,
};

export const INVESTIGATION_REPORT_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    scope: { type: 'string', minLength: 1, maxLength: 2000 },
    lang: {
      type: 'string',
      pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$',
      maxLength: 35,
    },
    problem: PROBLEM_SCHEMA,
    timeline: {
      type: 'array',
      minItems: 1,
      maxItems: 200,
      items: TIMELINE_ENTRY_SCHEMA,
    },
    observations: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: OBSERVATION_SCHEMA,
    },
    experiments: {
      type: 'array',
      minItems: 1,
      maxItems: 100,
      items: EXPERIMENT_SCHEMA,
    },
    sources: SOURCE_REGISTRY_SCHEMA,
    claims: CLAIM_RECORDS_SCHEMA,
    rootCause: ROOT_CAUSE_SCHEMA,
    resolution: RESOLUTION_SCHEMA,
    followUps: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: FOLLOW_UP_SCHEMA,
    },
    limitations: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: { type: 'string', minLength: 1, maxLength: 2000 },
    },
    sections: {
      type: 'array',
      maxItems: 50,
      items: SECTION_SCHEMA,
    },
  },
  required: [
    'title',
    'summary',
    'problem',
    'timeline',
    'observations',
    'experiments',
    'sources',
    'claims',
    'rootCause',
    'resolution',
    'followUps',
    'limitations',
  ],
  additionalProperties: false,
};

const validateInvestigationReportPayload =
  ajv.compile<InvestigationReportPayload>(INVESTIGATION_REPORT_PAYLOAD_SCHEMA);

export function parseInvestigationReportPayload(
  value: unknown,
): InvestigationReportPayload {
  if (!validateInvestigationReportPayload(value)) {
    throw new ArtifactError(
      `investigation-report payload does not match its schema: ${formatAjvErrors(validateInvestigationReportPayload.errors)}`,
    );
  }
  return value;
}

const FIXTURE: InvestigationReportPayload = {
  title: 'Sidecar mismatch in artifact publication',
  summary:
    'An interrupted build published an output without its sidecar because the sidecar was renamed first; reordering the renames closes the window.',
  scope: 'visual-artifacts publication path',
  problem: {
    context:
      'A preview build was interrupted between the sidecar rename and the output rename.',
    impact:
      'Consumers read a sidecar that did not match the published artifact.',
    scope: 'The atomic publication step of the build command.',
  },
  timeline: [
    {
      at: '2026-12-10T09:00:00.000Z',
      phase: 'detection',
      title: 'Validation fails on a published preview',
      detail: 'The validator reported a sidecar whose digest did not match.',
      actor: 'preview pipeline',
    },
    {
      at: '2026-12-10T09:20:00.000Z',
      phase: 'diagnosis',
      title: 'Rename order inspected',
      detail: 'The sidecar rename runs before the output rename.',
      actor: 'investigation',
    },
    {
      at: '2026-12-10T09:40:00.000Z',
      phase: 'mitigation',
      title: 'Publication paused',
      detail: 'Affected previews were rebuilt from a clean workspace.',
    },
    {
      at: '2026-12-10T10:05:00.000Z',
      phase: 'repair',
      title: 'Renames reordered',
      detail: 'The output is renamed before the sidecar.',
    },
  ],
  observations: [
    {
      id: 'rename-order',
      at: '2026-12-10T09:22:00.000Z',
      summary: 'The sidecar is renamed before the output in the publish step.',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          line: 136,
          sourceId: 'publish-module',
        },
      ],
    },
  ],
  experiments: [
    {
      id: 'inject-rename-failure',
      hypothesisId: 'rename-window',
      question: 'Does renaming the output first keep the pair consistent?',
      method:
        'Failure injection around the rename step in a scratch workspace.',
      outcome: 'confirmed',
      outcomeDetail: 'The mismatch no longer reproduces after the reorder.',
      evidence: [
        {
          kind: 'command',
          ref: 'pnpm exec nx test visual-artifacts-cli',
          detail: 'The publication suite passes after the reorder.',
          sourceId: 'publication-suite',
        },
      ],
    },
  ],
  sources: [
    {
      id: 'publish-module',
      kind: 'file',
      ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
      title: 'Publication module',
      classification: 'primary',
    },
    {
      id: 'publication-suite',
      kind: 'command',
      ref: 'pnpm exec nx test visual-artifacts-cli',
      title: 'Publication test suite',
      classification: 'derived',
    },
  ],
  claims: [
    {
      id: 'rename-window',
      kind: 'hypothesis',
      statement:
        'An interruption between the two renames leaves a sidecar without its output.',
      confidence: 'high',
      status: 'confirmed',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          line: 136,
          sourceId: 'publish-module',
        },
        {
          kind: 'command',
          ref: 'pnpm exec nx test visual-artifacts-cli',
          detail: 'The reorder closes the mismatch window.',
          sourceId: 'publication-suite',
        },
      ],
      links: [{ rel: 'explains', target: 'stale-sidecar' }],
    },
    {
      id: 'stale-sidecar',
      kind: 'fact',
      statement: 'The published sidecar did not match the published output.',
      confidence: 'high',
      status: 'verified',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          line: 136,
        },
      ],
    },
    {
      id: 'cache-staleness',
      kind: 'hypothesis',
      statement: 'A stale renderer cache produced the mismatching sidecar.',
      confidence: 'low',
      status: 'contradicted',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
          line: 1,
        },
      ],
    },
  ],
  rootCause: {
    claimId: 'rename-window',
    narrative:
      'The publication step renamed the sidecar before the output, so an interruption in that window publishes a sidecar the output never confirms.',
    contributingFactors: ['cache-staleness'],
  },
  resolution: {
    summary: 'The output is renamed before the sidecar in the publish step.',
    status: 'resolved',
    evidence: [
      {
        kind: 'file',
        ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
        line: 136,
      },
    ],
  },
  followUps: [
    {
      id: 'publish-order-test',
      action: 'Keep a regression test asserting the rename order.',
      owner: 'visual-artifacts',
      status: 'done',
      tracking: 'PR 19',
    },
  ],
  limitations: [
    'The failure injection was exercised only on the local workspace path.',
  ],
  sections: [
    {
      id: 'method',
      title: 'Method',
      paragraphs: [
        'The investigation reproduces the interruption locally before changing the publication order.',
      ],
    },
  ],
};

export const investigationReportArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'investigation-report',
    payloadSchema: INVESTIGATION_REPORT_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [
      {
        id: 'claim-graph',
        check: (payload) =>
          runClaimGraphChecks((payload as InvestigationReportPayload).claims, {
            provenance: false,
          }),
      },
      {
        id: 'claim-evidence-resolution',
        check: (payload, context) => {
          const report = payload as InvestigationReportPayload;
          return checkClaimEvidenceResolution(
            report.claims,
            createEvidenceProbe(context.workspaceRoot),
            evidenceGroupsOf(report),
          );
        },
      },
      {
        id: 'source-registry',
        check: (payload, context) => {
          const report = payload as InvestigationReportPayload;
          return checkClaimSourceRegistry(
            report.sources,
            report.claims,
            createEvidenceProbe(context.workspaceRoot),
            evidenceGroupsOf(report),
          );
        },
      },
      {
        id: 'citation-reachability',
        check: (payload) =>
          checkUrlReachability((payload as InvestigationReportPayload).sources),
      },
      {
        id: 'experiment-integrity',
        check: (payload) =>
          checkExperiments(
            (payload as InvestigationReportPayload).experiments,
            (payload as InvestigationReportPayload).claims,
          ),
      },
      {
        id: 'root-cause',
        check: (payload) =>
          checkRootCause(
            (payload as InvestigationReportPayload).rootCause,
            (payload as InvestigationReportPayload).claims,
          ),
      },
      {
        id: 'timeline-order',
        check: (payload) =>
          checkTimelineOrder((payload as InvestigationReportPayload).timeline),
      },
    ],
    fixtures: [FIXTURE],
  });

function evidenceGroupsOf(report: InvestigationReportPayload): readonly {
  containerLabel: string;
  entityId: string;
  evidence: readonly EvidenceRef[];
}[] {
  return [
    ...report.observations.map((observation) => ({
      containerLabel: 'observations',
      entityId: observation.id,
      evidence: observation.evidence,
    })),
    ...report.experiments.map((experiment) => ({
      containerLabel: 'experiments',
      entityId: experiment.id,
      evidence: experiment.evidence,
    })),
    {
      containerLabel: 'resolution',
      entityId: 'resolution',
      evidence: report.resolution.evidence,
    },
  ];
}
