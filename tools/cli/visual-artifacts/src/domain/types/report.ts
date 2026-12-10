import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { defineArtifactType } from '../registry';
import { checkReportEvidence } from '../report-evidence';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type ReportSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

export type ReportStatus = 'confirmed' | 'disputed' | 'open' | 'resolved';

export type ReportConfidence = 'high' | 'medium' | 'low';

export type EvidenceKind =
  'file' | 'commit' | 'command' | 'url' | 'artifact' | 'observation';

export interface EvidenceRef {
  readonly kind: EvidenceKind;
  readonly ref: string;
  readonly path?: string;
  readonly line?: number;
  readonly detail?: string;
}

export interface ReportFinding {
  readonly id: string;
  readonly title: string;
  readonly severity: ReportSeverity;
  readonly status: ReportStatus;
  readonly confidence: ReportConfidence;
  readonly summary: string;
  readonly impact?: string;
  readonly resolution?: string;
  readonly tags?: readonly string[];
  readonly evidence: readonly EvidenceRef[];
}

export interface ReportSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export interface ReportPayload {
  readonly title: string;
  readonly summary: string;
  readonly scope?: string;
  readonly lang?: string;
  readonly findings: readonly ReportFinding[];
  readonly sections?: readonly ReportSection[];
}

const EVIDENCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['file', 'commit', 'command', 'url', 'artifact', 'observation'],
    },
    ref: { type: 'string', minLength: 1, maxLength: 500 },
    path: { type: 'string', minLength: 1, maxLength: 300 },
    line: { type: 'integer', minimum: 1 },
    detail: { type: 'string', minLength: 1, maxLength: 1000 },
  },
  required: ['kind', 'ref'],
  additionalProperties: false,
};

const FINDING_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
      maxLength: 64,
    },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    severity: {
      type: 'string',
      enum: ['critical', 'high', 'medium', 'low', 'info'],
    },
    status: {
      type: 'string',
      enum: ['confirmed', 'disputed', 'open', 'resolved'],
    },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    impact: { type: 'string', minLength: 1, maxLength: 4000 },
    resolution: { type: 'string', minLength: 1, maxLength: 4000 },
    tags: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 32 },
      uniqueItems: true,
    },
    evidence: {
      type: 'array',
      minItems: 1,
      items: EVIDENCE_SCHEMA,
    },
  },
  required: [
    'id',
    'title',
    'severity',
    'status',
    'confidence',
    'summary',
    'evidence',
  ],
  additionalProperties: false,
};

const SECTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
      maxLength: 64,
    },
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

export const REPORT_PAYLOAD_SCHEMA: SchemaObject = {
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
    findings: { type: 'array', minItems: 1, items: FINDING_SCHEMA },
    sections: { type: 'array', items: SECTION_SCHEMA },
  },
  required: ['title', 'summary', 'findings'],
  additionalProperties: false,
};

const validateReportPayload = ajv.compile<ReportPayload>(REPORT_PAYLOAD_SCHEMA);

const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;
const URL_PATTERN = /^https?:\/\//i;

function validateEvidence(
  findingId: string,
  evidence: EvidenceRef,
  index: number,
): void {
  const base = `findings/${findingId}/evidence/${index}`;
  if (evidence.kind === 'file' && evidence.path === undefined) {
    throw new ArtifactError(`${base} kind "file" requires a "path"`);
  }
  if (evidence.kind === 'commit' && !COMMIT_PATTERN.test(evidence.ref)) {
    throw new ArtifactError(
      `${base} kind "commit" requires a hex commit sha in "ref"`,
    );
  }
  if (evidence.kind === 'url' && !URL_PATTERN.test(evidence.ref)) {
    throw new ArtifactError(
      `${base} kind "url" requires an http(s) URL in "ref"`,
    );
  }
}

function validateFinding(finding: ReportFinding, index: number): void {
  if (finding.status === 'resolved' && finding.resolution === undefined) {
    throw new ArtifactError(
      `findings/${index} status "resolved" requires a "resolution"`,
    );
  }
  for (const [evidenceIndex, evidence] of finding.evidence.entries()) {
    validateEvidence(finding.id, evidence, evidenceIndex);
  }
}

function validateReferences(payload: ReportPayload): void {
  const findingIds = new Set<string>();
  for (const [index, finding] of payload.findings.entries()) {
    if (findingIds.has(finding.id)) {
      throw new ArtifactError(
        `findings/${index}/id finding id "${finding.id}" is used more than once`,
      );
    }
    findingIds.add(finding.id);
    validateFinding(finding, index);
  }
  const sectionIds = new Set<string>();
  for (const [index, section] of (payload.sections ?? []).entries()) {
    if (sectionIds.has(section.id)) {
      throw new ArtifactError(
        `sections/${index}/id section id "${section.id}" is used more than once`,
      );
    }
    sectionIds.add(section.id);
  }
}

export function parseReportPayload(value: unknown): ReportPayload {
  if (!validateReportPayload(value)) {
    throw new ArtifactError(
      `report payload does not match its schema: ${formatAjvErrors(validateReportPayload.errors)}`,
    );
  }
  validateReferences(value);
  return value;
}

export const REPORT_AUTHORING_REF =
  'tools/cli/visual-artifacts/docs/design/report.md';

export const reportArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'report',
  payloadSchema: REPORT_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  contentChecks: [
    {
      id: 'evidence-resolution',
      check: (payload, context) =>
        checkReportEvidence(
          payload as ReportPayload,
          createEvidenceProbe(context.workspaceRoot),
        ),
    },
  ],
  fixtures: [
    {
      title: 'Dependency hardening review',
      summary:
        'Two confirmed findings in the artifact publication path, both evidenced by source and tests.',
      findings: [
        {
          id: 'atomic-publication',
          title: 'Publication keeps output and sidecar consistent',
          severity: 'high',
          status: 'confirmed',
          confidence: 'high',
          summary:
            'The sidecar is renamed last, so an interrupted build leaves a missing sidecar instead of a mismatched pair.',
          evidence: [
            {
              kind: 'file',
              ref: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
              path: 'tools/cli/visual-artifacts/src/domain/sidecar.ts',
              line: 136,
            },
          ],
        },
      ],
      sections: [
        {
          id: 'method',
          title: 'Method',
          paragraphs: [
            'Findings were reproduced from the built artifact and the on-disk sidecar.',
          ],
        },
      ],
    },
  ],
  authoringRef: REPORT_AUTHORING_REF,
});
