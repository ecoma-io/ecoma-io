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
import { checkEvidenceAt } from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, Finding } from '../types';

export type SecurityFindingCategory =
  | 'injection'
  | 'authn'
  | 'authz'
  | 'crypto'
  | 'secrets'
  | 'supply-chain'
  | 'config'
  | 'xss'
  | 'ssrf'
  | 'deserialization'
  | 'privacy'
  | 'other';

export const SECURITY_FINDING_CATEGORIES: readonly SecurityFindingCategory[] = [
  'injection',
  'authn',
  'authz',
  'crypto',
  'secrets',
  'supply-chain',
  'config',
  'xss',
  'ssrf',
  'deserialization',
  'privacy',
  'other',
];

export type AttackSurfaceExposure = 'public' | 'authenticated' | 'internal';

export interface AttackSurfaceEntry {
  readonly id: string;
  readonly entrypoint: string;
  readonly exposure: AttackSurfaceExposure;
  readonly evidence: readonly EvidenceRef[];
}

export interface TrustBoundary {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly crosses: readonly string[];
  readonly evidence: readonly EvidenceRef[];
}

export type ThreatCategory =
  | 'spoofing'
  | 'tampering'
  | 'repudiation'
  | 'info-disclosure'
  | 'dos'
  | 'elevation'
  | 'other';

export type ThreatStatus = 'mitigated' | 'accepted' | 'open';

export interface ThreatRecord {
  readonly id: string;
  readonly category: ThreatCategory;
  readonly statement: string;
  readonly boundary_ids: readonly string[];
  readonly status: ThreatStatus;
  readonly finding_ids?: readonly string[];
}

export interface SecurityCoverage {
  readonly assessed: readonly string[];
  readonly not_assessed: readonly string[];
  readonly tools: readonly EngSource[];
}

export interface CvssVector {
  readonly version: '4.0' | '3.1';
  readonly vector: string;
  readonly base_score?: number;
}

export interface Exploitability {
  readonly state: 'none' | 'theoretical' | 'demonstrated';
  readonly detail?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface SecurityFinding extends EngFinding {
  readonly cwe?: string;
  readonly cvss?: CvssVector;
  readonly exploitability?: Exploitability;
  readonly asvs_refs?: readonly string[];
}

export interface ThreatAnalysis {
  readonly method: 'stride' | 'linddun' | 'custom';
  readonly threats: readonly ThreatRecord[];
}

export interface SecurityReportPayload extends EngEnvelope {
  readonly kind: 'security';
  readonly attack_surface?: readonly AttackSurfaceEntry[];
  readonly trust_boundaries?: readonly TrustBoundary[];
  readonly threat_analysis?: ThreatAnalysis;
  readonly coverage: SecurityCoverage;
  readonly findings: readonly SecurityFinding[];
}

export const ENG_SECURITY_BOUNDARY_UNKNOWN = 'VA-ENG-SECURITY-BOUNDARY-UNKNOWN';
export const ENG_SECURITY_THREAT_FINDING_UNKNOWN =
  'VA-ENG-SECURITY-THREAT-FINDING-UNKNOWN';
export const ENG_SECURITY_EXPLOIT_EVIDENCE_MISSING =
  'VA-ENG-SECURITY-EXPLOIT-EVIDENCE-MISSING';
export const ENG_SECURITY_CVSS_MISMATCH = 'VA-ENG-SECURITY-CVSS-MISMATCH';

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const CWE_PATTERN = '^CWE-[0-9]+$';
const ASVS_REF_PATTERN = '^v[0-9]+\\.[0-9]+\\.[0-9]+-[0-9]+\\.[0-9]+\\.[0-9]+$';
const CVSS_VECTOR_PATTERN = '^CVSS:(4\\.0|3\\.1)/[A-Za-z0-9:/_.+-]+$';

const ATTACK_SURFACE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
    entrypoint: { type: 'string', minLength: 1, maxLength: 500 },
    exposure: {
      type: 'string',
      enum: ['public', 'authenticated', 'internal'],
    },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['id', 'entrypoint', 'exposure', 'evidence'],
  additionalProperties: false,
};

const TRUST_BOUNDARY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
    name: { type: 'string', minLength: 1, maxLength: 200 },
    description: { type: 'string', minLength: 1, maxLength: 2000 },
    crosses: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 200 },
      uniqueItems: true,
    },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['id', 'name', 'description', 'crosses', 'evidence'],
  additionalProperties: false,
};

const THREAT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
    category: {
      type: 'string',
      enum: [
        'spoofing',
        'tampering',
        'repudiation',
        'info-disclosure',
        'dos',
        'elevation',
        'other',
      ],
    },
    statement: { type: 'string', minLength: 1, maxLength: 2000 },
    boundary_ids: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
      uniqueItems: true,
    },
    status: { type: 'string', enum: ['mitigated', 'accepted', 'open'] },
    finding_ids: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ID_PATTERN, maxLength: 64 },
      uniqueItems: true,
    },
  },
  required: ['id', 'category', 'statement', 'boundary_ids', 'status'],
  additionalProperties: false,
};

const THREAT_ANALYSIS_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    method: { type: 'string', enum: ['stride', 'linddun', 'custom'] },
    threats: { type: 'array', minItems: 1, items: THREAT_SCHEMA },
  },
  required: ['method', 'threats'],
  additionalProperties: false,
};

const COVERAGE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    assessed: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 2000 },
    },
    not_assessed: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 2000 },
    },
    tools: { type: 'array', minItems: 1, items: ENG_SOURCE_SCHEMA },
  },
  required: ['assessed', 'not_assessed', 'tools'],
  additionalProperties: false,
};

const BASE_FINDING_SCHEMA = engFindingSchema(SECURITY_FINDING_CATEGORIES);

const SECURITY_FINDING_SCHEMA: SchemaObject = {
  ...BASE_FINDING_SCHEMA,
  properties: {
    ...(BASE_FINDING_SCHEMA.properties as Record<string, SchemaObject>),
    cwe: { type: 'string', pattern: CWE_PATTERN },
    cvss: {
      type: 'object',
      properties: {
        version: { type: 'string', enum: ['4.0', '3.1'] },
        vector: { type: 'string', pattern: CVSS_VECTOR_PATTERN },
        base_score: { type: 'number', minimum: 0, maximum: 10 },
      },
      required: ['version', 'vector'],
      additionalProperties: false,
    },
    exploitability: {
      type: 'object',
      properties: {
        state: {
          type: 'string',
          enum: ['none', 'theoretical', 'demonstrated'],
        },
        detail: { type: 'string', minLength: 1, maxLength: 4000 },
        evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
      },
      required: ['state'],
      additionalProperties: false,
    },
    asvs_refs: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ASVS_REF_PATTERN },
      uniqueItems: true,
    },
  },
};

export const SECURITY_PAYLOAD_SCHEMA: SchemaObject = engPayloadSchema(
  'security',
  { type: 'array', items: SECURITY_FINDING_SCHEMA },
  {
    attack_surface: { type: 'array', items: ATTACK_SURFACE_SCHEMA },
    trust_boundaries: { type: 'array', items: TRUST_BOUNDARY_SCHEMA },
    threat_analysis: THREAT_ANALYSIS_SCHEMA,
    coverage: COVERAGE_SCHEMA,
  },
  ['coverage'],
);

const validateSecurityPayload = ajv.compile<SecurityReportPayload>(
  SECURITY_PAYLOAD_SCHEMA,
);

export function parseSecurityReportPayload(
  value: unknown,
): SecurityReportPayload {
  if (!validateSecurityPayload(value)) {
    throw new ArtifactError(
      `security-report payload does not match its schema: ${formatAjvErrors(validateSecurityPayload.errors)}`,
    );
  }
  return value;
}

function checkSecuritySemantics(payload: SecurityReportPayload): Finding[] {
  const findings: Finding[] = [];
  const findingIds = new Set(payload.findings.map((entry) => entry.id));
  const boundaryIds = new Set(
    (payload.trust_boundaries ?? []).map((entry) => entry.id),
  );
  for (const threat of payload.threat_analysis?.threats ?? []) {
    for (const boundaryId of threat.boundary_ids) {
      if (!boundaryIds.has(boundaryId)) {
        findings.push({
          code: ENG_SECURITY_BOUNDARY_UNKNOWN,
          severity: 'error',
          path: `threat-analysis/threats/${threat.id}/boundary_ids`,
          message: `threat "${threat.id}" references unknown trust boundary "${boundaryId}"`,
        });
      }
    }
    for (const findingId of threat.finding_ids ?? []) {
      if (!findingIds.has(findingId)) {
        findings.push({
          code: ENG_SECURITY_THREAT_FINDING_UNKNOWN,
          severity: 'error',
          path: `threat-analysis/threats/${threat.id}/finding_ids`,
          message: `threat "${threat.id}" references unknown finding "${findingId}"`,
        });
      }
    }
  }
  for (const finding of payload.findings) {
    if (
      finding.exploitability?.state === 'demonstrated' &&
      (finding.exploitability.evidence === undefined ||
        finding.exploitability.evidence.length === 0)
    ) {
      findings.push({
        code: ENG_SECURITY_EXPLOIT_EVIDENCE_MISSING,
        severity: 'error',
        path: `findings/${finding.id}/exploitability`,
        message:
          'exploitability state "demonstrated" requires exploitability evidence',
      });
    }
    if (
      finding.cvss !== undefined &&
      !finding.cvss.vector.startsWith(`CVSS:${finding.cvss.version}/`)
    ) {
      findings.push({
        code: ENG_SECURITY_CVSS_MISMATCH,
        severity: 'error',
        path: `findings/${finding.id}/cvss/vector`,
        message: `cvss vector does not start with "CVSS:${finding.cvss.version}/"`,
      });
    }
  }
  return findings;
}

function checkExploitabilityEvidence(
  payload: SecurityReportPayload,
  workspaceRoot: string,
): Finding[] {
  const probe = createEvidenceProbe(workspaceRoot);
  const findings: Finding[] = [];
  for (const finding of payload.findings) {
    for (const [index, evidence] of (
      finding.exploitability?.evidence ?? []
    ).entries()) {
      findings.push(
        ...checkEvidenceAt(
          `findings/${finding.id}/exploitability/evidence/${index}`,
          evidence,
          probe,
        ),
      );
    }
  }
  return findings;
}

export const securityReportArtifactType: ArtifactTypeEntry = defineArtifactType(
  {
    typeId: 'security-report',
    payloadSchema: SECURITY_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [
      engFindingEvidenceCheck(
        'finding-evidence',
        (payload) => (payload as SecurityReportPayload).findings,
      ),
      engFindingGateCheck(
        'finding-semantics',
        (payload) => (payload as SecurityReportPayload).findings,
      ),
      engSubjectCheck(
        'subject-commit',
        (payload) => (payload as SecurityReportPayload).subject,
      ),
      engRecordsCheck(
        'attack-surface-evidence',
        'attack-surface',
        (payload) => (payload as SecurityReportPayload).attack_surface ?? [],
      ),
      engRecordsCheck(
        'trust-boundary-evidence',
        'trust-boundaries',
        (payload) => (payload as SecurityReportPayload).trust_boundaries ?? [],
      ),
      {
        id: 'security-semantics',
        check: (payload) =>
          checkSecuritySemantics(payload as SecurityReportPayload),
      },
      {
        id: 'exploitability-evidence',
        check: (payload, context) =>
          checkExploitabilityEvidence(
            payload as SecurityReportPayload,
            context.workspaceRoot,
          ),
      },
    ],
    fixtures: [
      {
        kind: 'security',
        title: 'Visual artifacts security review',
        summary:
          'Security posture of the standalone artifact pipeline: one residual configuration risk and one coverage gap, both reproducible from repository files.',
        subject: {
          commit:
            '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3',
          scope: 'tools/cli/visual-artifacts',
          projects: ['visual-artifacts-cli'],
        },
        attack_surface: [
          {
            id: 'inline-build-source',
            entrypoint: 'visual-artifacts build --source-type inline',
            exposure: 'internal',
            evidence: [
              {
                kind: 'file',
                ref: 'tools/cli/visual-artifacts/src/commands/build.ts',
                path: 'tools/cli/visual-artifacts/src/commands/build.ts',
                line: 1,
              },
            ],
          },
        ],
        trust_boundaries: [
          {
            id: 'workspace-browser',
            name: 'Workspace filesystem to artifact consumer browser',
            description:
              'Artifacts are static files opened in a browser outside the workspace trust domain.',
            crosses: ['visual-artifacts-cli', 'artifact-consumer'],
            evidence: [
              {
                kind: 'file',
                ref: 'tools/cli/visual-artifacts/src/domain/html.ts',
                path: 'tools/cli/visual-artifacts/src/domain/html.ts',
                line: 1,
              },
            ],
          },
        ],
        threat_analysis: {
          method: 'stride',
          threats: [
            {
              id: 'tampered-artifact-content',
              category: 'tampering',
              statement:
                'A crafted payload could smuggle executable content into a standalone artifact.',
              boundary_ids: ['workspace-browser'],
              status: 'mitigated',
              finding_ids: ['csp-inline-script-model'],
            },
          ],
        },
        coverage: {
          assessed: [
            'repository-owned OpenGrep rules over .opengrep/rules',
            'trivy secret scan on the pre-push path',
          ],
          not_assessed: [
            'runtime isolation of rendered artifacts in consumer browsers',
          ],
          tools: [
            {
              tool: 'opengrep',
              version: '2.1.0',
              command: 'opengrep scan --config .opengrep/rules',
            },
            {
              tool: 'trivy',
              version: '0.77.0',
              command: 'trivy fs --scanners secret',
            },
          ],
        },
        findings: [
          {
            id: 'csp-inline-script-model',
            title:
              'Standalone artifacts allow inline scripts as their only script model',
            category: 'config',
            severity: 'info',
            status: 'confirmed',
            confidence: 'high',
            summary:
              'The canonical CSP permits inline scripts, so standalone artifacts depend on the sink validator instead of runtime isolation.',
            impact:
              'A sink pattern missing from the validator denylist would execute inside the artifact origin.',
            evidence: [
              {
                kind: 'file',
                ref: 'tools/cli/visual-artifacts/src/domain/html.ts',
                path: 'tools/cli/visual-artifacts/src/domain/html.ts',
                line: 1,
                detail:
                  'The canonical CSP allows inline scripts and data images only.',
              },
            ],
            exploitability: {
              state: 'theoretical',
              detail:
                'No sink bypass is known; the denylist and the restricted element scan are the compensating control.',
            },
            references: [{ system: 'owasp-top10', id: 'A03:2021' }],
            tags: ['csp', 'standalone-html'],
          },
          {
            id: 'opengrep-rule-coverage',
            title: 'OpenGrep rules cover four patterns only',
            category: 'other',
            severity: 'low',
            status: 'open',
            confidence: 'high',
            summary:
              'The repository-owned rule set encodes four rules, so language-specific injection and crypto patterns are not yet covered by this layer.',
            evidence: [
              {
                kind: 'file',
                ref: '.opengrep/project.json',
                path: '.opengrep/project.json',
                line: 1,
                detail: 'Rule inventory is described in the project metadata.',
              },
            ],
            remediation: {
              summary:
                'Extend .opengrep/rules with fixture-tested rules for the highest-risk languages.',
              effort: 'medium',
            },
            source: {
              tool: 'opengrep',
              version: '2.1.0',
              command: 'opengrep scan --config .opengrep/rules',
            },
            tags: ['static-analysis'],
          },
        ],
        sections: [
          {
            id: 'method',
            title: 'Method',
            paragraphs: [
              'Findings were derived from repository configuration and code, not from a fresh scanner run; scanner-derived findings must cite the saved report artifact.',
            ],
          },
        ],
        limitations: [
          'No dynamic testing of rendered artifacts was performed for this review.',
        ],
      },
    ],
  },
);
