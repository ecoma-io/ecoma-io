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
  type EngEnvelope,
  type EngFinding,
  type EngSource,
} from '../engineering-report';
import { ArtifactError } from '../errors';
import type { EvidenceRef } from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, Finding } from '../types';

export type QualityFindingCategory =
  | 'complexity'
  | 'maintainability'
  | 'duplication'
  | 'testing'
  | 'coverage'
  | 'hotspot'
  | 'other';

export const QUALITY_FINDING_CATEGORIES: readonly QualityFindingCategory[] = [
  'complexity',
  'maintainability',
  'duplication',
  'testing',
  'coverage',
  'hotspot',
  'other',
];

export type QualityMeasurementStatus =
  'measured' | 'not-measured' | 'tool-unavailable';

export interface QualityMeasurement {
  readonly project: string;
  readonly metric: string;
  readonly value?: number | string;
  readonly status: QualityMeasurementStatus;
  readonly source?: EngSource;
  readonly evidence?: readonly EvidenceRef[];
}

export interface QualityHotspot {
  readonly project: string;
  readonly reason: string;
  readonly finding_ids?: readonly string[];
  readonly evidence?: readonly EvidenceRef[];
}

export interface TestingGap {
  readonly project: string;
  readonly gap: string;
  readonly finding_ids?: readonly string[];
  readonly evidence?: readonly EvidenceRef[];
}

export interface QualityTrend {
  readonly metric: string;
  readonly baseline_artifact: string;
  readonly baseline_sha256?: string;
  readonly baseline_value: number | string;
  readonly current_value: number | string;
  readonly direction: 'improved' | 'regressed' | 'flat';
}

export interface CodeQualityReportPayload extends EngEnvelope {
  readonly kind: 'code-quality';
  readonly measurements: readonly QualityMeasurement[];
  readonly hotspots?: readonly QualityHotspot[];
  readonly testing_gaps?: readonly TestingGap[];
  readonly trends?: readonly QualityTrend[];
  readonly findings: readonly QualityFinding[];
}

export type QualityFinding = EngFinding;

export const ENG_QUALITY_MEASUREMENT_EVIDENCE_MISSING =
  'VA-ENG-QUALITY-MEASUREMENT-EVIDENCE-MISSING';
export const ENG_QUALITY_MEASUREMENT_CONTRADICTION =
  'VA-ENG-QUALITY-MEASUREMENT-CONTRADICTION';
export const ENG_QUALITY_TREND_BASELINE_MISSING =
  'VA-ENG-QUALITY-TREND-BASELINE-MISSING';
export const ENG_QUALITY_TREND_DIRECTION_MISMATCH =
  'VA-ENG-QUALITY-TREND-DIRECTION-MISMATCH';
export const ENG_QUALITY_FINDING_UNKNOWN = 'VA-ENG-QUALITY-FINDING-UNKNOWN';

const METRIC_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

const MEASUREMENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    project: { type: 'string', minLength: 1, maxLength: 128 },
    metric: { type: 'string', pattern: METRIC_PATTERN, maxLength: 64 },
    value: {
      anyOf: [
        { type: 'number' },
        { type: 'string', minLength: 1, maxLength: 200 },
      ],
    },
    status: {
      type: 'string',
      enum: ['measured', 'not-measured', 'tool-unavailable'],
    },
    source: ENG_SOURCE_SCHEMA,
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['project', 'metric', 'status'],
  additionalProperties: false,
};

const HOTSPOT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    project: { type: 'string', minLength: 1, maxLength: 128 },
    reason: { type: 'string', minLength: 1, maxLength: 2000 },
    finding_ids: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
      uniqueItems: true,
    },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['project', 'reason'],
  additionalProperties: false,
};

const GAP_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    project: { type: 'string', minLength: 1, maxLength: 128 },
    gap: { type: 'string', minLength: 1, maxLength: 2000 },
    finding_ids: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
      uniqueItems: true,
    },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['project', 'gap'],
  additionalProperties: false,
};

const TREND_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    metric: { type: 'string', pattern: METRIC_PATTERN, maxLength: 64 },
    baseline_artifact: { type: 'string', minLength: 1, maxLength: 300 },
    baseline_sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    baseline_value: {
      anyOf: [{ type: 'number' }, { type: 'string', minLength: 1 }],
    },
    current_value: {
      anyOf: [{ type: 'number' }, { type: 'string', minLength: 1 }],
    },
    direction: { type: 'string', enum: ['improved', 'regressed', 'flat'] },
  },
  required: [
    'metric',
    'baseline_artifact',
    'baseline_value',
    'current_value',
    'direction',
  ],
  additionalProperties: false,
};

const BASE_FINDING_SCHEMA = engFindingSchema(QUALITY_FINDING_CATEGORIES);

export const CODE_QUALITY_PAYLOAD_SCHEMA: SchemaObject = engPayloadSchema(
  'code-quality',
  { type: 'array', items: BASE_FINDING_SCHEMA },
  {
    measurements: { type: 'array', minItems: 1, items: MEASUREMENT_SCHEMA },
    hotspots: { type: 'array', items: HOTSPOT_SCHEMA },
    testing_gaps: { type: 'array', items: GAP_SCHEMA },
    trends: { type: 'array', items: TREND_SCHEMA },
  },
  ['measurements'],
);

const validateQualityPayload = ajv.compile<CodeQualityReportPayload>(
  CODE_QUALITY_PAYLOAD_SCHEMA,
);

export function parseCodeQualityReportPayload(
  value: unknown,
): CodeQualityReportPayload {
  if (!validateQualityPayload(value)) {
    throw new ArtifactError(
      `code-quality-report payload does not match its schema: ${formatAjvErrors(validateQualityPayload.errors)}`,
    );
  }
  return value;
}

function checkQualitySemantics(
  payload: CodeQualityReportPayload,
  workspaceRoot: string,
): Finding[] {
  const probe = createEvidenceProbe(workspaceRoot);
  const findings: Finding[] = [];
  const findingIds = new Set(payload.findings.map((entry) => entry.id));
  for (const measurement of payload.measurements) {
    const path = `measurements/${measurement.project}/${measurement.metric}`;
    if (measurement.status === 'measured') {
      if (
        measurement.source === undefined ||
        measurement.evidence === undefined ||
        measurement.evidence.length === 0 ||
        measurement.value === undefined
      ) {
        findings.push({
          code: ENG_QUALITY_MEASUREMENT_EVIDENCE_MISSING,
          severity: 'error',
          path,
          message:
            'measurement status "measured" requires a value, a source and evidence',
        });
      }
    } else if (
      measurement.evidence !== undefined ||
      measurement.source !== undefined ||
      measurement.value !== undefined
    ) {
      findings.push({
        code: ENG_QUALITY_MEASUREMENT_CONTRADICTION,
        severity: 'error',
        path,
        message: `measurement status "${measurement.status}" must not carry a value, a source or evidence`,
      });
    }
  }
  for (const [index, trend] of (payload.trends ?? []).entries()) {
    const path = `trends/${index}`;
    if (!probe.fileExists(trend.baseline_artifact)) {
      findings.push({
        code: ENG_QUALITY_TREND_BASELINE_MISSING,
        severity: 'error',
        path: `${path}/baseline_artifact`,
        message: `trend baseline artifact "${trend.baseline_artifact}" does not exist under the workspace root`,
      });
    }
    if (
      typeof trend.baseline_value === 'number' &&
      typeof trend.current_value === 'number'
    ) {
      const equal = trend.baseline_value === trend.current_value;
      if (trend.direction === 'flat' && !equal) {
        findings.push({
          code: ENG_QUALITY_TREND_DIRECTION_MISMATCH,
          severity: 'error',
          path: `${path}/direction`,
          message: 'direction "flat" contradicts different numeric values',
        });
      }
      if (trend.direction !== 'flat' && equal) {
        findings.push({
          code: ENG_QUALITY_TREND_DIRECTION_MISMATCH,
          severity: 'error',
          path: `${path}/direction`,
          message: `direction "${trend.direction}" contradicts equal numeric values`,
        });
      }
    }
  }
  for (const reference of [payload.hotspots, payload.testing_gaps]) {
    for (const entry of reference ?? []) {
      for (const findingId of entry.finding_ids ?? []) {
        if (!findingIds.has(findingId)) {
          findings.push({
            code: ENG_QUALITY_FINDING_UNKNOWN,
            severity: 'error',
            path: entry.project,
            message: `entry references unknown finding "${findingId}"`,
          });
        }
      }
    }
  }
  return findings;
}

export const codeQualityReportArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'code-quality-report',
    payloadSchema: CODE_QUALITY_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [
      engFindingEvidenceCheck(
        'finding-evidence',
        (payload) => (payload as CodeQualityReportPayload).findings,
      ),
      engFindingGateCheck(
        'finding-semantics',
        (payload) => (payload as CodeQualityReportPayload).findings,
      ),
      engSubjectCheck(
        'subject-commit',
        (payload) => (payload as CodeQualityReportPayload).subject,
      ),
      engRecordsCheck(
        'measurement-evidence',
        'measurements',
        (payload) => (payload as CodeQualityReportPayload).measurements,
      ),
      engRecordsCheck(
        'hotspot-evidence',
        'hotspots',
        (payload) => (payload as CodeQualityReportPayload).hotspots ?? [],
      ),
      engRecordsCheck(
        'testing-gap-evidence',
        'testing-gaps',
        (payload) => (payload as CodeQualityReportPayload).testing_gaps ?? [],
      ),
      {
        id: 'quality-semantics',
        check: (payload, context) =>
          checkQualitySemantics(
            payload as CodeQualityReportPayload,
            context.workspaceRoot,
          ),
      },
    ],
    fixtures: [
      {
        kind: 'code-quality',
        title: 'Visual artifacts CLI quality snapshot',
        summary:
          'Quality measurements for the CLI project with an honest measurement status: duplication is not measured because no tool is wired in.',
        subject: {
          commit:
            '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3',
          scope: 'tools/cli/visual-artifacts',
          projects: ['visual-artifacts-cli'],
        },
        measurements: [
          {
            project: 'visual-artifacts-cli',
            metric: 'lint-errors',
            value: 0,
            status: 'measured',
            source: {
              tool: 'eslint',
              version: '10',
              command: 'pnpm exec eslint . --max-warnings 0',
              output_artifact: {
                path: 'tools/cli/visual-artifacts/tests/.fixtures/quality-measurements.fixture',
              },
            },
            evidence: [
              {
                kind: 'artifact',
                ref: 'tools/cli/visual-artifacts/tests/.fixtures/quality-measurements.fixture',
                detail:
                  'Fixture artifact recording the measured eslint totals.',
              },
            ],
          },
          {
            project: 'visual-artifacts-cli',
            metric: 'duplication',
            status: 'not-measured',
          },
        ],
        hotspots: [
          {
            project: 'visual-artifacts-cli',
            reason:
              'The video pipeline concentrates ffmpeg subprocess handling, timeouts and temp-dir cleanup in one module.',
            evidence: [
              {
                kind: 'file',
                ref: 'tools/cli/visual-artifacts/src/video-process.ts',
                path: 'tools/cli/visual-artifacts/src/video-process.ts',
                line: 1,
              },
            ],
          },
        ],
        testing_gaps: [
          {
            project: 'visual-artifacts-cli',
            gap: 'Rendered HTML is probed by a script-level browser check, not a full interaction suite.',
            evidence: [
              {
                kind: 'file',
                ref: 'tools/cli/visual-artifacts/scripts/browser-probe.mjs',
                path: 'tools/cli/visual-artifacts/scripts/browser-probe.mjs',
                line: 1,
              },
            ],
          },
        ],
        findings: [
          {
            id: 'duplication-unmeasured',
            title: 'Duplication has no measuring tool in the workspace',
            category: 'duplication',
            severity: 'info',
            status: 'open',
            confidence: 'high',
            summary:
              'No duplication scanner is pinned or wired into any target, so duplication must be reported as not measured rather than zero.',
            evidence: [
              {
                kind: 'file',
                ref: 'toolchain.yaml',
                path: 'toolchain.yaml',
                line: 1,
                detail:
                  'The pinned tool inventory contains no duplication scanner.',
              },
            ],
            remediation: {
              summary:
                'Pin a duplication scanner in toolchain.yaml and wire its JSON report into this artifact type.',
              effort: 'small',
            },
            tags: ['coverage'],
          },
        ],
        sections: [
          {
            id: 'method',
            title: 'Method',
            paragraphs: [
              'Measurements cite saved tool output under the workspace; numbers without a cited tool run must use the not-measured status.',
            ],
          },
        ],
        limitations: [
          'Trends require a baseline artifact from a previous report and are absent in this snapshot.',
        ],
      },
    ],
  });
