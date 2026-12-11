import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import type { SchemaObject } from 'ajv/dist/types';

import { gitEnv } from '@workspace/process';

import {
  WALK_EVIDENCE_ARTIFACT,
  WALK_EVIDENCE_COMMAND,
  WALK_EVIDENCE_COMMIT,
  WALK_EVIDENCE_FILE,
  WALK_EVIDENCE_GH,
  WALK_EVIDENCE_HUNK,
  WALK_EVIDENCE_LINE,
  WALK_FOCUS_UNKNOWN,
  WALK_QUOTE_MISMATCH,
  WALK_UNANCHORED_CLAIM,
  WALK_UNKNOWN_FACT_REF,
} from '../codes';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { isSafeEvidencePath } from '../report-evidence';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, Finding } from '../types';

export type WalkSeverity = 'critical' | 'major' | 'minor' | 'info';

export type WalkConfidence = 'high' | 'medium' | 'low';

export type WalkStatus = 'open' | 'confirmed' | 'addressed' | 'acknowledged';

export type WalkProvenanceKind = 'verified' | 'derived' | 'authored';

export type WalkProvenanceMethod =
  | 'git-diff'
  | 'git-log'
  | 'git-rev-parse'
  | 'gh-api'
  | 'diff-parse'
  | 'directory-rollup'
  | 'rename-pairing'
  | 'agent-reasoning';

export interface WalkProvenance {
  readonly kind: WalkProvenanceKind;
  readonly method?: WalkProvenanceMethod;
  readonly model_note?: string;
}

export interface WalkEvidenceFile {
  readonly kind: 'file';
  readonly path: string;
  readonly revision: 'base' | 'head';
  readonly oid: string;
  readonly line_start?: number;
  readonly line_end?: number;
}

export interface WalkEvidenceCommit {
  readonly kind: 'commit';
  readonly oid: string;
}

export interface WalkEvidenceHunk {
  readonly kind: 'diff_hunk';
  readonly path: string;
  readonly hunk_index: number;
}

export interface WalkEvidenceCommand {
  readonly kind: 'command';
  readonly name: string;
  readonly exit_code: number;
  readonly output_sha256?: string;
  readonly origin: 'agent';
}

export interface WalkEvidenceGh {
  readonly kind: 'gh';
  readonly resource: 'pr' | 'review' | 'comment' | 'check';
  readonly id: string;
}

export interface WalkEvidenceArtifact {
  readonly kind: 'artifact';
  readonly path: string;
  readonly output_sha256: string;
}

export interface WalkEvidenceObservation {
  readonly kind: 'observation';
  readonly note: string;
}

export type WalkEvidenceRef =
  | WalkEvidenceFile
  | WalkEvidenceCommit
  | WalkEvidenceHunk
  | WalkEvidenceCommand
  | WalkEvidenceGh
  | WalkEvidenceArtifact
  | WalkEvidenceObservation;

export interface WalkRows<Row> {
  readonly rows: readonly Row[];
  readonly provenance: WalkProvenance;
}

export interface WalkDiffSummary {
  readonly files_changed: number;
  readonly additions: number;
  readonly deletions: number;
  readonly commits_count: number;
  readonly merges_count: number;
  readonly binary_files: number;
  readonly renames: number;
  readonly provenance: WalkProvenance;
}

export interface WalkFileRow {
  readonly path: string;
  readonly old_path?: string;
  readonly status: 'added' | 'modified' | 'deleted' | 'renamed' | 'typechange';
  readonly similarity?: number;
  readonly additions: number;
  readonly deletions: number;
  readonly binary: boolean;
  readonly directory: string;
  readonly has_hunks: boolean;
}

export interface WalkCommitRow {
  readonly id: string;
  readonly oid: string;
  readonly author_name: string;
  readonly authored_at: string;
  readonly subject: string;
  readonly body_excerpt?: string;
}

export interface WalkHunkLine {
  readonly t: '+' | '-' | ' ';
  readonly o?: number;
  readonly n?: number;
  readonly x: string;
}

export interface WalkHunk {
  readonly header: string;
  readonly old_start: number;
  readonly old_lines: number;
  readonly new_start: number;
  readonly new_lines: number;
  readonly lines: readonly WalkHunkLine[];
}

export interface WalkFocusFile {
  readonly path: string;
  readonly old_path?: string;
  readonly status: WalkFileRow['status'];
  readonly truncated: boolean;
  readonly hunks: readonly WalkHunk[];
}

export interface WalkGhReview {
  readonly id: string;
  readonly author_login: string;
  readonly state:
    'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';
  readonly submitted_at?: string;
  readonly body_excerpt?: string;
}

export interface WalkGhComment {
  readonly id: string;
  readonly author_login: string;
  readonly body_excerpt?: string;
}

export interface WalkGhCheck {
  readonly id: string;
  readonly name: string;
  readonly bucket: 'pass' | 'fail' | 'pending' | 'skipping' | 'cancel';
  readonly workflow?: string;
}

export interface WalkGhPr {
  readonly number: number;
  readonly title?: string;
  readonly url?: string;
  readonly author_login?: string;
  readonly state?: 'open' | 'closed' | 'merged' | 'draft' | 'unknown';
  readonly is_draft?: boolean;
  readonly base_ref?: string;
  readonly head_ref?: string;
  readonly review_decision?:
    'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | 'none';
}

export interface WalkGhCollected {
  readonly collected: true;
  readonly pr?: WalkGhPr;
  readonly reviews: WalkRows<WalkGhReview>;
  readonly comments: WalkRows<WalkGhComment>;
  readonly checks: WalkRows<WalkGhCheck>;
}

export interface WalkGhUnavailable {
  readonly collected: false;
  readonly reason: string;
}

export type WalkGh = WalkGhCollected | WalkGhUnavailable;

export interface WalkFacts {
  readonly diff_summary: WalkDiffSummary;
  readonly files: WalkRows<WalkFileRow>;
  readonly commits: WalkRows<WalkCommitRow>;
  readonly focus_files: WalkRows<WalkFocusFile>;
  readonly gh: WalkGh;
}

export interface WalkExecutiveSummaryCore {
  readonly text: string;
  readonly risk_level?: 'minimal' | 'low' | 'medium' | 'high' | 'critical';
  readonly review_effort?: number;
  readonly merge_readiness?:
    'no_concerns_found' | 'needs_review' | 'changes_required';
  readonly evidence?: readonly WalkEvidenceRef[];
  readonly fact_refs?: readonly string[];
}

export interface WalkNarrativeRow {
  readonly commit_oids: readonly string[];
  readonly phase_label?: string;
  readonly text: string;
  readonly quote?: string;
  readonly evidence?: readonly WalkEvidenceRef[];
}

export interface WalkFileIntentRow {
  readonly path: string;
  readonly intent: string;
  readonly evidence?: readonly WalkEvidenceRef[];
}

export interface WalkStepRow {
  readonly step: number;
  readonly title: string;
  readonly text: string;
  readonly paths?: readonly string[];
  readonly finding_ids?: readonly string[];
}

export interface WalkFinding {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly severity: WalkSeverity;
  readonly confidence: WalkConfidence;
  readonly status: WalkStatus;
  readonly areas?: readonly string[];
  readonly evidence: readonly WalkEvidenceRef[];
  readonly fact_refs?: readonly string[];
  readonly suggestion?: string;
}

export interface WalkRiskArea {
  readonly area:
    | 'verification'
    | 'impact'
    | 'rollback'
    | 'security'
    | 'data-integrity'
    | 'performance'
    | 'compatibility'
    | 'operability';
  readonly level: 'low' | 'medium' | 'high';
  readonly text: string;
  readonly evidence?: readonly WalkEvidenceRef[];
}

export interface WalkRiskCore {
  readonly overall: 'low' | 'typical' | 'high' | 'very_high';
  readonly areas?: readonly WalkRiskArea[];
  readonly regression_analysis?: string;
  readonly rollback_notes?: string;
  readonly evidence?: readonly WalkEvidenceRef[];
}

export interface WalkVerificationCommand {
  readonly name: string;
  readonly exit_code: number;
  readonly output_sha256?: string;
  readonly note?: string;
}

export interface WalkVerificationCore {
  readonly commands?: readonly WalkVerificationCommand[];
  readonly coverage_notes?: string;
  readonly not_reviewed?: readonly string[];
}

export interface WalkExecutiveSummary extends WalkExecutiveSummaryCore {
  readonly provenance: WalkProvenance;
}

export interface WalkRisk extends WalkRiskCore {
  readonly provenance: WalkProvenance;
}

export interface WalkVerification extends WalkVerificationCore {
  readonly provenance: WalkProvenance;
}

export interface WalkInterpretation {
  readonly executive_summary: WalkExecutiveSummary;
  readonly narrative?: WalkRows<WalkNarrativeRow>;
  readonly file_intents?: WalkRows<WalkFileIntentRow>;
  readonly walkthrough?: WalkRows<WalkStepRow>;
  readonly findings?: WalkRows<WalkFinding>;
  readonly risk?: WalkRisk;
  readonly verification?: WalkVerification;
  readonly open_questions?: readonly string[];
}

export interface WalkPr {
  readonly platform: 'github' | 'none';
  readonly repository?: string;
  readonly number?: number;
  readonly base_ref: string;
  readonly head_ref: string;
  readonly base_oid: string;
  readonly head_oid: string;
  readonly merge_base_oid: string;
}

export interface WalkCollection {
  readonly adapter: 'git-pr';
  readonly notes: readonly string[];
  readonly provenance: WalkProvenance;
}

export interface WalkBudget {
  readonly payload_bytes: number;
  readonly focus_bytes: number;
  readonly truncated_sections: readonly string[];
}

export interface PrWalkthroughPayload {
  readonly title: string;
  readonly pr: WalkPr;
  readonly collection: WalkCollection;
  readonly facts: WalkFacts;
  readonly interpretation: WalkInterpretation;
  readonly budget: WalkBudget;
}

export interface WalkFocusRequest {
  readonly path: string;
  readonly why?: string;
}

export interface InterpretationFile {
  readonly interpretation_schema_version: 1;
  readonly title?: string;
  readonly executive_summary: WalkExecutiveSummaryCore;
  readonly narrative?: readonly WalkNarrativeRow[];
  readonly file_intents?: readonly WalkFileIntentRow[];
  readonly walkthrough?: readonly WalkStepRow[];
  readonly findings?: readonly WalkFinding[];
  readonly risk?: WalkRiskCore;
  readonly verification?: WalkVerificationCore;
  readonly open_questions?: readonly string[];
  readonly focus_requests?: readonly WalkFocusRequest[];
}

export interface WalkthroughProbe {
  commitExists(ref: string): boolean | 'unknown';
  fileExistsAtRevision(oid: string, path: string): boolean | 'unknown';
  fileExists(relativePath: string): boolean;
  fileSha256(relativePath: string): string | undefined;
}

const OID_PATTERN = '^[0-9a-f]{40}([0-9a-f]{24})?$';
const FACT_REF_PATTERN =
  '^(c:[0-9a-f]{40}([0-9a-f]{24})?|f:.{1,500}|r:.{1,300}|k:.{1,300})$';

const PROVENANCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['verified', 'derived', 'authored'],
    },
    method: {
      type: 'string',
      enum: [
        'git-diff',
        'git-log',
        'git-rev-parse',
        'gh-api',
        'diff-parse',
        'directory-rollup',
        'rename-pairing',
        'agent-reasoning',
      ],
    },
    model_note: { type: 'string', maxLength: 120 },
  },
  required: ['kind'],
  additionalProperties: false,
  allOf: [
    {
      if: {
        properties: { kind: { const: 'authored' } },
        required: ['kind'],
      },
      then: { properties: { method: { const: 'agent-reasoning' } } },
    },
  ],
};

const EVIDENCE_REF_SCHEMA: SchemaObject = {
  type: 'object',
  oneOf: [
    {
      properties: {
        kind: { const: 'file' },
        path: { type: 'string', minLength: 1, maxLength: 300 },
        revision: { type: 'string', enum: ['base', 'head'] },
        oid: { type: 'string', pattern: OID_PATTERN },
        line_start: { type: 'integer', minimum: 1 },
        line_end: { type: 'integer', minimum: 1 },
      },
      required: ['kind', 'path', 'revision', 'oid'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'commit' },
        oid: { type: 'string', pattern: OID_PATTERN },
      },
      required: ['kind', 'oid'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'diff_hunk' },
        path: { type: 'string', minLength: 1, maxLength: 300 },
        hunk_index: { type: 'integer', minimum: 0 },
      },
      required: ['kind', 'path', 'hunk_index'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'command' },
        name: { type: 'string', minLength: 1, maxLength: 200 },
        exit_code: { type: 'integer' },
        output_sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        origin: { type: 'string', enum: ['agent'] },
      },
      required: ['kind', 'name', 'exit_code', 'origin'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'gh' },
        resource: {
          type: 'string',
          enum: ['pr', 'review', 'comment', 'check'],
        },
        id: { type: 'string', minLength: 1, maxLength: 200 },
      },
      required: ['kind', 'resource', 'id'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'artifact' },
        path: { type: 'string', minLength: 1, maxLength: 300 },
        output_sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
      },
      required: ['kind', 'path', 'output_sha256'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'observation' },
        note: { type: 'string', minLength: 1, maxLength: 200 },
      },
      required: ['kind', 'note'],
      additionalProperties: false,
    },
  ],
};

const EVIDENCE_LIST_SCHEMA: SchemaObject = {
  type: 'array',
  minItems: 1,
  maxItems: 12,
  items: { $ref: '#/$defs/evidenceRef' },
};

const DIFF_LINE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    t: { type: 'string', enum: ['+', '-', ' '] },
    o: { type: 'integer', minimum: 0 },
    n: { type: 'integer', minimum: 0 },
    x: { type: 'string', maxLength: 500 },
  },
  required: ['t', 'x'],
  additionalProperties: false,
};

const HUNK_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    header: { type: 'string', minLength: 1, maxLength: 200 },
    old_start: { type: 'integer', minimum: 0 },
    old_lines: { type: 'integer', minimum: 0 },
    new_start: { type: 'integer', minimum: 0 },
    new_lines: { type: 'integer', minimum: 0 },
    lines: {
      type: 'array',
      maxItems: 400,
      items: { $ref: '#/$defs/diffLine' },
    },
  },
  required: [
    'header',
    'old_start',
    'old_lines',
    'new_start',
    'new_lines',
    'lines',
  ],
  additionalProperties: false,
};

const FOCUS_FILE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    old_path: { type: 'string', minLength: 1, maxLength: 300 },
    status: {
      type: 'string',
      enum: ['added', 'modified', 'deleted', 'renamed', 'typechange'],
    },
    truncated: { type: 'boolean' },
    hunks: {
      type: 'array',
      maxItems: 40,
      items: { $ref: '#/$defs/hunk' },
    },
  },
  required: ['path', 'status', 'truncated', 'hunks'],
  additionalProperties: false,
};

const FILE_ROW_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    old_path: { type: 'string', minLength: 1, maxLength: 300 },
    status: {
      type: 'string',
      enum: ['added', 'modified', 'deleted', 'renamed', 'typechange'],
    },
    similarity: { type: 'integer', minimum: 0, maximum: 100 },
    additions: { type: 'integer', minimum: 0 },
    deletions: { type: 'integer', minimum: 0 },
    binary: { type: 'boolean' },
    directory: { type: 'string', minLength: 1, maxLength: 300 },
    has_hunks: { type: 'boolean' },
  },
  required: [
    'path',
    'status',
    'additions',
    'deletions',
    'binary',
    'directory',
    'has_hunks',
  ],
  additionalProperties: false,
};

const COMMIT_ROW_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^c:[0-9a-f]{40}([0-9a-f]{24})?$' },
    oid: { type: 'string', pattern: OID_PATTERN },
    author_name: { type: 'string', maxLength: 100 },
    authored_at: { type: 'string', minLength: 1, maxLength: 40 },
    subject: { type: 'string', maxLength: 200 },
    body_excerpt: { type: 'string', maxLength: 600 },
  },
  required: ['id', 'oid', 'author_name', 'authored_at', 'subject'],
  additionalProperties: false,
};

const GH_REVIEW_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 200 },
    author_login: { type: 'string', maxLength: 100 },
    state: {
      type: 'string',
      enum: [
        'APPROVED',
        'CHANGES_REQUESTED',
        'COMMENTED',
        'DISMISSED',
        'PENDING',
      ],
    },
    submitted_at: { type: 'string', minLength: 1, maxLength: 40 },
    body_excerpt: { type: 'string', maxLength: 600 },
  },
  required: ['id', 'author_login', 'state'],
  additionalProperties: false,
};

const GH_COMMENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 200 },
    author_login: { type: 'string', maxLength: 100 },
    body_excerpt: { type: 'string', maxLength: 800 },
  },
  required: ['id', 'author_login'],
  additionalProperties: false,
};

const GH_CHECK_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', minLength: 1, maxLength: 300 },
    name: { type: 'string', minLength: 1, maxLength: 120 },
    bucket: {
      type: 'string',
      enum: ['pass', 'fail', 'pending', 'skipping', 'cancel'],
    },
    workflow: { type: 'string', maxLength: 120 },
  },
  required: ['id', 'name', 'bucket'],
  additionalProperties: false,
};

const GH_PR_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    number: { type: 'integer', minimum: 1 },
    title: { type: 'string', maxLength: 300 },
    url: { type: 'string', maxLength: 300 },
    author_login: { type: 'string', maxLength: 100 },
    state: {
      type: 'string',
      enum: ['open', 'closed', 'merged', 'draft', 'unknown'],
    },
    is_draft: { type: 'boolean' },
    base_ref: { type: 'string', maxLength: 200 },
    head_ref: { type: 'string', maxLength: 200 },
    review_decision: {
      type: 'string',
      enum: ['APPROVED', 'CHANGES_REQUESTED', 'REVIEW_REQUIRED', 'none'],
    },
  },
  required: ['number'],
  additionalProperties: false,
};

const NARRATIVE_ROW_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    commit_oids: {
      type: 'array',
      minItems: 1,
      maxItems: 10,
      items: { type: 'string', pattern: OID_PATTERN },
    },
    phase_label: { type: 'string', maxLength: 80 },
    text: { type: 'string', minLength: 10, maxLength: 600 },
    quote: { type: 'string', minLength: 1, maxLength: 300 },
    evidence: { $ref: '#/$defs/evidenceList' },
  },
  required: ['commit_oids', 'text'],
  additionalProperties: false,
};

const FILE_INTENT_ROW_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    intent: { type: 'string', minLength: 10, maxLength: 400 },
    evidence: { $ref: '#/$defs/evidenceList' },
  },
  required: ['path', 'intent'],
  additionalProperties: false,
};

const STEP_ROW_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    step: { type: 'integer', minimum: 1 },
    title: { type: 'string', minLength: 1, maxLength: 120 },
    text: { type: 'string', minLength: 10, maxLength: 600 },
    paths: {
      type: 'array',
      maxItems: 6,
      items: { type: 'string', minLength: 1, maxLength: 300 },
    },
    finding_ids: {
      type: 'array',
      maxItems: 6,
      items: { type: 'string', pattern: '^F-[0-9]{3}$' },
    },
  },
  required: ['step', 'title', 'text'],
  additionalProperties: false,
};

const FINDING_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^F-[0-9]{3}$' },
    title: { type: 'string', minLength: 5, maxLength: 160 },
    detail: { type: 'string', minLength: 10, maxLength: 600 },
    severity: {
      type: 'string',
      enum: ['critical', 'major', 'minor', 'info'],
    },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    status: {
      type: 'string',
      enum: ['open', 'confirmed', 'addressed', 'acknowledged'],
    },
    areas: {
      type: 'array',
      maxItems: 4,
      items: {
        type: 'string',
        enum: [
          'correctness',
          'security',
          'data-integrity',
          'performance',
          'maintainability',
          'stability',
          'accessibility',
          'tests',
        ],
      },
    },
    evidence: { $ref: '#/$defs/evidenceList' },
    fact_refs: {
      type: 'array',
      maxItems: 10,
      items: { type: 'string', pattern: FACT_REF_PATTERN },
    },
    suggestion: { type: 'string', maxLength: 300 },
  },
  required: [
    'id',
    'title',
    'detail',
    'severity',
    'confidence',
    'status',
    'evidence',
  ],
  additionalProperties: false,
};

const RISK_AREA_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    area: {
      type: 'string',
      enum: [
        'verification',
        'impact',
        'rollback',
        'security',
        'data-integrity',
        'performance',
        'compatibility',
        'operability',
      ],
    },
    level: { type: 'string', enum: ['low', 'medium', 'high'] },
    text: { type: 'string', minLength: 1, maxLength: 400 },
    evidence: { $ref: '#/$defs/evidenceList' },
  },
  required: ['area', 'level', 'text'],
  additionalProperties: false,
};

const EXECUTIVE_SUMMARY_CORE_PROPERTIES = {
  text: { type: 'string', minLength: 40, maxLength: 1200 },
  risk_level: {
    type: 'string',
    enum: ['minimal', 'low', 'medium', 'high', 'critical'],
  },
  review_effort: { type: 'integer', minimum: 1, maximum: 5 },
  merge_readiness: {
    type: 'string',
    enum: ['no_concerns_found', 'needs_review', 'changes_required'],
  },
  evidence: { $ref: '#/$defs/evidenceList' },
  fact_refs: {
    type: 'array',
    maxItems: 30,
    items: { type: 'string', pattern: FACT_REF_PATTERN },
  },
};

const EXECUTIVE_SUMMARY_CORE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: EXECUTIVE_SUMMARY_CORE_PROPERTIES,
  required: ['text'],
  additionalProperties: false,
};

const EXECUTIVE_SUMMARY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    ...EXECUTIVE_SUMMARY_CORE_PROPERTIES,
    provenance: { $ref: '#/$defs/provenance' },
  },
  required: ['text', 'provenance'],
  additionalProperties: false,
};

const RISK_CORE_PROPERTIES = {
  overall: {
    type: 'string',
    enum: ['low', 'typical', 'high', 'very_high'],
  },
  areas: {
    type: 'array',
    maxItems: 8,
    items: { $ref: '#/$defs/riskArea' },
  },
  regression_analysis: { type: 'string', maxLength: 1200 },
  rollback_notes: { type: 'string', maxLength: 600 },
  evidence: { $ref: '#/$defs/evidenceList' },
};

const RISK_CORE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: RISK_CORE_PROPERTIES,
  required: ['overall'],
  additionalProperties: false,
};

const RISK_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    ...RISK_CORE_PROPERTIES,
    provenance: { $ref: '#/$defs/provenance' },
  },
  required: ['overall', 'provenance'],
  additionalProperties: false,
};

const VERIFICATION_CORE_PROPERTIES = {
  commands: {
    type: 'array',
    maxItems: 20,
    items: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 200 },
        exit_code: { type: 'integer' },
        output_sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
        note: { type: 'string', maxLength: 200 },
      },
      required: ['name', 'exit_code'],
      additionalProperties: false,
    },
  },
  coverage_notes: { type: 'string', maxLength: 800 },
  not_reviewed: {
    type: 'array',
    maxItems: 100,
    items: { type: 'string', minLength: 1, maxLength: 300 },
  },
};

const VERIFICATION_CORE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: VERIFICATION_CORE_PROPERTIES,
  additionalProperties: false,
};

const VERIFICATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    ...VERIFICATION_CORE_PROPERTIES,
    provenance: { $ref: '#/$defs/provenance' },
  },
  required: ['provenance'],
  additionalProperties: false,
};

const OPEN_QUESTIONS_SCHEMA: SchemaObject = {
  type: 'array',
  maxItems: 20,
  items: { type: 'string', minLength: 10, maxLength: 300 },
};

const FOCUS_REQUEST_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    why: { type: 'string', maxLength: 200 },
  },
  required: ['path'],
  additionalProperties: false,
};

const DIFF_SUMMARY_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    files_changed: { type: 'integer', minimum: 0 },
    additions: { type: 'integer', minimum: 0 },
    deletions: { type: 'integer', minimum: 0 },
    commits_count: { type: 'integer', minimum: 0 },
    merges_count: { type: 'integer', minimum: 0 },
    binary_files: { type: 'integer', minimum: 0 },
    renames: { type: 'integer', minimum: 0 },
    provenance: { $ref: '#/$defs/provenance' },
  },
  required: [
    'files_changed',
    'additions',
    'deletions',
    'commits_count',
    'merges_count',
    'binary_files',
    'renames',
    'provenance',
  ],
  additionalProperties: false,
};

const PR_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    platform: { type: 'string', enum: ['github', 'none'] },
    repository: {
      type: 'string',
      pattern: '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$',
      maxLength: 200,
    },
    number: { type: 'integer', minimum: 1 },
    base_ref: { type: 'string', minLength: 1, maxLength: 200 },
    head_ref: { type: 'string', minLength: 1, maxLength: 200 },
    base_oid: { type: 'string', pattern: OID_PATTERN },
    head_oid: { type: 'string', pattern: OID_PATTERN },
    merge_base_oid: { type: 'string', pattern: OID_PATTERN },
  },
  required: [
    'platform',
    'base_ref',
    'head_ref',
    'base_oid',
    'head_oid',
    'merge_base_oid',
  ],
  additionalProperties: false,
};

const COLLECTION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    adapter: { const: 'git-pr' },
    notes: {
      type: 'array',
      maxItems: 12,
      items: { type: 'string', minLength: 1, maxLength: 300 },
    },
    provenance: { $ref: '#/$defs/provenance' },
  },
  required: ['adapter', 'notes', 'provenance'],
  additionalProperties: false,
};

const BUDGET_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    payload_bytes: { type: 'integer', minimum: 0 },
    focus_bytes: { type: 'integer', minimum: 0 },
    truncated_sections: {
      type: 'array',
      maxItems: 20,
      items: { type: 'string', minLength: 1, maxLength: 200 },
    },
  },
  required: ['payload_bytes', 'focus_bytes', 'truncated_sections'],
  additionalProperties: false,
};

const PAYLOAD_DEFS: Record<string, SchemaObject> = {
  provenance: PROVENANCE_SCHEMA,
  evidenceRef: EVIDENCE_REF_SCHEMA,
  evidenceList: EVIDENCE_LIST_SCHEMA,
  diffLine: DIFF_LINE_SCHEMA,
  hunk: HUNK_SCHEMA,
  focusFile: FOCUS_FILE_SCHEMA,
  fileRow: FILE_ROW_SCHEMA,
  commitRow: COMMIT_ROW_SCHEMA,
  ghReview: GH_REVIEW_SCHEMA,
  ghComment: GH_COMMENT_SCHEMA,
  ghCheck: GH_CHECK_SCHEMA,
  ghPr: GH_PR_SCHEMA,
  narrativeRow: NARRATIVE_ROW_SCHEMA,
  fileIntentRow: FILE_INTENT_ROW_SCHEMA,
  stepRow: STEP_ROW_SCHEMA,
  finding: FINDING_SCHEMA,
  riskArea: RISK_AREA_SCHEMA,
};

function rowsSchema(refName: string, maxItems: number): SchemaObject {
  return {
    type: 'object',
    properties: {
      rows: {
        type: 'array',
        maxItems,
        items: { $ref: `#/$defs/${refName}` },
      },
      provenance: { $ref: '#/$defs/provenance' },
    },
    required: ['rows', 'provenance'],
    additionalProperties: false,
  };
}

function fileRowsSchema(refName: string, maxItems: number): SchemaObject {
  return {
    type: 'array',
    maxItems,
    items: { $ref: `#/$defs/${refName}` },
  };
}

const GH_COLLECTED_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    collected: { const: true },
    pr: { $ref: '#/$defs/ghPr' },
    reviews: rowsSchema('ghReview', 200),
    comments: rowsSchema('ghComment', 300),
    checks: rowsSchema('ghCheck', 100),
  },
  required: ['collected', 'reviews', 'comments', 'checks'],
  additionalProperties: false,
};

const GH_UNAVAILABLE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    collected: { const: false },
    reason: { type: 'string', minLength: 1, maxLength: 300 },
  },
  required: ['collected', 'reason'],
  additionalProperties: false,
};

const FACTS_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    diff_summary: DIFF_SUMMARY_SCHEMA,
    files: rowsSchema('fileRow', 3000),
    commits: rowsSchema('commitRow', 400),
    focus_files: rowsSchema('focusFile', 20),
    gh: { oneOf: [GH_COLLECTED_SCHEMA, GH_UNAVAILABLE_SCHEMA] },
  },
  required: ['diff_summary', 'files', 'commits', 'focus_files', 'gh'],
  additionalProperties: false,
};

const INTERPRETATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    executive_summary: EXECUTIVE_SUMMARY_SCHEMA,
    narrative: rowsSchema('narrativeRow', 60),
    file_intents: rowsSchema('fileIntentRow', 80),
    walkthrough: rowsSchema('stepRow', 30),
    findings: rowsSchema('finding', 60),
    risk: RISK_SCHEMA,
    verification: VERIFICATION_SCHEMA,
    open_questions: OPEN_QUESTIONS_SCHEMA,
  },
  required: ['executive_summary'],
  additionalProperties: false,
};

export const PR_WALKTHROUGH_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  $defs: PAYLOAD_DEFS,
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 160 },
    pr: PR_SCHEMA,
    collection: COLLECTION_SCHEMA,
    facts: FACTS_SCHEMA,
    interpretation: INTERPRETATION_SCHEMA,
    budget: BUDGET_SCHEMA,
  },
  required: ['title', 'pr', 'collection', 'facts', 'interpretation', 'budget'],
  additionalProperties: false,
};

export const INTERPRETATION_FILE_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  $defs: PAYLOAD_DEFS,
  properties: {
    interpretation_schema_version: { const: 1 },
    title: { type: 'string', minLength: 1, maxLength: 160 },
    executive_summary: EXECUTIVE_SUMMARY_CORE_SCHEMA,
    narrative: fileRowsSchema('narrativeRow', 60),
    file_intents: fileRowsSchema('fileIntentRow', 80),
    walkthrough: fileRowsSchema('stepRow', 30),
    findings: fileRowsSchema('finding', 60),
    risk: RISK_CORE_SCHEMA,
    verification: VERIFICATION_CORE_SCHEMA,
    open_questions: OPEN_QUESTIONS_SCHEMA,
    focus_requests: {
      type: 'array',
      maxItems: 20,
      items: FOCUS_REQUEST_SCHEMA,
    },
  },
  required: ['interpretation_schema_version', 'executive_summary'],
  additionalProperties: false,
};

const validatePrWalkthroughPayload = ajv.compile<PrWalkthroughPayload>(
  PR_WALKTHROUGH_PAYLOAD_SCHEMA,
);
const validateInterpretationFile = ajv.compile<InterpretationFile>(
  INTERPRETATION_FILE_SCHEMA,
);

function assertConsecutiveSteps(
  steps: readonly { readonly step: number }[],
  label: string,
): void {
  for (const [index, row] of steps.entries()) {
    if (row.step !== index + 1) {
      throw new ArtifactError(
        `${label}/${index}/step walkthrough steps must be numbered consecutively from 1 (expected ${index + 1}, found ${row.step})`,
      );
    }
  }
}

function assertFindingIdsUnique(
  findings: readonly WalkFinding[],
  label: string,
): void {
  const seen = new Set<string>();
  for (const [index, finding] of findings.entries()) {
    if (seen.has(finding.id)) {
      throw new ArtifactError(
        `${label}/${index}/id finding id "${finding.id}" is used more than once`,
      );
    }
    seen.add(finding.id);
  }
}

function assertEvidenceRanges(
  evidence: readonly WalkEvidenceRef[] | undefined,
  label: string,
): void {
  for (const [index, ref] of (evidence ?? []).entries()) {
    if (
      ref.kind === 'file' &&
      ref.line_start !== undefined &&
      ref.line_end !== undefined &&
      ref.line_end < ref.line_start
    ) {
      throw new ArtifactError(
        `${label}/${index} evidence line_end ${ref.line_end} is before line_start ${ref.line_start}`,
      );
    }
  }
}

function rowsOf<Block>(
  block: readonly Block[] | WalkRows<Block> | undefined,
): readonly Block[] {
  if (block === undefined) {
    return [];
  }
  return 'rows' in block ? block.rows : block;
}

function assertInterpretationReferences(
  interpretation: {
    readonly executive_summary: WalkExecutiveSummaryCore;
    readonly narrative?:
      readonly WalkNarrativeRow[] | WalkRows<WalkNarrativeRow>;
    readonly file_intents?:
      readonly WalkFileIntentRow[] | WalkRows<WalkFileIntentRow>;
    readonly walkthrough?: readonly WalkStepRow[] | WalkRows<WalkStepRow>;
    readonly findings?: readonly WalkFinding[] | WalkRows<WalkFinding>;
    readonly risk?: WalkRiskCore;
  },
  label: string,
): void {
  assertEvidenceRanges(
    interpretation.executive_summary.evidence,
    `${label}/executive_summary/evidence`,
  );
  for (const [index, row] of rowsOf(interpretation.narrative).entries()) {
    assertEvidenceRanges(row.evidence, `${label}/narrative/${index}/evidence`);
  }
  for (const [index, row] of rowsOf(interpretation.file_intents).entries()) {
    assertEvidenceRanges(
      row.evidence,
      `${label}/file_intents/${index}/evidence`,
    );
  }
  const findings = rowsOf(interpretation.findings);
  assertFindingIdsUnique(findings, `${label}/findings`);
  for (const finding of findings) {
    assertEvidenceRanges(
      finding.evidence,
      `${label}/findings/${finding.id}/evidence`,
    );
  }
  assertConsecutiveSteps(
    rowsOf(interpretation.walkthrough),
    `${label}/walkthrough`,
  );
  for (const [index, area] of (interpretation.risk?.areas ?? []).entries()) {
    assertEvidenceRanges(
      area.evidence,
      `${label}/risk/areas/${index}/evidence`,
    );
  }
  assertEvidenceRanges(interpretation.risk?.evidence, `${label}/risk/evidence`);
}

function assertGhIdsUnique(payload: PrWalkthroughPayload): void {
  if (!payload.facts.gh.collected) {
    return;
  }
  const reviews = new Set<string>();
  for (const [index, review] of payload.facts.gh.reviews.rows.entries()) {
    if (reviews.has(review.id)) {
      throw new ArtifactError(
        `facts/gh/reviews/${index}/id review id "${review.id}" is used more than once`,
      );
    }
    reviews.add(review.id);
  }
  const comments = new Set<string>();
  for (const [index, comment] of payload.facts.gh.comments.rows.entries()) {
    if (comments.has(comment.id)) {
      throw new ArtifactError(
        `facts/gh/comments/${index}/id comment id "${comment.id}" is used more than once`,
      );
    }
    comments.add(comment.id);
  }
  const checks = new Set<string>();
  for (const [index, check] of payload.facts.gh.checks.rows.entries()) {
    if (checks.has(check.id)) {
      throw new ArtifactError(
        `facts/gh/checks/${index}/id check id "${check.id}" is used more than once`,
      );
    }
    checks.add(check.id);
  }
}

export function parsePrWalkthroughPayload(
  value: unknown,
): PrWalkthroughPayload {
  if (!validatePrWalkthroughPayload(value)) {
    throw new ArtifactError(
      `pr-walkthrough payload does not match its schema: ${formatAjvErrors(validatePrWalkthroughPayload.errors)}`,
    );
  }
  assertInterpretationReferences(value.interpretation, 'interpretation');
  assertGhIdsUnique(value);
  return value;
}

export function parseInterpretationFile(value: unknown): InterpretationFile {
  if (!validateInterpretationFile(value)) {
    throw new ArtifactError(
      `pr-walkthrough interpretation file does not match its schema: ${formatAjvErrors(validateInterpretationFile.errors)}`,
    );
  }
  assertInterpretationReferences(value, 'interpretation');
  const requests = new Set<string>();
  for (const [index, request] of (value.focus_requests ?? []).entries()) {
    if (requests.has(request.path)) {
      throw new ArtifactError(
        `interpretation/focus_requests/${index}/path focus request "${request.path}" is listed more than once`,
      );
    }
    requests.add(request.path);
  }
  return value;
}

const PROBE_SIZE_LIMIT_BYTES = 5 * 1024 * 1024;

export interface WalkthroughProbeOptions {
  readonly spawnGit?: (
    command: string,
    args: readonly string[],
    options: { cwd: string; env: NodeJS.ProcessEnv },
  ) => Pick<SpawnSyncReturns<string>, 'status' | 'error'>;
}

export function createWalkthroughProbe(
  workspaceRoot: string,
  options: WalkthroughProbeOptions = {},
): WalkthroughProbe {
  const spawnGit = options.spawnGit ?? spawnSync;
  const root = resolve(workspaceRoot);
  let realRoot = root;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = root;
  }
  const insideOf = (base: string, candidate: string): boolean => {
    const rel = relative(base, candidate);
    return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
  };
  const resolveInside = (relativePath: string): string | undefined => {
    const absolute = resolve(root, relativePath);
    if (!insideOf(realRoot, absolute)) {
      return undefined;
    }
    let real: string;
    try {
      real = realpathSync(absolute);
    } catch {
      return undefined;
    }
    if (!insideOf(realRoot, real)) {
      return undefined;
    }
    return real;
  };
  const gitProbe = (args: readonly string[]): boolean | 'unknown' => {
    const result = spawnGit('git', [...args], {
      cwd: root,
      env: gitEnv(),
    });
    if (result.error !== undefined) {
      return 'unknown';
    }
    return result.status === 0;
  };
  return {
    commitExists(ref: string): boolean | 'unknown' {
      return gitProbe(['cat-file', '-e', `${ref}^{commit}`]);
    },
    fileExistsAtRevision(oid: string, path: string): boolean | 'unknown' {
      if (!isSafeEvidencePath(path)) {
        return false;
      }
      return gitProbe(['cat-file', '-e', `${oid}:${path}`]);
    },
    fileExists(relativePath: string): boolean {
      const absolute = resolveInside(relativePath);
      if (absolute === undefined) {
        return false;
      }
      try {
        return statSync(absolute).isFile();
      } catch {
        return false;
      }
    },
    fileSha256(relativePath: string): string | undefined {
      const absolute = resolveInside(relativePath);
      if (absolute === undefined) {
        return undefined;
      }
      try {
        const stat = statSync(absolute);
        if (!stat.isFile() || stat.size > PROBE_SIZE_LIMIT_BYTES) {
          return undefined;
        }
        return createHash('sha256')
          .update(readFileSync(absolute))
          .digest('hex');
      } catch {
        return undefined;
      }
    },
  };
}

interface WalkFactIndex {
  readonly changedPaths: Set<string>;
  readonly focusByPath: Map<string, WalkFocusFile>;
  readonly commitByOid: Map<string, WalkCommitRow>;
  readonly reviewIds: Set<string>;
  readonly commentIds: Set<string>;
  readonly checkIds: Set<string>;
  readonly ghCollected: boolean;
  readonly ghPrNumber: number | undefined;
}

function buildFactIndex(payload: PrWalkthroughPayload): WalkFactIndex {
  const gh = payload.facts.gh;
  return {
    changedPaths: new Set(payload.facts.files.rows.map((row) => row.path)),
    focusByPath: new Map(
      payload.facts.focus_files.rows.map((row) => [row.path, row]),
    ),
    commitByOid: new Map(
      payload.facts.commits.rows.map((row) => [row.oid, row]),
    ),
    reviewIds: new Set(
      gh.collected ? gh.reviews.rows.map((row) => row.id) : [],
    ),
    commentIds: new Set(
      gh.collected ? gh.comments.rows.map((row) => row.id) : [],
    ),
    checkIds: new Set(gh.collected ? gh.checks.rows.map((row) => row.id) : []),
    ghCollected: gh.collected,
    ghPrNumber: gh.collected ? gh.pr?.number : undefined,
  };
}

function resolveFactRef(ref: string, index: WalkFactIndex): boolean {
  const prefix = ref.slice(0, 2);
  const value = ref.slice(2);
  if (prefix === 'c:') {
    return index.commitByOid.has(value);
  }
  if (prefix === 'f:') {
    return index.changedPaths.has(value);
  }
  if (prefix === 'r:') {
    return index.reviewIds.has(value) || index.commentIds.has(value);
  }
  return index.checkIds.has(value);
}

function errorFinding(code: string, path: string, message: string): Finding {
  return { code, severity: 'error', path, message };
}

function warningFinding(code: string, path: string, message: string): Finding {
  return { code, severity: 'warning', path, message };
}

function hunkIntersectsRange(
  rangeStart: number,
  rangeEnd: number,
  sideStart: number,
  sideLines: number,
): boolean {
  if (sideLines <= 0) {
    return false;
  }
  return rangeEnd >= sideStart && rangeStart <= sideStart + sideLines - 1;
}

function checkFileEvidence(
  evidence: WalkEvidenceFile,
  path: string,
  payload: PrWalkthroughPayload,
  index: WalkFactIndex,
  probe: WalkthroughProbe,
): Finding[] {
  const findings: Finding[] = [];
  if (!isSafeEvidencePath(evidence.path)) {
    return [
      errorFinding(
        WALK_EVIDENCE_FILE,
        path,
        `evidence path "${evidence.path}" must stay inside the workspace`,
      ),
    ];
  }
  const pinnedOid =
    evidence.revision === 'head' ? payload.pr.head_oid : payload.pr.base_oid;
  if (evidence.oid !== pinnedOid) {
    findings.push(
      errorFinding(
        WALK_EVIDENCE_FILE,
        path,
        `evidence oid ${evidence.oid} does not match the resolved ${evidence.revision} oid ${pinnedOid}`,
      ),
    );
  }
  const exists = probe.fileExistsAtRevision(evidence.oid, evidence.path);
  if (exists === false) {
    findings.push(
      errorFinding(
        WALK_EVIDENCE_FILE,
        path,
        `evidence file "${evidence.path}" does not exist at revision ${evidence.revision} (${evidence.oid})`,
      ),
    );
    return findings;
  }
  if (exists === 'unknown') {
    findings.push(
      warningFinding(
        WALK_EVIDENCE_FILE,
        path,
        `evidence file "${evidence.path}" could not be probed because git is unavailable`,
      ),
    );
  }
  if (evidence.line_start !== undefined || evidence.line_end !== undefined) {
    findings.push(...checkLineRange(evidence, path, index));
  }
  return findings;
}

function checkLineRange(
  evidence: WalkEvidenceFile,
  path: string,
  index: WalkFactIndex,
): Finding[] {
  const lineStart = evidence.line_start ?? 1;
  const lineEnd = evidence.line_end ?? lineStart;
  const focus = index.focusByPath.get(evidence.path);
  if (focus === undefined) {
    return [
      warningFinding(
        WALK_EVIDENCE_LINE,
        path,
        `file "${evidence.path}" has no embedded hunks; the line range ${lineStart}-${lineEnd} could not be verified against the diff`,
      ),
    ];
  }
  const intersects = focus.hunks.some((hunk) =>
    evidence.revision === 'head'
      ? hunkIntersectsRange(lineStart, lineEnd, hunk.new_start, hunk.new_lines)
      : hunkIntersectsRange(lineStart, lineEnd, hunk.old_start, hunk.old_lines),
  );
  if (!intersects) {
    return [
      errorFinding(
        WALK_EVIDENCE_LINE,
        path,
        `evidence line range ${lineStart}-${lineEnd} of "${evidence.path}" does not intersect any embedded hunk on the ${evidence.revision} side`,
      ),
    ];
  }
  return [];
}

function checkCommandEvidence(
  evidence: WalkEvidenceCommand,
  path: string,
  payload: PrWalkthroughPayload,
): Finding[] {
  const recorded = payload.interpretation.verification?.commands?.some(
    (command) =>
      command.name === evidence.name &&
      command.exit_code === evidence.exit_code &&
      (evidence.output_sha256 === undefined ||
        command.output_sha256 === evidence.output_sha256),
  );
  if (recorded === true) {
    return [];
  }
  return [
    warningFinding(
      WALK_EVIDENCE_COMMAND,
      path,
      `command evidence "${evidence.name}" (exit ${String(evidence.exit_code)}) does not match any command recorded in interpretation.verification.commands`,
    ),
  ];
}

function checkEvidenceRef(
  evidence: WalkEvidenceRef,
  path: string,
  payload: PrWalkthroughPayload,
  index: WalkFactIndex,
  probe: WalkthroughProbe,
): Finding[] {
  if (evidence.kind === 'file') {
    return checkFileEvidence(evidence, path, payload, index, probe);
  }
  if (evidence.kind === 'commit') {
    const state = probe.commitExists(evidence.oid);
    if (state === false) {
      return [
        errorFinding(
          WALK_EVIDENCE_COMMIT,
          path,
          `evidence commit ${evidence.oid} is not present in this repository`,
        ),
      ];
    }
    if (state === 'unknown') {
      return [
        warningFinding(
          WALK_EVIDENCE_COMMIT,
          path,
          `evidence commit ${evidence.oid} could not be verified because git is unavailable`,
        ),
      ];
    }
    if (!index.commitByOid.has(evidence.oid)) {
      return [
        errorFinding(
          WALK_EVIDENCE_COMMIT,
          path,
          `evidence commit ${evidence.oid} exists in the repository but is not part of the walkthrough range`,
        ),
      ];
    }
    return [];
  }
  if (evidence.kind === 'diff_hunk') {
    const focus = index.focusByPath.get(evidence.path);
    if (focus === undefined) {
      return [
        errorFinding(
          WALK_EVIDENCE_HUNK,
          path,
          `evidence cites a hunk of "${evidence.path}" but that file has no embedded hunks`,
        ),
      ];
    }
    if (evidence.hunk_index >= focus.hunks.length) {
      return [
        errorFinding(
          WALK_EVIDENCE_HUNK,
          path,
          `evidence cites hunk ${evidence.hunk_index} of "${evidence.path}" but only ${focus.hunks.length} hunks are embedded`,
        ),
      ];
    }
    return [];
  }
  if (evidence.kind === 'gh') {
    return checkGhEvidence(evidence, path, index);
  }
  if (evidence.kind === 'artifact') {
    return checkArtifactEvidence(evidence, path, probe);
  }
  if (evidence.kind === 'command') {
    return checkCommandEvidence(evidence, path, payload);
  }
  return [];
}

function checkGhEvidence(
  evidence: WalkEvidenceGh,
  path: string,
  index: WalkFactIndex,
): Finding[] {
  if (!index.ghCollected) {
    if (evidence.resource !== 'pr') {
      return [
        errorFinding(
          WALK_EVIDENCE_GH,
          path,
          `gh facts were not collected; gh ${evidence.resource} "${evidence.id}" cannot be resolved and must not be cited`,
        ),
      ];
    }
    return [
      warningFinding(
        WALK_EVIDENCE_GH,
        path,
        'gh facts were not collected; gh evidence cannot be resolved',
      ),
    ];
  }
  const resolved =
    evidence.resource === 'pr'
      ? String(index.ghPrNumber ?? '') === evidence.id
      : evidence.resource === 'review'
        ? index.reviewIds.has(evidence.id)
        : evidence.resource === 'comment'
          ? index.commentIds.has(evidence.id)
          : index.checkIds.has(evidence.id);
  if (!resolved) {
    return [
      errorFinding(
        WALK_EVIDENCE_GH,
        path,
        `gh ${evidence.resource} "${evidence.id}" does not exist in the collected gh facts`,
      ),
    ];
  }
  return [];
}

function checkArtifactEvidence(
  evidence: WalkEvidenceArtifact,
  path: string,
  probe: WalkthroughProbe,
): Finding[] {
  if (!isSafeEvidencePath(evidence.path)) {
    return [
      errorFinding(
        WALK_EVIDENCE_ARTIFACT,
        path,
        `evidence artifact "${evidence.path}" must stay inside the workspace`,
      ),
    ];
  }
  if (!probe.fileExists(evidence.path)) {
    return [
      errorFinding(
        WALK_EVIDENCE_ARTIFACT,
        path,
        `evidence artifact "${evidence.path}" does not exist under the workspace root`,
      ),
    ];
  }
  const digest = probe.fileSha256(evidence.path);
  if (digest === undefined) {
    return [
      warningFinding(
        WALK_EVIDENCE_ARTIFACT,
        path,
        `evidence artifact "${evidence.path}" could not be read to verify its digest`,
      ),
    ];
  }
  if (digest !== evidence.output_sha256) {
    return [
      errorFinding(
        WALK_EVIDENCE_ARTIFACT,
        path,
        `evidence artifact "${evidence.path}" digest ${digest} does not match the recorded output_sha256 ${evidence.output_sha256}`,
      ),
    ];
  }
  return [];
}

function checkClaimAnchoring(finding: WalkFinding): Finding[] {
  const nonObservation = finding.evidence.filter(
    (evidence) => evidence.kind !== 'observation',
  );
  const path = `interpretation/findings/${finding.id}/evidence`;
  if (finding.status === 'confirmed' && nonObservation.length === 0) {
    return [
      errorFinding(
        WALK_UNANCHORED_CLAIM,
        path,
        'status "confirmed" requires at least one non-observation evidence entry',
      ),
    ];
  }
  if (
    finding.status === 'addressed' &&
    !finding.evidence.some(
      (evidence) => evidence.kind === 'file' && evidence.revision === 'head',
    )
  ) {
    return [
      errorFinding(
        WALK_UNANCHORED_CLAIM,
        path,
        'status "addressed" requires at least one file evidence entry pinned to the head revision',
      ),
    ];
  }
  if (nonObservation.length === 0) {
    return [
      warningFinding(
        WALK_UNANCHORED_CLAIM,
        path,
        'finding cites only observations; the claim is unanchored',
      ),
    ];
  }
  return [];
}

function checkNarrativeQuote(
  row: WalkNarrativeRow,
  index: number,
  facts: WalkFactIndex,
): Finding | undefined {
  if (row.quote === undefined) {
    return undefined;
  }
  const path = `interpretation/narrative/${index}/quote`;
  const commitTexts = row.commit_oids
    .map((oid) => facts.commitByOid.get(oid))
    .filter((commit) => commit !== undefined)
    .map(
      (commit) =>
        commit.subject +
        (commit.body_excerpt === undefined ? '' : `\n${commit.body_excerpt}`),
    );
  const quote = row.quote;
  const matches = commitTexts.some((text) => text.includes(quote));
  if (!matches) {
    return errorFinding(
      WALK_QUOTE_MISMATCH,
      path,
      'quote is not a verbatim substring of one cited commit subject or its embedded body excerpt',
    );
  }
  return undefined;
}

function checkFactRefs(
  refs: readonly string[] | undefined,
  path: string,
  facts: WalkFactIndex,
): Finding[] {
  const findings: Finding[] = [];
  for (const [position, ref] of (refs ?? []).entries()) {
    if (!resolveFactRef(ref, facts)) {
      findings.push(
        errorFinding(
          WALK_UNKNOWN_FACT_REF,
          `${path}/${position}`,
          `fact reference "${ref}" does not resolve to any collected fact`,
        ),
      );
    }
  }
  return findings;
}

function checkEvidenceList(
  evidence: readonly WalkEvidenceRef[] | undefined,
  path: string,
  payload: PrWalkthroughPayload,
  facts: WalkFactIndex,
  probe: WalkthroughProbe,
): Finding[] {
  const findings: Finding[] = [];
  for (const [position, ref] of (evidence ?? []).entries()) {
    findings.push(
      ...checkEvidenceRef(ref, `${path}/${position}`, payload, facts, probe),
    );
  }
  return findings;
}

export function checkWalkthroughEvidence(
  payload: PrWalkthroughPayload,
  probe: WalkthroughProbe,
): Finding[] {
  const findings: Finding[] = [];
  const facts = buildFactIndex(payload);
  const interpretation = payload.interpretation;
  const findingRows = rowsOf(interpretation.findings);
  const findingIds = new Set(findingRows.map((finding) => finding.id));
  for (const finding of findingRows) {
    findings.push(
      ...checkEvidenceList(
        finding.evidence,
        `interpretation/findings/${finding.id}/evidence`,
        payload,
        facts,
        probe,
      ),
    );
    findings.push(...checkClaimAnchoring(finding));
    findings.push(
      ...checkFactRefs(
        finding.fact_refs,
        `interpretation/findings/${finding.id}/fact_refs`,
        facts,
      ),
    );
  }
  findings.push(
    ...checkEvidenceList(
      interpretation.executive_summary.evidence,
      'interpretation/executive_summary/evidence',
      payload,
      facts,
      probe,
    ),
  );
  findings.push(
    ...checkFactRefs(
      interpretation.executive_summary.fact_refs,
      'interpretation/executive_summary/fact_refs',
      facts,
    ),
  );
  for (const [index, row] of rowsOf(interpretation.narrative).entries()) {
    findings.push(
      ...checkEvidenceList(
        row.evidence,
        `interpretation/narrative/${index}/evidence`,
        payload,
        facts,
        probe,
      ),
    );
    for (const [position, oid] of row.commit_oids.entries()) {
      if (!facts.commitByOid.has(oid)) {
        findings.push(
          errorFinding(
            WALK_UNKNOWN_FACT_REF,
            `interpretation/narrative/${index}/commit_oids/${position}`,
            `narrative cites commit ${oid} that is not part of the collected commit facts`,
          ),
        );
      }
    }
    const quoteFinding = checkNarrativeQuote(row, index, facts);
    if (quoteFinding !== undefined) {
      findings.push(quoteFinding);
    }
  }
  for (const [index, row] of rowsOf(interpretation.file_intents).entries()) {
    if (!facts.changedPaths.has(row.path)) {
      findings.push(
        errorFinding(
          WALK_FOCUS_UNKNOWN,
          `interpretation/file_intents/${index}/path`,
          `file intent names "${row.path}" which is not part of the change set`,
        ),
      );
    }
    findings.push(
      ...checkEvidenceList(
        row.evidence,
        `interpretation/file_intents/${index}/evidence`,
        payload,
        facts,
        probe,
      ),
    );
  }
  for (const [index, row] of rowsOf(interpretation.walkthrough).entries()) {
    for (const [position, path] of (row.paths ?? []).entries()) {
      if (!facts.changedPaths.has(path)) {
        findings.push(
          errorFinding(
            WALK_FOCUS_UNKNOWN,
            `interpretation/walkthrough/${index}/paths/${position}`,
            `walkthrough step names "${path}" which is not part of the change set`,
          ),
        );
      }
    }
    for (const [position, id] of (row.finding_ids ?? []).entries()) {
      if (!findingIds.has(id)) {
        findings.push(
          errorFinding(
            WALK_UNKNOWN_FACT_REF,
            `interpretation/walkthrough/${index}/finding_ids/${position}`,
            `walkthrough step cites finding "${id}" that does not exist`,
          ),
        );
      }
    }
  }
  for (const [index, area] of (interpretation.risk?.areas ?? []).entries()) {
    findings.push(
      ...checkEvidenceList(
        area.evidence,
        `interpretation/risk/areas/${index}/evidence`,
        payload,
        facts,
        probe,
      ),
    );
  }
  findings.push(
    ...checkEvidenceList(
      interpretation.risk?.evidence,
      'interpretation/risk/evidence',
      payload,
      facts,
      probe,
    ),
  );
  return findings;
}

const FIXTURE_BASE_OID = '1'.repeat(40);
const FIXTURE_HEAD_OID = '2'.repeat(40);
const FIXTURE_MERGE_BASE_OID = '1'.repeat(40);
const FIXTURE_REGISTRY_PATH =
  'tools/cli/visual-artifacts/src/domain/registry.ts';
const FIXTURE_TYPES_PATH =
  'tools/cli/visual-artifacts/src/domain/types/pr-walkthrough.ts';

export const prWalkthroughArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'pr-walkthrough',
  payloadSchema: PR_WALKTHROUGH_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  requiredSourceTypes: ['git-pr'],
  contentChecks: [
    {
      id: 'walkthrough-evidence',
      check: (payload, context) =>
        checkWalkthroughEvidence(
          payload as PrWalkthroughPayload,
          createWalkthroughProbe(context.workspaceRoot),
        ),
    },
  ],
  fixtures: [prWalkthroughFixture()],
});

function prWalkthroughFixture(): PrWalkthroughPayload {
  return {
    title: 'Walkthrough: artifact registry validation',
    pr: {
      platform: 'none',
      base_ref: 'main',
      head_ref: 'feat/registry',
      base_oid: FIXTURE_BASE_OID,
      head_oid: FIXTURE_HEAD_OID,
      merge_base_oid: FIXTURE_MERGE_BASE_OID,
    },
    collection: {
      adapter: 'git-pr',
      notes: ['gh facts were not collected: no pull request number was given'],
      provenance: { kind: 'verified', method: 'git-diff' },
    },
    facts: {
      diff_summary: {
        files_changed: 2,
        additions: 52,
        deletions: 3,
        commits_count: 1,
        merges_count: 0,
        binary_files: 0,
        renames: 0,
        provenance: { kind: 'verified', method: 'git-diff' },
      },
      files: {
        rows: [
          {
            path: FIXTURE_REGISTRY_PATH,
            status: 'modified',
            additions: 12,
            deletions: 3,
            binary: false,
            directory: 'tools/cli/visual-artifacts/src/domain',
            has_hunks: true,
          },
          {
            path: FIXTURE_TYPES_PATH,
            status: 'added',
            additions: 40,
            deletions: 0,
            binary: false,
            directory: 'tools/cli/visual-artifacts/src/domain/types',
            has_hunks: false,
          },
        ],
        provenance: { kind: 'verified', method: 'git-diff' },
      },
      commits: {
        rows: [
          {
            id: `c:${FIXTURE_HEAD_OID}`,
            oid: FIXTURE_HEAD_OID,
            author_name: 'Ada Lovelace',
            authored_at: '2026-12-10T09:00:00+00:00',
            subject: 'feat(visual-artifacts-cli): add pr-walkthrough type',
            body_excerpt:
              'Registers the pr-walkthrough artifact type and its git-pr collector.',
          },
        ],
        provenance: { kind: 'verified', method: 'git-log' },
      },
      focus_files: {
        rows: [
          {
            path: FIXTURE_REGISTRY_PATH,
            status: 'modified',
            truncated: false,
            hunks: [
              {
                header: '@@ -1,3 +1,4 @@',
                old_start: 1,
                old_lines: 3,
                new_start: 1,
                new_lines: 4,
                lines: [
                  {
                    t: ' ',
                    o: 1,
                    n: 1,
                    x: "import { ArtifactError } from './errors';",
                  },
                  {
                    t: '+',
                    n: 2,
                    x: "import { prWalkthroughArtifactType } from './types/pr-walkthrough';",
                  },
                  {
                    t: ' ',
                    o: 2,
                    n: 3,
                    x: "import { reportArtifactType } from './types/report';",
                  },
                  { t: ' ', o: 3, n: 4, x: '' },
                ],
              },
            ],
          },
        ],
        provenance: { kind: 'verified', method: 'diff-parse' },
      },
      gh: { collected: false, reason: 'no pull request number was given' },
    },
    interpretation: {
      executive_summary: {
        text: 'The change adds a pr-walkthrough artifact type backed by a git-pr collector; the diff is small and confined to the artifact registry layer.',
        risk_level: 'low',
        review_effort: 2,
        merge_readiness: 'needs_review',
        fact_refs: [`f:${FIXTURE_REGISTRY_PATH}`],
        provenance: { kind: 'authored', method: 'agent-reasoning' },
      },
      narrative: {
        rows: [
          {
            commit_oids: [FIXTURE_HEAD_OID],
            phase_label: 'Type registration',
            text: 'The commit registers the artifact type next to the existing report type.',
            quote:
              'Registers the pr-walkthrough artifact type and its git-pr collector.',
            evidence: [{ kind: 'commit', oid: FIXTURE_HEAD_OID }],
          },
        ],
        provenance: { kind: 'authored', method: 'agent-reasoning' },
      },
      findings: {
        rows: [
          {
            id: 'F-001',
            title: 'Registry grows without a matching collector test',
            detail:
              'The registry import lands without a dedicated collector test inside this diff.',
            severity: 'minor',
            confidence: 'medium',
            status: 'open',
            areas: ['tests'],
            evidence: [
              {
                kind: 'diff_hunk',
                path: FIXTURE_REGISTRY_PATH,
                hunk_index: 0,
              },
            ],
            fact_refs: [`c:${FIXTURE_HEAD_OID}`],
          },
        ],
        provenance: { kind: 'authored', method: 'agent-reasoning' },
      },
      open_questions: [
        'Whether a collector test lands in a follow-up commit is outside this diff.',
      ],
    },
    budget: { payload_bytes: 0, focus_bytes: 0, truncated_sections: [] },
  };
}
