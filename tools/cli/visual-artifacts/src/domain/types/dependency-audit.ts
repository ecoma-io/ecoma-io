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
  ENG_SEVERITIES,
  type EngEnvelope,
  type EngFinding,
  type EngSeverity,
} from '../engineering-report';
import { ArtifactError } from '../errors';
import type { EvidenceRef } from '../evidence';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, Finding } from '../types';

export type DependencyEcosystem = 'pnpm' | 'go' | 'cargo';

export type DependencyFindingCategory =
  | 'vulnerability'
  | 'license'
  | 'outdated'
  | 'supply-chain'
  | 'integrity'
  | 'other';

export const DEPENDENCY_FINDING_CATEGORIES: readonly DependencyFindingCategory[] =
  [
    'vulnerability',
    'license',
    'outdated',
    'supply-chain',
    'integrity',
    'other',
  ];

export interface InventoryLockfile {
  readonly path: string;
  readonly ecosystem: DependencyEcosystem;
  readonly sha256?: string;
}

export interface DependencyInventory {
  readonly lockfiles: readonly InventoryLockfile[];
  readonly counts: Readonly<Record<string, number>>;
  readonly direct?: readonly {
    readonly name: string;
    readonly version: string;
    readonly ecosystem: DependencyEcosystem;
  }[];
}

export type DependencyAnalysisState =
  | 'exploitable'
  | 'in-triage'
  | 'false-positive'
  | 'not-affected'
  | 'not-set'
  | 'resolved';

export type DependencyReachability = 'reachable' | 'unreachable' | 'unknown';

export interface DependencyVulnerability {
  readonly advisory_id: string;
  readonly package: string;
  readonly installed_version: string;
  readonly fixed_in?: string;
  readonly severity: EngSeverity;
  readonly severity_source: 'advisory-cvss' | 'tool' | 'manual';
  readonly cvss?: {
    readonly vector: string;
    readonly base_score?: number;
  };
  readonly analysis_state: DependencyAnalysisState;
  readonly reachability: DependencyReachability;
  readonly rationale?: string;
  readonly evidence: readonly EvidenceRef[];
}

export interface LicenseAssessment {
  readonly package: string;
  readonly license: string;
  readonly policy: 'allowed' | 'review' | 'forbidden';
  readonly rationale?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface OutdatedComponent {
  readonly package: string;
  readonly current: string;
  readonly latest: string;
  readonly upgrade_type: 'major' | 'minor' | 'patch';
}

export interface SupplyChainCheck {
  readonly check: string;
  readonly status: 'pass' | 'fail' | 'unknown';
  readonly risk: EngSeverity;
  readonly detail?: string;
  readonly evidence?: readonly EvidenceRef[];
}

export interface UpgradeRecommendation {
  readonly package: string;
  readonly from: string;
  readonly to: string;
  readonly rationale: string;
  readonly addresses?: readonly string[];
  readonly blocking_findings?: readonly string[];
}

export interface DependencyAuditPayload extends EngEnvelope {
  readonly kind: 'dependency';
  readonly inventory: DependencyInventory;
  readonly vulnerabilities?: readonly DependencyVulnerability[];
  readonly licenses?: readonly LicenseAssessment[];
  readonly outdated?: readonly OutdatedComponent[];
  readonly supply_chain?: readonly SupplyChainCheck[];
  readonly upgrade_plan?: readonly UpgradeRecommendation[];
  readonly findings: readonly DependencyFinding[];
}

export type DependencyFinding = EngFinding;

export const ENG_DEP_LOCKFILE_MISSING = 'VA-ENG-DEP-LOCKFILE-MISSING';
export const ENG_DEP_LOCKFILE_HASH_MISMATCH =
  'VA-ENG-DEP-LOCKFILE-HASH-MISMATCH';
export const ENG_DEP_REACHABILITY_EVIDENCE_MISSING =
  'VA-ENG-DEP-REACHABILITY-EVIDENCE-MISSING';
export const ENG_DEP_ANALYSIS_RATIONALE_MISSING =
  'VA-ENG-DEP-ANALYSIS-RATIONALE-MISSING';
export const ENG_DEP_LICENSE_RATIONALE_MISSING =
  'VA-ENG-DEP-LICENSE-RATIONALE-MISSING';
export const ENG_DEP_CVSS_MISSING = 'VA-ENG-DEP-CVSS-MISSING';
export const ENG_DEP_FINDING_UNKNOWN = 'VA-ENG-DEP-FINDING-UNKNOWN';

const ADVISORY_ID_PATTERN =
  '^(CVE-[0-9]{4}-[0-9]{4,}|GHSA(-[0-9A-Za-z]{4}){3})$';
const SPDX_PATTERN = '^[A-Za-z0-9.+-]+$';

const LOCKFILE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    ecosystem: { type: 'string', enum: ['pnpm', 'go', 'cargo'] },
    sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
  },
  required: ['path', 'ecosystem'],
  additionalProperties: false,
};

const INVENTORY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    lockfiles: { type: 'array', minItems: 1, items: LOCKFILE_SCHEMA },
    counts: {
      type: 'object',
      minProperties: 1,
      additionalProperties: { type: 'number', minimum: 0 },
    },
    direct: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 200 },
          version: { type: 'string', minLength: 1, maxLength: 60 },
          ecosystem: { type: 'string', enum: ['pnpm', 'go', 'cargo'] },
        },
        required: ['name', 'version', 'ecosystem'],
        additionalProperties: false,
      },
    },
  },
  required: ['lockfiles', 'counts'],
  additionalProperties: false,
};

const VULNERABILITY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    advisory_id: { type: 'string', pattern: ADVISORY_ID_PATTERN },
    package: { type: 'string', minLength: 1, maxLength: 200 },
    installed_version: { type: 'string', minLength: 1, maxLength: 60 },
    fixed_in: { type: 'string', minLength: 1, maxLength: 60 },
    severity: { type: 'string', enum: [...ENG_SEVERITIES] },
    severity_source: {
      type: 'string',
      enum: ['advisory-cvss', 'tool', 'manual'],
    },
    cvss: {
      type: 'object',
      properties: {
        vector: { type: 'string', minLength: 1, maxLength: 200 },
        base_score: { type: 'number', minimum: 0, maximum: 10 },
      },
      required: ['vector'],
      additionalProperties: false,
    },
    analysis_state: {
      type: 'string',
      enum: [
        'exploitable',
        'in-triage',
        'false-positive',
        'not-affected',
        'not-set',
        'resolved',
      ],
    },
    reachability: {
      type: 'string',
      enum: ['reachable', 'unreachable', 'unknown'],
    },
    rationale: { type: 'string', minLength: 1, maxLength: 4000 },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: [
    'advisory_id',
    'package',
    'installed_version',
    'severity',
    'severity_source',
    'analysis_state',
    'reachability',
    'evidence',
  ],
  additionalProperties: false,
};

const LICENSE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    package: { type: 'string', minLength: 1, maxLength: 200 },
    license: { type: 'string', pattern: SPDX_PATTERN, maxLength: 60 },
    policy: { type: 'string', enum: ['allowed', 'review', 'forbidden'] },
    rationale: { type: 'string', minLength: 1, maxLength: 4000 },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['package', 'license', 'policy'],
  additionalProperties: false,
};

const OUTDATED_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    package: { type: 'string', minLength: 1, maxLength: 200 },
    current: { type: 'string', minLength: 1, maxLength: 60 },
    latest: { type: 'string', minLength: 1, maxLength: 60 },
    upgrade_type: { type: 'string', enum: ['major', 'minor', 'patch'] },
  },
  required: ['package', 'current', 'latest', 'upgrade_type'],
  additionalProperties: false,
};

const SUPPLY_CHAIN_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    check: { type: 'string', minLength: 1, maxLength: 120 },
    status: { type: 'string', enum: ['pass', 'fail', 'unknown'] },
    risk: { type: 'string', enum: [...ENG_SEVERITIES] },
    detail: { type: 'string', minLength: 1, maxLength: 2000 },
    evidence: { type: 'array', minItems: 1, items: ENG_EVIDENCE_SCHEMA },
  },
  required: ['check', 'status', 'risk'],
  additionalProperties: false,
};

const UPGRADE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    package: { type: 'string', minLength: 1, maxLength: 200 },
    from: { type: 'string', minLength: 1, maxLength: 60 },
    to: { type: 'string', minLength: 1, maxLength: 60 },
    rationale: { type: 'string', minLength: 1, maxLength: 2000 },
    addresses: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', pattern: ADVISORY_ID_PATTERN },
      uniqueItems: true,
    },
    blocking_findings: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 64 },
      uniqueItems: true,
    },
  },
  required: ['package', 'from', 'to', 'rationale'],
  additionalProperties: false,
};

const BASE_FINDING_SCHEMA = engFindingSchema(DEPENDENCY_FINDING_CATEGORIES);

export const DEPENDENCY_PAYLOAD_SCHEMA: SchemaObject = engPayloadSchema(
  'dependency',
  { type: 'array', items: BASE_FINDING_SCHEMA },
  {
    inventory: INVENTORY_SCHEMA,
    vulnerabilities: { type: 'array', items: VULNERABILITY_SCHEMA },
    licenses: { type: 'array', items: LICENSE_SCHEMA },
    outdated: { type: 'array', items: OUTDATED_SCHEMA },
    supply_chain: { type: 'array', items: SUPPLY_CHAIN_SCHEMA },
    upgrade_plan: { type: 'array', items: UPGRADE_SCHEMA },
  },
  ['inventory'],
);

const validateDependencyPayload = ajv.compile<DependencyAuditPayload>(
  DEPENDENCY_PAYLOAD_SCHEMA,
);

export function parseDependencyAuditPayload(
  value: unknown,
): DependencyAuditPayload {
  if (!validateDependencyPayload(value)) {
    throw new ArtifactError(
      `dependency-audit payload does not match its schema: ${formatAjvErrors(validateDependencyPayload.errors)}`,
    );
  }
  return value;
}

const ANALYSIS_RATIONALE_STATES: readonly DependencyAnalysisState[] = [
  'false-positive',
  'not-affected',
];

function checkDependencySemantics(
  payload: DependencyAuditPayload,
  workspaceRoot: string,
): Finding[] {
  const probe = createEvidenceProbe(workspaceRoot);
  const findings: Finding[] = [];
  const findingIds = new Set(payload.findings.map((entry) => entry.id));
  for (const [index, lockfile] of payload.inventory.lockfiles.entries()) {
    const path = `inventory/lockfiles/${index}`;
    if (!probe.fileExists(lockfile.path)) {
      findings.push({
        code: ENG_DEP_LOCKFILE_MISSING,
        severity: 'error',
        path: `${path}/path`,
        message: `lockfile "${lockfile.path}" does not exist under the workspace root`,
      });
      continue;
    }
    if (lockfile.sha256 !== undefined) {
      const actual = createHash('sha256')
        .update(readFileSync(resolve(workspaceRoot, lockfile.path)))
        .digest('hex');
      if (actual !== lockfile.sha256) {
        findings.push({
          code: ENG_DEP_LOCKFILE_HASH_MISMATCH,
          severity: 'error',
          path: `${path}/sha256`,
          message: `lockfile sha256 ${lockfile.sha256} does not match the file content ${actual}`,
        });
      }
    }
  }
  for (const vulnerability of payload.vulnerabilities ?? []) {
    const path = `vulnerabilities/${vulnerability.advisory_id}`;
    if (
      vulnerability.severity_source === 'advisory-cvss' &&
      vulnerability.cvss === undefined
    ) {
      findings.push({
        code: ENG_DEP_CVSS_MISSING,
        severity: 'error',
        path,
        message: `vulnerability "${vulnerability.advisory_id}" severity_source "advisory-cvss" requires a "cvss" block`,
      });
    }
    if (
      vulnerability.reachability === 'reachable' &&
      !vulnerability.evidence.some(
        (entry) => entry.kind === 'file' || entry.kind === 'artifact',
      )
    ) {
      findings.push({
        code: ENG_DEP_REACHABILITY_EVIDENCE_MISSING,
        severity: 'error',
        path: `${path}/reachability`,
        message:
          'reachability "reachable" requires file or artifact evidence showing the reachable path',
      });
    }
    if (
      ANALYSIS_RATIONALE_STATES.includes(vulnerability.analysis_state) &&
      vulnerability.rationale === undefined
    ) {
      findings.push({
        code: ENG_DEP_ANALYSIS_RATIONALE_MISSING,
        severity: 'error',
        path,
        message: `analysis_state "${vulnerability.analysis_state}" requires a "rationale"`,
      });
    }
  }
  for (const license of payload.licenses ?? []) {
    if (
      license.policy !== 'allowed' &&
      (license.rationale === undefined || license.rationale.trim() === '')
    ) {
      findings.push({
        code: ENG_DEP_LICENSE_RATIONALE_MISSING,
        severity: 'error',
        path: `licenses/${license.package}`,
        message: `license policy "${license.policy}" for "${license.package}" requires a "rationale"`,
      });
    }
  }
  for (const upgrade of payload.upgrade_plan ?? []) {
    for (const findingId of upgrade.blocking_findings ?? []) {
      if (!findingIds.has(findingId)) {
        findings.push({
          code: ENG_DEP_FINDING_UNKNOWN,
          severity: 'error',
          path: `upgrade_plan/${upgrade.package}/blocking_findings`,
          message: `upgrade for "${upgrade.package}" references unknown finding "${findingId}"`,
        });
      }
    }
  }
  return findings;
}

export const dependencyAuditArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'dependency-audit',
    payloadSchema: DEPENDENCY_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [
      engFindingEvidenceCheck(
        'finding-evidence',
        (payload) => (payload as DependencyAuditPayload).findings,
      ),
      engFindingGateCheck(
        'finding-semantics',
        (payload) => (payload as DependencyAuditPayload).findings,
      ),
      engSubjectCheck(
        'subject-commit',
        (payload) => (payload as DependencyAuditPayload).subject,
      ),
      engRecordsCheck(
        'vulnerability-evidence',
        'vulnerabilities',
        (payload) => (payload as DependencyAuditPayload).vulnerabilities ?? [],
      ),
      engRecordsCheck(
        'license-evidence',
        'licenses',
        (payload) => (payload as DependencyAuditPayload).licenses ?? [],
      ),
      engRecordsCheck(
        'supply-chain-evidence',
        'supply-chain',
        (payload) => (payload as DependencyAuditPayload).supply_chain ?? [],
      ),
      {
        id: 'dependency-semantics',
        check: (payload, context) =>
          checkDependencySemantics(
            payload as DependencyAuditPayload,
            context.workspaceRoot,
          ),
      },
    ],
    fixtures: [
      {
        kind: 'dependency',
        title: 'Workspace dependency supply-chain audit',
        summary:
          'Lockfile inventory and supply-chain posture for the pnpm workspace: one open finding about floating dev ranges, with the lockfile and pinned toolchain as compensating controls.',
        subject: {
          commit:
            '5a3836ec06aac5e5171b79cb96a2178be9ecdd65217476bc3f3d2fc37a52e8b3',
          scope: '.',
        },
        inventory: {
          lockfiles: [{ path: 'pnpm-lock.yaml', ecosystem: 'pnpm' }],
          counts: { pnpm: 1945 },
        },
        supply_chain: [
          {
            check: 'Pinned-Dependencies',
            status: 'pass',
            risk: 'medium',
            detail:
              'Security toolchain binaries are version-pinned in toolchain.yaml instead of floating on latest.',
            evidence: [
              {
                kind: 'file',
                ref: 'toolchain.yaml',
                path: 'toolchain.yaml',
                line: 1,
              },
            ],
          },
          {
            check: 'Lockfile-Present',
            status: 'pass',
            risk: 'high',
            detail:
              'The workspace commits pnpm-lock.yaml so installs resolve to reviewed versions.',
            evidence: [
              {
                kind: 'file',
                ref: 'pnpm-lock.yaml',
                path: 'pnpm-lock.yaml',
                line: 1,
              },
            ],
          },
        ],
        findings: [
          {
            id: 'floating-dev-ranges',
            title: 'Dev dependencies float on caret ranges',
            category: 'supply-chain',
            severity: 'low',
            status: 'open',
            confidence: 'high',
            summary:
              'Root dev dependencies use caret ranges, so a lockfile refresh can resolve versions that no human reviewed.',
            impact:
              'A compromised or broken transitive update would land through a routine install instead of a reviewed bump.',
            evidence: [
              {
                kind: 'file',
                ref: 'package.json',
                path: 'package.json',
                line: 13,
                detail:
                  'Example: @commitlint/cli is declared with a caret range.',
              },
            ],
            remediation: {
              summary:
                'Adopt a dependency update routine that reviews range bumps, or pin root dev dependencies exactly.',
              effort: 'medium',
            },
            tags: ['ranges'],
          },
        ],
        sections: [
          {
            id: 'method',
            title: 'Method',
            paragraphs: [
              'Inventory counts come from the committed lockfile; vulnerability matching is not part of this sample and must be attached as scanner artifact evidence in real audits.',
            ],
          },
        ],
        limitations: [
          'No vulnerability scan output was attached, so the vulnerabilities section is empty by construction.',
        ],
      },
    ],
  });
