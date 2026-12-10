import type { SchemaObject } from 'ajv/dist/types';

import type { EvidenceRef } from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import {
  engFindingEvidenceCheck,
  engFindingGateCheck,
  engFindingSchema,
  engPayloadSchema,
  engRecordsCheck,
  engSubjectCheck,
  checkEngCommit,
  ENG_EVIDENCE_SCHEMA,
  type EngEnvelope,
  type EngFinding,
} from '../engineering-report';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, Finding } from '../types';

export type AuditFrameworkId = 'asvs' | 'soc2' | 'iso27001' | 'custom';

export type AuditControlStatus =
  'satisfied' | 'partial' | 'violated' | 'not-applicable' | 'not-assessed';

export interface AuditFramework {
  readonly id: AuditFrameworkId;
  readonly version: string;
  readonly source_ref?: string;
}

export interface ControlAssessment {
  readonly id: string;
  readonly title: string;
  readonly level?: 1 | 2 | 3;
  readonly status: AuditControlStatus;
  readonly criteria?: string;
  readonly evidence?: readonly EvidenceRef[];
  readonly finding_ids?: readonly string[];
  readonly exception_id?: string;
}

export interface AuditException {
  readonly id: string;
  readonly rationale: string;
  readonly approved_by?: string;
  readonly expires_commit?: string;
}

export interface AuditHistoryEntry {
  readonly artifact_path: string;
  readonly artifact_sha256?: string;
  readonly commit?: string;
}

export type AuditFindingCategory =
  | 'change-management'
  | 'access-control'
  | 'data-protection'
  | 'build-integrity'
  | 'documentation'
  | 'other';

export const AUDIT_FINDING_CATEGORIES: readonly AuditFindingCategory[] = [
  'change-management',
  'access-control',
  'data-protection',
  'build-integrity',
  'documentation',
  'other',
];

export interface AuditReportPayload extends EngEnvelope {
  readonly kind: 'audit';
  readonly framework: AuditFramework;
  readonly controls: readonly ControlAssessment[];
  readonly exceptions?: readonly AuditException[];
  readonly history?: readonly AuditHistoryEntry[];
  readonly supersedes?: string;
  readonly findings: readonly AuditFinding[];
}

export type AuditFinding = EngFinding;

export const ENG_AUDIT_CONTROL_EVIDENCE_MISSING =
  'VA-ENG-AUDIT-CONTROL-EVIDENCE-MISSING';
export const ENG_AUDIT_CONTROL_EVIDENCE_FORBIDDEN =
  'VA-ENG-AUDIT-CONTROL-EVIDENCE-FORBIDDEN';
export const ENG_AUDIT_CONTROL_FINDING_UNKNOWN =
  'VA-ENG-AUDIT-CONTROL-FINDING-UNKNOWN';
export const ENG_AUDIT_CONTROL_EXCEPTION_UNKNOWN =
  'VA-ENG-AUDIT-CONTROL-EXCEPTION-UNKNOWN';
export const ENG_AUDIT_CONTROL_ID_INVALID = 'VA-ENG-AUDIT-CONTROL-ID-INVALID';
export const ENG_AUDIT_EXCEPTION_RATIONALE_MISSING =
  'VA-ENG-AUDIT-EXCEPTION-RATIONALE-MISSING';
export const ENG_AUDIT_HISTORY_REF_MISSING = 'VA-ENG-AUDIT-HISTORY-REF-MISSING';
export const ENG_AUDIT_SUPERSEDES_MISSING = 'VA-ENG-AUDIT-SUPERSEDES-MISSING';

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const ASVS_ID_PATTERN = '^v[0-9]+\\.[0-9]+\\.[0-9]+-[0-9]+\\.[0-9]+\\.[0-9]+$';

const FRAMEWORK_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', enum: ['asvs', 'soc2', 'iso27001', 'custom'] },
    version: { type: 'string', minLength: 1, maxLength: 60 },
    source_ref: { type: 'string', minLength: 1, maxLength: 300 },
  },
  required: ['id', 'version'],
  additionalProperties: false,
};

const CONTROL_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 64 },
    title: { type: 'string', minLength: 1, maxLength: 300 },
    level: { type: 'integer', enum: [1, 2, 3] },
    status: {
      type: 'string',
      enum: [
        'satisfied',
        'partial',
        'violated',
        'not-applicable',
        'not-assessed',
      ],
    },
    criteria: { type: 'string', minLength: 1, maxLength: 4000 },
    evidence: { type: 'array', items: ENG_EVIDENCE_SCHEMA },
    finding_ids: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
      uniqueItems: true,
    },
    exception_id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
  },
  required: ['id', 'title', 'status'],
  additionalProperties: false,
};

const EXCEPTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
    rationale: { type: 'string', minLength: 1, maxLength: 4000 },
    approved_by: { type: 'string', minLength: 1, maxLength: 120 },
    expires_commit: { type: 'string', pattern: '^[0-9a-f]{7,64}$' },
  },
  required: ['id', 'rationale'],
  additionalProperties: false,
};

const HISTORY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    artifact_path: { type: 'string', minLength: 1, maxLength: 300 },
    artifact_sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    commit: { type: 'string', pattern: '^[0-9a-f]{7,64}$' },
  },
  required: ['artifact_path'],
  additionalProperties: false,
};

const BASE_FINDING_SCHEMA = engFindingSchema(AUDIT_FINDING_CATEGORIES);

export const AUDIT_PAYLOAD_SCHEMA: SchemaObject = engPayloadSchema(
  'audit',
  { type: 'array', items: BASE_FINDING_SCHEMA },
  {
    framework: FRAMEWORK_SCHEMA,
    controls: { type: 'array', minItems: 1, items: CONTROL_SCHEMA },
    exceptions: { type: 'array', items: EXCEPTION_SCHEMA },
    history: { type: 'array', items: HISTORY_SCHEMA },
    supersedes: { type: 'string', minLength: 1, maxLength: 300 },
  },
  ['framework', 'controls'],
);

const validateAuditPayload =
  ajv.compile<AuditReportPayload>(AUDIT_PAYLOAD_SCHEMA);

export function parseAuditReportPayload(value: unknown): AuditReportPayload {
  if (!validateAuditPayload(value)) {
    throw new ArtifactError(
      `audit-report payload does not match its schema: ${formatAjvErrors(validateAuditPayload.errors)}`,
    );
  }
  return value;
}

const CONTROL_STATUSES_REQUIRING_EVIDENCE: readonly AuditControlStatus[] = [
  'satisfied',
  'partial',
  'violated',
];

function checkAuditSemantics(
  payload: AuditReportPayload,
  workspaceRoot: string,
): Finding[] {
  const probe = createEvidenceProbe(workspaceRoot);
  const findings: Finding[] = [];
  const findingIds = new Set(payload.findings.map((entry) => entry.id));
  const exceptionIds = new Set(
    (payload.exceptions ?? []).map((entry) => entry.id),
  );
  const asvsFramework = payload.framework.id === 'asvs';
  for (const [index, control] of payload.controls.entries()) {
    const path = `controls/${control.id}`;
    const evidence = control.evidence ?? [];
    if (
      CONTROL_STATUSES_REQUIRING_EVIDENCE.includes(control.status) &&
      evidence.length === 0
    ) {
      findings.push({
        code: ENG_AUDIT_CONTROL_EVIDENCE_MISSING,
        severity: 'error',
        path,
        message: `control "${control.id}" status "${control.status}" requires evidence`,
      });
    }
    if (control.status === 'not-assessed' && evidence.length > 0) {
      findings.push({
        code: ENG_AUDIT_CONTROL_EVIDENCE_FORBIDDEN,
        severity: 'error',
        path,
        message: `control "${control.id}" status "not-assessed" must not carry evidence`,
      });
    }
    if (asvsFramework && !new RegExp(ASVS_ID_PATTERN).test(control.id)) {
      findings.push({
        code: ENG_AUDIT_CONTROL_ID_INVALID,
        severity: 'error',
        path: `controls/${index}/id`,
        message: `control id "${control.id}" is not an ASVS requirement reference of the form v<version>-<id>`,
      });
    }
    for (const findingId of control.finding_ids ?? []) {
      if (!findingIds.has(findingId)) {
        findings.push({
          code: ENG_AUDIT_CONTROL_FINDING_UNKNOWN,
          severity: 'error',
          path: `${path}/finding_ids`,
          message: `control "${control.id}" references unknown finding "${findingId}"`,
        });
      }
    }
    if (
      control.exception_id !== undefined &&
      !exceptionIds.has(control.exception_id)
    ) {
      findings.push({
        code: ENG_AUDIT_CONTROL_EXCEPTION_UNKNOWN,
        severity: 'error',
        path: `${path}/exception_id`,
        message: `control "${control.id}" references unknown exception "${control.exception_id}"`,
      });
    }
  }
  for (const exception of payload.exceptions ?? []) {
    if (exception.rationale.trim() === '') {
      findings.push({
        code: ENG_AUDIT_EXCEPTION_RATIONALE_MISSING,
        severity: 'error',
        path: `exceptions/${exception.id}`,
        message: `exception "${exception.id}" requires a non-empty rationale`,
      });
    }
    if (exception.expires_commit !== undefined) {
      findings.push(
        ...checkEngCommit(
          exception.expires_commit,
          `exceptions/${exception.id}/expires_commit`,
          probe,
        ),
      );
    }
  }
  for (const [index, entry] of (payload.history ?? []).entries()) {
    const path = `history/${index}`;
    if (entry.artifact_sha256 === undefined && entry.commit === undefined) {
      findings.push({
        code: ENG_AUDIT_HISTORY_REF_MISSING,
        severity: 'error',
        path,
        message:
          'history entry requires an artifact_sha256 or a commit to pin its provenance',
      });
    }
    if (!probe.fileExists(entry.artifact_path)) {
      findings.push({
        code: ENG_AUDIT_HISTORY_REF_MISSING,
        severity: 'error',
        path: `${path}/artifact_path`,
        message: `history artifact "${entry.artifact_path}" does not exist under the workspace root`,
      });
    }
    if (entry.commit !== undefined) {
      findings.push(...checkEngCommit(entry.commit, `${path}/commit`, probe));
    }
  }
  if (
    payload.supersedes !== undefined &&
    !probe.fileExists(payload.supersedes)
  ) {
    findings.push({
      code: ENG_AUDIT_SUPERSEDES_MISSING,
      severity: 'error',
      path: 'supersedes',
      message: `superseded artifact "${payload.supersedes}" does not exist under the workspace root`,
    });
  }
  return findings;
}

export const auditReportArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'audit-report',
  payloadSchema: AUDIT_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  contentChecks: [
    engFindingEvidenceCheck(
      'finding-evidence',
      (payload) => (payload as AuditReportPayload).findings,
    ),
    engFindingGateCheck(
      'finding-semantics',
      (payload) => (payload as AuditReportPayload).findings,
    ),
    engSubjectCheck(
      'subject-commit',
      (payload) => (payload as AuditReportPayload).subject,
    ),
    engRecordsCheck(
      'control-evidence',
      'controls',
      (payload) => (payload as AuditReportPayload).controls,
    ),
    {
      id: 'audit-semantics',
      check: (payload, context) =>
        checkAuditSemantics(
          payload as AuditReportPayload,
          context.workspaceRoot,
        ),
    },
  ],
  fixtures: [
    {
      kind: 'audit',
      title: 'Artifact pipeline security baseline audit',
      summary:
        'ASVS-scoped assessment of the visual artifacts pipeline: two controls satisfied with repository evidence, one partial, one not assessed.',
      subject: {
        commit:
          '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3',
        scope: 'tools/cli/visual-artifacts',
        projects: ['visual-artifacts-cli'],
      },
      framework: { id: 'asvs', version: 'v5.0.0' },
      controls: [
        {
          id: 'v5.0.0-1.2.1',
          title: 'Output encoding is centralized and escaped by default',
          level: 2,
          status: 'satisfied',
          criteria:
            'Untrusted values are encoded through a single escape boundary before entering HTML.',
          evidence: [
            {
              kind: 'file',
              ref: 'tools/cli/visual-artifacts/src/domain/html.ts',
              path: 'tools/cli/visual-artifacts/src/domain/html.ts',
              line: 4,
              detail:
                'escapeHtmlText and escapeHtmlAttr are the only encoding boundary.',
            },
          ],
        },
        {
          id: 'v5.0.0-14.1.3',
          title: 'Build and scan tools are pinned',
          level: 1,
          status: 'partial',
          criteria:
            'Security tooling versions are pinned and reviewable in one place.',
          evidence: [
            {
              kind: 'file',
              ref: 'toolchain.yaml',
              path: 'toolchain.yaml',
              line: 1,
              detail:
                'Pinned versions for opengrep, trivy, osv-scanner and gitleaks.',
            },
          ],
          finding_ids: ['toolchain-pinning-gaps'],
        },
        {
          id: 'v5.0.0-8.1.4',
          title: 'Secret scanning on commit paths',
          level: 1,
          status: 'satisfied',
          evidence: [
            {
              kind: 'command',
              ref: 'devtools format --check --all && gitleaks dir --no-banner',
              detail: 'Pre-push hook wiring runs gitleaks before every push.',
            },
            {
              kind: 'file',
              ref: 'toolchain.yaml',
              path: 'toolchain.yaml',
              line: 1,
            },
          ],
        },
        {
          id: 'v5.0.0-12.1.1',
          title: 'Secure source supply chain for runtime dependencies',
          level: 2,
          status: 'not-assessed',
        },
      ],
      exceptions: [
        {
          id: 'toolchain-review-window',
          rationale:
            'Two pinned tools received minor updates without a fresh review; the gap is accepted until the next toolchain review.',
          approved_by: 'platform-team',
          expires_commit:
            '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3',
        },
      ],
      findings: [
        {
          id: 'toolchain-pinning-gaps',
          title: 'Pinned toolchain lacks provenance records for updates',
          category: 'change-management',
          severity: 'medium',
          status: 'open',
          confidence: 'medium',
          summary:
            'Tool versions are pinned, but the pin file records no source of truth for when and why each version was reviewed.',
          impact:
            'A compromised or broken tool update would be hard to detect after the fact.',
          evidence: [
            {
              kind: 'file',
              ref: 'toolchain.yaml',
              path: 'toolchain.yaml',
              line: 1,
              detail: 'Version pins without review metadata.',
            },
          ],
          remediation: {
            summary:
              'Record the review commit for every pinned tool next to its version.',
            effort: 'small',
          },
          tags: ['supply-chain'],
        },
      ],
      sections: [
        {
          id: 'method',
          title: 'Method',
          paragraphs: [
            'Controls were assessed against the repository state at the pinned commit; command evidence describes recorded invocations, not fresh runs.',
          ],
        },
      ],
      limitations: [
        'Requirement texts are paraphrased; the authoritative wording lives in the framework source.',
      ],
    },
  ],
});
