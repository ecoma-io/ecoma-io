import type { SchemaObject } from 'ajv/dist/types';

import {
  checkClaimEvidenceResolution,
  checkClaimSourceRegistry,
  checkResearchQuestions,
  checkUrlReachability,
  runClaimGraphChecks,
} from '../claim-evidence';
import { CLAIM_RECORDS_SCHEMA, type ClaimRecord } from '../claims';
import { SOURCE_REGISTRY_SCHEMA, type SourceRecord } from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export interface ResearchQuestion {
  readonly id: string;
  readonly question: string;
  readonly status: 'answered' | 'partial' | 'open';
  readonly answeredBy?: readonly string[];
}

export interface MethodologyStep {
  readonly id: string;
  readonly title: string;
  readonly tool?: string;
  readonly query?: string;
  readonly included?: string;
  readonly excluded?: string;
  readonly notes?: string;
}

export interface ResearchReportSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export interface ResearchReportPayload {
  readonly title: string;
  readonly summary: string;
  readonly scope?: string;
  readonly lang?: string;
  readonly researchQuestions: readonly ResearchQuestion[];
  readonly methodology?: readonly MethodologyStep[];
  readonly sources: readonly SourceRecord[];
  readonly claims: readonly ClaimRecord[];
  readonly limitations: readonly string[];
  readonly sections?: readonly ResearchReportSection[];
}

const ID_SCHEMA: SchemaObject = {
  type: 'string',
  pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
  maxLength: 64,
};

const QUESTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: ID_SCHEMA,
    question: { type: 'string', minLength: 1, maxLength: 500 },
    status: { type: 'string', enum: ['answered', 'partial', 'open'] },
    answeredBy: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      uniqueItems: true,
      items: ID_SCHEMA,
    },
  },
  required: ['id', 'question', 'status'],
  additionalProperties: false,
};

const METHODOLOGY_STEP_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: ID_SCHEMA,
    title: { type: 'string', minLength: 1, maxLength: 200 },
    tool: { type: 'string', minLength: 1, maxLength: 100 },
    query: { type: 'string', minLength: 1, maxLength: 500 },
    included: { type: 'string', minLength: 1, maxLength: 1000 },
    excluded: { type: 'string', minLength: 1, maxLength: 1000 },
    notes: { type: 'string', minLength: 1, maxLength: 2000 },
  },
  required: ['id', 'title'],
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

export const RESEARCH_REPORT_PAYLOAD_SCHEMA: SchemaObject = {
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
    researchQuestions: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: QUESTION_SCHEMA,
    },
    methodology: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: METHODOLOGY_STEP_SCHEMA,
    },
    sources: SOURCE_REGISTRY_SCHEMA,
    claims: CLAIM_RECORDS_SCHEMA,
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
    'researchQuestions',
    'sources',
    'claims',
    'limitations',
  ],
  additionalProperties: false,
};

const validateResearchReportPayload = ajv.compile<ResearchReportPayload>(
  RESEARCH_REPORT_PAYLOAD_SCHEMA,
);

export function parseResearchReportPayload(
  value: unknown,
): ResearchReportPayload {
  if (!validateResearchReportPayload(value)) {
    throw new ArtifactError(
      `research-report payload does not match its schema: ${formatAjvErrors(validateResearchReportPayload.errors)}`,
    );
  }
  return value;
}

const FIXTURE: ResearchReportPayload = {
  title: 'Citation verification for research artifacts',
  summary:
    'Offline provenance digests are the deterministic default; live HEAD probes are an opt-in advisory that never gates a build.',
  scope: 'Artifact citation integrity under deterministic builds',
  researchQuestions: [
    {
      id: 'deterministic-verification',
      question:
        'Which citation verification strategy keeps artifact builds deterministic?',
      status: 'answered',
      answeredBy: ['offline-first-decision'],
    },
  ],
  methodology: [
    {
      id: 'landscape',
      title: 'Review evidence-oriented research tooling',
      tool: 'web research',
      query: 'research report evidence classification citation verification',
      included: 'tools that classify claims against sources',
      excluded: 'generic prose assistants without source binding',
    },
  ],
  sources: [
    {
      id: 'probe-implementation',
      kind: 'file',
      ref: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
      title: 'Workspace evidence probe implementation',
      classification: 'primary',
    },
    {
      id: 'consensus-meter',
      kind: 'url',
      ref: 'https://consensus.app/home/blog/consensus-meter/',
      title: 'Consensus meter methodology note',
      classification: 'external',
      provenance: {
        retrievedAt: '2026-12-10',
        contentSha256:
          '9f2f0c1b7a4e6d8b3c5a7e9f1d4b6c8a0e2f4d6b8c1a3e5f7d9b0c2a4e6f8b1d',
      },
    },
  ],
  claims: [
    {
      id: 'probe-scope',
      kind: 'fact',
      statement:
        'The evidence probe verifies workspace files, line counts and commit presence, and nothing else.',
      confidence: 'high',
      status: 'verified',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
          path: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
          line: 1,
          sourceId: 'probe-implementation',
        },
      ],
      links: [{ rel: 'supports', target: 'offline-first-decision' }],
    },
    {
      id: 'offline-first-decision',
      kind: 'recommendation',
      statement:
        'Verify citations offline by default and offer live URL probing only as an opt-in warning pass.',
      confidence: 'medium',
      status: 'proposed',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
          path: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
          line: 1,
        },
      ],
    },
    {
      id: 'head-probe-noise',
      kind: 'hypothesis',
      statement:
        'Live HEAD probes produce enough false negatives that they cannot gate a build.',
      confidence: 'low',
      status: 'open',
      evidence: [
        {
          kind: 'url',
          ref: 'https://consensus.app/home/blog/consensus-meter/',
          detail: 'Publisher behaviour observed while probing external links.',
          sourceId: 'consensus-meter',
        },
      ],
      falsifiers: [
        'A probe run over the cited publisher set returns no false negatives.',
      ],
      links: [{ rel: 'alternative_to', target: 'digest-only' }],
    },
    {
      id: 'digest-only',
      kind: 'hypothesis',
      statement:
        'A captured content digest at authoring time is sufficient to detect source drift.',
      confidence: 'medium',
      status: 'supported',
      evidence: [
        {
          kind: 'file',
          ref: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
          path: 'tools/cli/visual-artifacts/src/domain/evidence-probe-fs.ts',
          line: 1,
        },
      ],
    },
  ],
  limitations: [
    'The tooling survey covered three products in depth and did not measure their citation accuracy.',
  ],
  sections: [
    {
      id: 'method',
      title: 'Method',
      paragraphs: [
        'Each candidate strategy was tested against the deterministic-build requirement before adoption.',
      ],
    },
  ],
};

export const researchReportArtifactType: ArtifactTypeEntry = defineArtifactType(
  {
    typeId: 'research-report',
    payloadSchema: RESEARCH_REPORT_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [
      {
        id: 'claim-graph',
        check: (payload) =>
          runClaimGraphChecks((payload as ResearchReportPayload).claims),
      },
      {
        id: 'claim-questions',
        check: (payload) =>
          checkResearchQuestions(
            (payload as ResearchReportPayload).researchQuestions,
            (payload as ResearchReportPayload).claims,
          ),
      },
      {
        id: 'claim-evidence-resolution',
        check: (payload, context) => {
          const report = payload as ResearchReportPayload;
          return checkClaimEvidenceResolution(
            report.claims,
            createEvidenceProbe(context.workspaceRoot),
          );
        },
      },
      {
        id: 'source-registry',
        check: (payload, context) => {
          const report = payload as ResearchReportPayload;
          return checkClaimSourceRegistry(
            report.sources,
            report.claims,
            createEvidenceProbe(context.workspaceRoot),
          );
        },
      },
      {
        id: 'citation-reachability',
        check: (payload) =>
          checkUrlReachability((payload as ResearchReportPayload).sources),
      },
    ],
    fixtures: [FIXTURE],
  },
);
