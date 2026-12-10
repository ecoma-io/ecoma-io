import type { SchemaObject } from 'ajv/dist/types';

import type { EvidenceProbe, EvidenceRef } from './evidence';
import { checkEvidenceGroups } from './evidence';
import { createEvidenceProbe } from './evidence-probe-fs';
import type { ContentCheck, Finding } from './types';

export const ENGINEERING_REPORT_KERNEL_VERSION = 1;

export const ENG_FINDING_ID_DUPLICATE = 'VA-ENG-FINDING-ID-DUPLICATE';
export const ENG_RESOLUTION_MISSING = 'VA-ENG-RESOLUTION-MISSING';
export const ENG_STATUS_RATIONALE_MISSING = 'VA-ENG-STATUS-RATIONALE-MISSING';
export const ENG_VERIFICATION_EVIDENCE_MISSING =
  'VA-ENG-VERIFICATION-EVIDENCE-MISSING';
export const ENG_REFERENCE_ID_INVALID = 'VA-ENG-REFERENCE-ID-INVALID';
export const ENG_COMMIT_UNKNOWN = 'VA-ENG-COMMIT-UNKNOWN';
export const ENG_COMMIT_UNVERIFIED = 'VA-ENG-COMMIT-UNVERIFIED';

export const ENG_SEVERITIES = [
  'critical',
  'high',
  'medium',
  'low',
  'info',
] as const;

export type EngSeverity = (typeof ENG_SEVERITIES)[number];

export const ENG_STATUSES = [
  'open',
  'confirmed',
  'disputed',
  'resolved',
  'accepted',
  'false-positive',
  'not-applicable',
] as const;

export type EngStatus = (typeof ENG_STATUSES)[number];

export const ENG_DISPOSITION_STATUSES: readonly EngStatus[] = [
  'accepted',
  'false-positive',
  'not-applicable',
];

export const ENG_CONFIDENCES = ['high', 'medium', 'low'] as const;

export type EngConfidence = (typeof ENG_CONFIDENCES)[number];

export const ENG_VERIFICATION_STATES = [
  'reproduced',
  'not-reproduced',
  'unverified',
  'fixed',
  'regressed',
] as const;

export type EngVerificationState = (typeof ENG_VERIFICATION_STATES)[number];

export const ENG_REMEDIATION_EFFORTS = [
  'trivial',
  'small',
  'medium',
  'large',
] as const;

export type EngRemediationEffort = (typeof ENG_REMEDIATION_EFFORTS)[number];

export const ENG_REFERENCE_SYSTEMS = [
  'cwe',
  'owasp-top10',
  'asvs',
  'cve',
  'ghsa',
  'url',
  'rule-id',
  'spdx',
  'other',
] as const;

export type EngReferenceSystem = (typeof ENG_REFERENCE_SYSTEMS)[number];

export const ENG_REFERENCE_PATTERNS: Readonly<
  Record<EngReferenceSystem, RegExp>
> = {
  cwe: /^CWE-\d+$/,
  'owasp-top10': /^A\d{2}:\d{4}$/,
  asvs: /^v\d+\.\d+\.\d+-\d+\.\d+\.\d+$/,
  cve: /^CVE-\d{4}-\d{4,}$/,
  ghsa: /^GHSA(-[0-9A-Za-z]{4}){3}$/,
  url: /^https?:\/\/\S+$/,
  'rule-id': /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
  spdx: /^[A-Za-z0-9.+-]+$/,
  other: /^\S.{0,199}$/,
};

export interface EngReference {
  readonly system: EngReferenceSystem;
  readonly id: string;
}

export interface EngEvidenceRecord {
  readonly id?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface EngRemediation {
  readonly summary: string;
  readonly steps?: readonly string[];
  readonly effort?: EngRemediationEffort;
  readonly references?: readonly EngReference[];
}

export interface EngVerification {
  readonly state: EngVerificationState;
  readonly method?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface EngSource {
  readonly tool: string;
  readonly version: string;
  readonly command?: string;
  readonly output_artifact?: {
    readonly path: string;
    readonly sha256?: string;
  };
}

export interface EngSubject {
  readonly commit: string;
  readonly scope?: string;
  readonly projects?: readonly string[];
}

export interface EngSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
}

export interface EngEnvelope {
  readonly title: string;
  readonly summary: string;
  readonly subject: EngSubject;
  readonly lang?: string;
  readonly sections?: readonly EngSection[];
  readonly limitations?: readonly string[];
}

export interface EngFinding {
  readonly id: string;
  readonly title: string;
  readonly category: string;
  readonly severity: EngSeverity;
  readonly status: EngStatus;
  readonly confidence: EngConfidence;
  readonly summary: string;
  readonly impact?: string;
  readonly resolution?: string;
  readonly disposition_rationale?: string;
  readonly introduced_in?: string;
  readonly first_seen_ref?: string;
  readonly evidence: readonly EvidenceRef[];
  readonly verification?: EngVerification;
  readonly remediation?: EngRemediation;
  readonly references?: readonly EngReference[];
  readonly tags?: readonly string[];
  readonly source?: EngSource;
}

const MAX_PATH_LENGTH = 300;
const HEX_COMMIT_PATTERN = '^[0-9a-f]{7,64}$';

export const ENG_EVIDENCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['file', 'commit', 'command', 'url', 'artifact', 'observation'],
    },
    ref: { type: 'string', minLength: 1, maxLength: 500 },
    path: { type: 'string', minLength: 1, maxLength: MAX_PATH_LENGTH },
    line: { type: 'integer', minimum: 1 },
    detail: { type: 'string', minLength: 1, maxLength: 1000 },
    sourceId: { type: 'string', minLength: 1, maxLength: 64 },
    quote: { type: 'string', minLength: 1, maxLength: 2000 },
  },
  required: ['kind', 'ref'],
  additionalProperties: false,
};

export const ENG_SOURCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    tool: { type: 'string', minLength: 1, maxLength: 120 },
    version: { type: 'string', minLength: 1, maxLength: 60 },
    command: { type: 'string', minLength: 1, maxLength: 1000 },
    output_artifact: {
      type: 'object',
      properties: {
        path: { type: 'string', minLength: 1, maxLength: MAX_PATH_LENGTH },
        sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  required: ['tool', 'version'],
  additionalProperties: false,
};

export const ENG_REFERENCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    system: { type: 'string', enum: [...ENG_REFERENCE_SYSTEMS] },
    id: { type: 'string', minLength: 1, maxLength: 300 },
  },
  required: ['system', 'id'],
  additionalProperties: false,
};

export const ENG_REMEDIATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    steps: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 1000 },
    },
    effort: { type: 'string', enum: [...ENG_REMEDIATION_EFFORTS] },
    references: {
      type: 'array',
      minItems: 1,
      items: ENG_REFERENCE_SCHEMA,
    },
  },
  required: ['summary'],
  additionalProperties: false,
};

export const ENG_VERIFICATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    state: { type: 'string', enum: [...ENG_VERIFICATION_STATES] },
    method: { type: 'string', minLength: 1, maxLength: 2000 },
    evidence: {
      type: 'array',
      minItems: 1,
      items: ENG_EVIDENCE_SCHEMA,
    },
  },
  required: ['state'],
  additionalProperties: false,
};

export const ENG_SECTION_SCHEMA: SchemaObject = {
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

export const ENG_SUBJECT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    commit: { type: 'string', pattern: HEX_COMMIT_PATTERN },
    scope: { type: 'string', minLength: 1, maxLength: 2000 },
    projects: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 128 },
      uniqueItems: true,
    },
  },
  required: ['commit'],
  additionalProperties: false,
};

export const ENG_LANG_SCHEMA: SchemaObject = {
  type: 'string',
  pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$',
  maxLength: 35,
};

function engEnvelopeProperties(): Record<string, SchemaObject> {
  return {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    subject: ENG_SUBJECT_SCHEMA,
    lang: ENG_LANG_SCHEMA,
    sections: { type: 'array', items: ENG_SECTION_SCHEMA },
    limitations: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 2000 },
    },
  };
}

export const ENG_ENVELOPE_REQUIRED = ['title', 'summary', 'subject'] as const;

export function engFindingSchema(categories: readonly string[]): SchemaObject {
  return {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
        maxLength: 64,
      },
      title: { type: 'string', minLength: 1, maxLength: 200 },
      category: { type: 'string', enum: [...categories] },
      severity: { type: 'string', enum: [...ENG_SEVERITIES] },
      status: { type: 'string', enum: [...ENG_STATUSES] },
      confidence: { type: 'string', enum: [...ENG_CONFIDENCES] },
      summary: { type: 'string', minLength: 1, maxLength: 4000 },
      impact: { type: 'string', minLength: 1, maxLength: 4000 },
      resolution: { type: 'string', minLength: 1, maxLength: 4000 },
      disposition_rationale: {
        type: 'string',
        minLength: 1,
        maxLength: 4000,
      },
      introduced_in: { type: 'string', pattern: HEX_COMMIT_PATTERN },
      first_seen_ref: {
        type: 'string',
        minLength: 1,
        maxLength: MAX_PATH_LENGTH,
      },
      evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
      verification: ENG_VERIFICATION_SCHEMA,
      remediation: ENG_REMEDIATION_SCHEMA,
      references: { type: 'array', minItems: 1, items: ENG_REFERENCE_SCHEMA },
      tags: {
        type: 'array',
        items: { type: 'string', minLength: 1, maxLength: 32 },
        uniqueItems: true,
      },
      source: ENG_SOURCE_SCHEMA,
    },
    required: [
      'id',
      'title',
      'category',
      'severity',
      'status',
      'confidence',
      'summary',
      'evidence',
    ],
    additionalProperties: false,
  };
}

export function engPayloadSchema(
  kindLiteral: string,
  findingsSchema: SchemaObject,
  extraProperties: Record<string, SchemaObject>,
  extraRequired: readonly string[] = [],
): SchemaObject {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      kind: { type: 'string', const: kindLiteral },
      ...engEnvelopeProperties(),
      ...extraProperties,
      findings: findingsSchema,
    },
    required: ['kind', ...ENG_ENVELOPE_REQUIRED, ...extraRequired, 'findings'],
    additionalProperties: false,
  };
}

export function checkEngCommit(
  commit: string,
  path: string,
  probe: EvidenceProbe,
): Finding[] {
  const state = probe.commitExists(commit);
  if (state === false) {
    return [
      {
        code: ENG_COMMIT_UNKNOWN,
        severity: 'error',
        path,
        message: `commit "${commit}" is not present in this repository`,
      },
    ];
  }
  if (state === 'unknown') {
    return [
      {
        code: ENG_COMMIT_UNVERIFIED,
        severity: 'warning',
        path,
        message: `commit "${commit}" could not be verified because git is unavailable`,
      },
    ];
  }
  return [];
}

function checkEngReference(reference: EngReference, path: string): Finding[] {
  const pattern = ENG_REFERENCE_PATTERNS[reference.system];
  if (pattern.test(reference.id)) {
    return [];
  }
  return [
    {
      code: ENG_REFERENCE_ID_INVALID,
      severity: 'error',
      path,
      message: `reference "${reference.id}" is not a valid ${reference.system} identifier`,
    },
  ];
}

export function checkEngFindingSemantics(
  findings: readonly EngFinding[],
): Finding[] {
  const result: Finding[] = [];
  const ids = new Set<string>();
  for (const finding of findings) {
    const path = `findings/${finding.id}`;
    if (ids.has(finding.id)) {
      result.push({
        code: ENG_FINDING_ID_DUPLICATE,
        severity: 'error',
        path,
        message: `finding id "${finding.id}" is used more than once`,
      });
    }
    ids.add(finding.id);
    if (finding.status === 'resolved' && finding.resolution === undefined) {
      result.push({
        code: ENG_RESOLUTION_MISSING,
        severity: 'error',
        path,
        message: 'status "resolved" requires a "resolution"',
      });
    }
    if (
      ENG_DISPOSITION_STATUSES.includes(finding.status) &&
      finding.disposition_rationale === undefined
    ) {
      result.push({
        code: ENG_STATUS_RATIONALE_MISSING,
        severity: 'error',
        path,
        message: `status "${finding.status}" requires a "disposition_rationale"`,
      });
    }
    if (
      finding.verification?.state === 'reproduced' &&
      (finding.verification.evidence === undefined ||
        finding.verification.evidence.length === 0)
    ) {
      result.push({
        code: ENG_VERIFICATION_EVIDENCE_MISSING,
        severity: 'error',
        path: `${path}/verification`,
        message:
          'verification state "reproduced" requires verification evidence',
      });
    }
    for (const [index, reference] of (finding.references ?? []).entries()) {
      result.push(
        ...checkEngReference(reference, `${path}/references/${index}`),
      );
    }
  }
  return result;
}

export function checkEngFindingCommits(
  findings: readonly EngFinding[],
  probe: EvidenceProbe,
): Finding[] {
  const result: Finding[] = [];
  for (const finding of findings) {
    if (finding.introduced_in !== undefined) {
      result.push(
        ...checkEngCommit(
          finding.introduced_in,
          `findings/${finding.id}/introduced_in`,
          probe,
        ),
      );
    }
    if (finding.verification?.evidence !== undefined) {
      result.push(
        ...checkEvidenceGroups(
          [
            {
              containerLabel: 'findings',
              entityId: `${finding.id}/verification`,
              evidence: finding.verification.evidence,
            },
          ],
          probe,
        ),
      );
    }
  }
  return result;
}

export function engFindingEvidenceCheck(
  id: string,
  select: (payload: unknown) => readonly EngFinding[],
): ContentCheck {
  return {
    id,
    check: (payload, context) =>
      checkEvidenceGroups(
        select(payload).map((finding) => ({
          containerLabel: 'findings',
          entityId: finding.id,
          evidence: finding.evidence,
        })),
        createEvidenceProbe(context.workspaceRoot),
      ),
  };
}

export function engFindingGateCheck(
  id: string,
  select: (payload: unknown) => readonly EngFinding[],
): ContentCheck {
  return {
    id,
    check: (payload, context) => {
      const findings = select(payload);
      return [
        ...checkEngFindingSemantics(findings),
        ...checkEngFindingCommits(
          findings,
          createEvidenceProbe(context.workspaceRoot),
        ),
      ];
    },
  };
}

export function engSubjectCheck(
  id: string,
  select: (payload: unknown) => EngSubject,
): ContentCheck {
  return {
    id,
    check: (payload, context) =>
      checkEngCommit(
        select(payload).commit,
        'subject/commit',
        createEvidenceProbe(context.workspaceRoot),
      ),
  };
}

export function engRecordsCheck(
  id: string,
  label: string,
  select: (payload: unknown) => readonly EngEvidenceRecord[],
): ContentCheck {
  return {
    id,
    check: (payload, context) =>
      checkEvidenceGroups(
        select(payload).map((record, index) => ({
          containerLabel: label,
          entityId: record.id ?? String(index),
          evidence: record.evidence ?? [],
        })),
        createEvidenceProbe(context.workspaceRoot),
      ),
  };
}
