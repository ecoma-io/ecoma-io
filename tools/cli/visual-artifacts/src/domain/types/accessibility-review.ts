import type { SchemaObject } from 'ajv/dist/types';

import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';

import {
  UI_A11Y_SEMANTICS_LINE_OUT_OF_RANGE,
  UI_A11Y_SEMANTICS_PATH_UNSAFE,
  UI_A11Y_SEMANTICS_SOURCE_MISSING,
  UI_A11Y_SEMANTICS_TOKEN_MISSING,
  UI_A11Y_VERIFICATION_NOT_EVIDENCED,
} from '../codes';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { checkEvidence, isSafeEvidencePath } from '../report-evidence';
import { ajv, formatAjvErrors } from '../schemas';
import type { EvidenceRef } from './report';
import type { ArtifactTypeEntry, ContentCheck, Finding } from '../types';

export type WcagLevel = 'A' | 'AA';

export interface WcagCriterion {
  readonly title: string;
  readonly level: WcagLevel;
}

const CRITERION_REGISTRY: Record<string, WcagCriterion> = {
  '1.1.1': { title: 'Non-text Content', level: 'A' },
  '1.2.1': { title: 'Audio-only and Video-only (Prerecorded)', level: 'A' },
  '1.2.2': { title: 'Captions (Prerecorded)', level: 'A' },
  '1.2.3': {
    title: 'Audio Description or Media Alternative (Prerecorded)',
    level: 'A',
  },
  '1.2.4': { title: 'Captions (Live)', level: 'AA' },
  '1.2.5': { title: 'Audio Description (Prerecorded)', level: 'AA' },
  '1.3.1': { title: 'Info and Relationships', level: 'A' },
  '1.3.2': { title: 'Meaningful Sequence', level: 'A' },
  '1.3.3': { title: 'Sensory Characteristics', level: 'A' },
  '1.3.4': { title: 'Orientation', level: 'AA' },
  '1.3.5': { title: 'Identify Input Purpose', level: 'AA' },
  '1.4.1': { title: 'Use of Color', level: 'A' },
  '1.4.2': { title: 'Audio Control', level: 'A' },
  '1.4.3': { title: 'Contrast (Minimum)', level: 'AA' },
  '1.4.4': { title: 'Resize Text', level: 'AA' },
  '1.4.5': { title: 'Images of Text', level: 'AA' },
  '1.4.10': { title: 'Reflow', level: 'AA' },
  '1.4.11': { title: 'Non-text Contrast', level: 'AA' },
  '1.4.12': { title: 'Text Spacing', level: 'AA' },
  '1.4.13': { title: 'Content on Hover or Focus', level: 'AA' },
  '2.1.1': { title: 'Keyboard', level: 'A' },
  '2.1.2': { title: 'No Keyboard Trap', level: 'A' },
  '2.1.4': { title: 'Character Key Shortcuts', level: 'A' },
  '2.2.1': { title: 'Timing Adjustable', level: 'A' },
  '2.2.2': { title: 'Pause, Stop, Hide', level: 'A' },
  '2.3.1': { title: 'Three Flashes or Below Threshold', level: 'A' },
  '2.4.1': { title: 'Bypass Blocks', level: 'A' },
  '2.4.2': { title: 'Page Titled', level: 'A' },
  '2.4.3': { title: 'Focus Order', level: 'A' },
  '2.4.4': { title: 'Link Purpose (In Context)', level: 'A' },
  '2.4.5': { title: 'Multiple Ways', level: 'AA' },
  '2.4.6': { title: 'Headings and Labels', level: 'AA' },
  '2.4.7': { title: 'Focus Visible', level: 'AA' },
  '2.4.11': { title: 'Focus Not Obscured (Minimum)', level: 'AA' },
  '2.5.1': { title: 'Pointer Gestures', level: 'A' },
  '2.5.2': { title: 'Pointer Cancellation', level: 'A' },
  '2.5.3': { title: 'Label in Name', level: 'A' },
  '2.5.4': { title: 'Motion Actuation', level: 'A' },
  '2.5.7': { title: 'Dragging Movements', level: 'AA' },
  '2.5.8': { title: 'Target Size (Minimum)', level: 'AA' },
  '3.1.1': { title: 'Language of Page', level: 'A' },
  '3.1.2': { title: 'Language of Parts', level: 'AA' },
  '3.2.1': { title: 'On Focus', level: 'A' },
  '3.2.2': { title: 'On Input', level: 'A' },
  '3.2.3': { title: 'Consistent Navigation', level: 'AA' },
  '3.2.4': { title: 'Consistent Identification', level: 'AA' },
  '3.2.6': { title: 'Consistent Help', level: 'A' },
  '3.3.1': { title: 'Error Identification', level: 'A' },
  '3.3.2': { title: 'Labels or Instructions', level: 'A' },
  '3.3.3': { title: 'Error Suggestion', level: 'AA' },
  '3.3.4': { title: 'Error Prevention (Legal, Financial, Data)', level: 'AA' },
  '3.3.7': { title: 'Redundant Entry', level: 'A' },
  '3.3.8': { title: 'Accessible Authentication (Minimum)', level: 'AA' },
  '4.1.2': { title: 'Name, Role, Value', level: 'A' },
  '4.1.3': { title: 'Status Messages', level: 'AA' },
};

export function wcagCriterion(id: string): WcagCriterion | undefined {
  return CRITERION_REGISTRY[id];
}

export function wcagCriterionIds(): string[] {
  return Object.keys(CRITERION_REGISTRY).sort();
}

export interface A11ySemanticsSource {
  readonly path: string;
  readonly lineRange?: readonly [number, number];
}

export interface A11ySemantics {
  readonly id: string;
  readonly part: string;
  readonly claim: string;
  readonly expect: readonly string[];
  readonly source: A11ySemanticsSource;
}

export type A11yAspect = 'focus' | 'keyboard' | 'contrast';

export type A11yVerificationResult = 'pass' | 'fail';

export interface A11yVerification {
  readonly id: string;
  readonly aspect: A11yAspect;
  readonly method: string;
  readonly result: A11yVerificationResult;
  readonly evidence: readonly EvidenceRef[];
}

export type A11ySeverity = 'critical' | 'serious' | 'moderate' | 'minor';

export type A11yStatus = 'confirmed' | 'potential' | 'resolved';

export interface A11yFinding {
  readonly id: string;
  readonly title: string;
  readonly criteria: readonly string[];
  readonly severity: A11ySeverity;
  readonly status: A11yStatus;
  readonly summary: string;
  readonly resolution?: string;
  readonly verification?: readonly string[];
  readonly evidence: readonly EvidenceRef[];
}

export interface AccessibilityReviewPayload {
  readonly title: string;
  readonly lang?: string;
  readonly subject: string;
  readonly summary: string;
  readonly criteria: readonly string[];
  readonly semantics: readonly A11ySemantics[];
  readonly verification: readonly A11yVerification[];
  readonly findings: readonly A11yFinding[];
}

const SEMANTICS_SOURCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    lineRange: {
      type: 'array',
      minItems: 2,
      maxItems: 2,
      items: { type: 'integer', minimum: 1 },
    },
  },
  required: ['path'],
  additionalProperties: false,
};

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
    symbol: {
      type: 'string',
      pattern: '^[A-Za-z_][A-Za-z0-9_.]*$',
      maxLength: 200,
    },
    detail: { type: 'string', minLength: 1, maxLength: 1000 },
  },
  required: ['kind', 'ref'],
  additionalProperties: false,
  allOf: [
    {
      if: { properties: { symbol: { type: 'string' } }, required: ['symbol'] },
      then: { properties: { kind: { const: 'file' } } },
    },
  ],
};

const SEMANTICS_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 64 },
    part: { type: 'string', minLength: 1, maxLength: 200 },
    claim: { type: 'string', minLength: 1, maxLength: 2000 },
    expect: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 200 },
      uniqueItems: true,
    },
    source: SEMANTICS_SOURCE_SCHEMA,
  },
  required: ['id', 'part', 'claim', 'expect', 'source'],
  additionalProperties: false,
};

const VERIFICATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 64 },
    aspect: { type: 'string', enum: ['focus', 'keyboard', 'contrast'] },
    method: { type: 'string', minLength: 1, maxLength: 600 },
    result: { type: 'string', enum: ['pass', 'fail'] },
    evidence: { type: 'array', minItems: 1, items: EVIDENCE_SCHEMA },
  },
  required: ['id', 'aspect', 'method', 'result', 'evidence'],
  additionalProperties: false,
};

const FINDING_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 64 },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    criteria: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'string',
        pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$',
        maxLength: 12,
      },
      uniqueItems: true,
    },
    severity: {
      type: 'string',
      enum: ['critical', 'serious', 'moderate', 'minor'],
    },
    status: { type: 'string', enum: ['confirmed', 'potential', 'resolved'] },
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    resolution: { type: 'string', minLength: 1, maxLength: 4000 },
    verification: {
      type: 'array',
      items: {
        type: 'string',
        pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
        maxLength: 64,
      },
      uniqueItems: true,
    },
    evidence: { type: 'array', minItems: 1, items: EVIDENCE_SCHEMA },
  },
  required: [
    'id',
    'title',
    'criteria',
    'severity',
    'status',
    'summary',
    'evidence',
  ],
  additionalProperties: false,
};

export const ACCESSIBILITY_REVIEW_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    lang: {
      type: 'string',
      pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$',
      maxLength: 35,
    },
    subject: { type: 'string', minLength: 1, maxLength: 300 },
    summary: { type: 'string', minLength: 1, maxLength: 4000 },
    criteria: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'string',
        pattern: '^[0-9]+\\.[0-9]+\\.[0-9]+$',
        maxLength: 12,
      },
      uniqueItems: true,
    },
    semantics: { type: 'array', items: SEMANTICS_SCHEMA },
    verification: {
      type: 'array',
      minItems: 1,
      items: VERIFICATION_SCHEMA,
    },
    findings: { type: 'array', items: FINDING_SCHEMA },
  },
  required: [
    'title',
    'subject',
    'summary',
    'criteria',
    'verification',
    'findings',
  ],
  additionalProperties: false,
};

const COMMIT_PATTERN = /^[0-9a-f]{7,40}$/i;
const URL_PATTERN = /^https?:\/\//i;

function validateEvidenceRef(base: string, evidence: EvidenceRef): void {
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

function validateReviewReferences(payload: AccessibilityReviewPayload): void {
  const criteria = new Set(payload.criteria);
  for (const id of payload.criteria) {
    const registered = CRITERION_REGISTRY[id];
    if (registered === undefined) {
      throw new ArtifactError(
        `criteria criterion "${id}" is not in the WCAG 2.2 A+AA registry (known: ${wcagCriterionIds().join(', ')})`,
      );
    }
  }
  const verificationIds = new Set<string>();
  for (const [index, entry] of payload.verification.entries()) {
    if (verificationIds.has(entry.id)) {
      throw new ArtifactError(
        `verification/${index}/id verification id "${entry.id}" is used more than once`,
      );
    }
    verificationIds.add(entry.id);
    for (const [evidenceIndex, evidence] of entry.evidence.entries()) {
      validateEvidenceRef(
        `verification/${entry.id}/evidence/${evidenceIndex}`,
        evidence,
      );
    }
  }
  const covered = new Set(payload.verification.map((entry) => entry.aspect));
  for (const aspect of ['focus', 'keyboard', 'contrast'] as const) {
    if (!covered.has(aspect)) {
      throw new ArtifactError(
        `verification is missing required aspect "${aspect}"; every review must evidence focus, keyboard and contrast`,
      );
    }
  }
  const explained = new Set(
    payload.findings.flatMap((finding) => finding.verification ?? []),
  );
  for (const entry of payload.verification) {
    if (entry.result === 'fail' && !explained.has(entry.id)) {
      throw new ArtifactError(
        `verification/${entry.id} result "fail" must be referenced by at least one finding`,
      );
    }
  }
  const findingIds = new Set<string>();
  for (const [index, finding] of payload.findings.entries()) {
    if (findingIds.has(finding.id)) {
      throw new ArtifactError(
        `findings/${index}/id finding id "${finding.id}" is used more than once`,
      );
    }
    findingIds.add(finding.id);
    for (const criterion of finding.criteria) {
      if (!criteria.has(criterion)) {
        throw new ArtifactError(
          `findings/${index}/criteria references criterion "${criterion}" that is not in the claimed criteria list`,
        );
      }
    }
    if (finding.status === 'resolved' && finding.resolution === undefined) {
      throw new ArtifactError(
        `findings/${index} status "resolved" requires a "resolution"`,
      );
    }
    for (const verificationId of finding.verification ?? []) {
      if (!verificationIds.has(verificationId)) {
        throw new ArtifactError(
          `findings/${index}/verification references verification "${verificationId}" which does not exist`,
        );
      }
    }
    for (const [evidenceIndex, evidence] of finding.evidence.entries()) {
      validateEvidenceRef(
        `findings/${finding.id}/evidence/${evidenceIndex}`,
        evidence,
      );
    }
  }
}

const validateAccessibilityReviewPayload =
  ajv.compile<AccessibilityReviewPayload>(ACCESSIBILITY_REVIEW_PAYLOAD_SCHEMA);

export function parseAccessibilityReviewPayload(
  value: unknown,
): AccessibilityReviewPayload {
  if (!validateAccessibilityReviewPayload(value)) {
    throw new ArtifactError(
      `accessibility-review payload does not match its schema: ${formatAjvErrors(validateAccessibilityReviewPayload.errors)}`,
    );
  }
  validateReviewReferences(value);
  return value;
}

function outsideRoot(base: string, candidate: string): boolean {
  const rel = relative(base, candidate);
  return rel === '' || rel.startsWith('..') || isAbsolute(rel);
}

function readWithinRoot(
  workspaceRoot: string,
  relativePath: string,
): string | undefined {
  if (!isSafeEvidencePath(relativePath)) {
    return undefined;
  }
  const root = resolve(workspaceRoot);
  let realRoot: string;
  try {
    realRoot = realpathSync(root);
  } catch {
    realRoot = root;
  }
  const absolute = resolve(root, relativePath);
  if (outsideRoot(root, absolute)) {
    return undefined;
  }
  let real: string;
  try {
    real = realpathSync(absolute);
  } catch {
    return undefined;
  }
  if (outsideRoot(realRoot, real)) {
    return undefined;
  }
  try {
    return readFileSync(real, 'utf8');
  } catch {
    return undefined;
  }
}

function semanticsFindings(
  payload: AccessibilityReviewPayload,
  workspaceRoot: string,
): Finding[] {
  const findings: Finding[] = [];
  const probe = createEvidenceProbe(workspaceRoot);
  for (const [index, entry] of payload.semantics.entries()) {
    const path = `semantics/${index}`;
    if (!isSafeEvidencePath(entry.source.path)) {
      findings.push({
        code: UI_A11Y_SEMANTICS_PATH_UNSAFE,
        severity: 'error',
        path,
        message: `semantics source "${entry.source.path}" must stay inside the workspace`,
      });
      continue;
    }
    const content = readWithinRoot(workspaceRoot, entry.source.path);
    if (content === undefined) {
      findings.push({
        code: UI_A11Y_SEMANTICS_SOURCE_MISSING,
        severity: 'error',
        path,
        message: `semantics source "${entry.source.path}" does not exist under the workspace root`,
      });
      continue;
    }
    const lineRange = entry.source.lineRange;
    if (lineRange !== undefined) {
      const lines = probe.lineCount(entry.source.path);
      if (lines !== undefined) {
        if (lineRange[0] > lineRange[1] || lineRange[1] > lines) {
          findings.push({
            code: UI_A11Y_SEMANTICS_LINE_OUT_OF_RANGE,
            severity: 'error',
            path,
            message: `semantics line range ${lineRange[0]}-${lineRange[1]} is outside "${entry.source.path}" (${lines} lines)`,
          });
        }
      }
    }
    for (const token of entry.expect) {
      if (!content.includes(token)) {
        findings.push({
          code: UI_A11Y_SEMANTICS_TOKEN_MISSING,
          severity: 'error',
          path,
          message: `claim of "${entry.id}" is not backed by "${entry.source.path}": token "${token}" does not appear in the source`,
        });
      }
    }
  }
  return findings;
}

function evidenceFindings(
  payload: AccessibilityReviewPayload,
  workspaceRoot: string,
): Finding[] {
  const findings: Finding[] = [];
  const probe = createEvidenceProbe(workspaceRoot);
  for (const entry of payload.verification) {
    if (entry.evidence.every((evidence) => evidence.kind !== 'file')) {
      findings.push({
        code: UI_A11Y_VERIFICATION_NOT_EVIDENCED,
        severity: 'error',
        path: `verification/${entry.id}`,
        message: `verification "${entry.id}" (${entry.aspect}) needs at least one file evidence reference`,
      });
    }
    for (const [index, evidence] of entry.evidence.entries()) {
      findings.push(
        ...checkEvidence('verification', entry.id, index, evidence, probe),
      );
    }
  }
  for (const finding of payload.findings) {
    for (const [index, evidence] of finding.evidence.entries()) {
      findings.push(
        ...checkEvidence('findings', finding.id, index, evidence, probe),
      );
    }
  }
  return findings;
}

const semanticsCheck: ContentCheck = {
  id: 'accessibility-review-semantics-backing',
  check: (payload, context) =>
    semanticsFindings(
      payload as AccessibilityReviewPayload,
      context.workspaceRoot,
    ),
};

const evidenceCheck: ContentCheck = {
  id: 'accessibility-review-evidence-resolution',
  check: (payload, context) =>
    evidenceFindings(
      payload as AccessibilityReviewPayload,
      context.workspaceRoot,
    ),
};

function accessibilityReviewFixture(): AccessibilityReviewPayload {
  return {
    title: 'Dialog primitive accessibility fixture',
    lang: 'en',
    subject: 'EcomaDialog (libs/ui/primitives/dialog)',
    summary:
      'Keyboard and focus behavior is implemented by reka-ui Dialog parts; contrast comes from tokens.',
    criteria: ['2.1.1', '2.4.7', '1.4.3', '1.4.11', '4.1.2'],
    semantics: [
      {
        id: 'dialog-reka-parts',
        part: 'Dialog implementation',
        claim:
          'Focus trap, Escape handling and aria wiring come from reka-ui Dialog primitives.',
        expect: ['reka-ui', 'DialogContent', 'aria-describedby'],
        source: {
          path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
          lineRange: [1, 67],
        },
      },
    ],
    verification: [
      {
        id: 'focus-order',
        aspect: 'focus',
        method: 'Source inspection of reka-ui DialogContent focus wiring.',
        result: 'pass',
        evidence: [
          {
            kind: 'file',
            ref: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
            path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
            line: 1,
          },
        ],
      },
      {
        id: 'keyboard-escape',
        aspect: 'keyboard',
        method: 'Source inspection of reka-ui Escape and tab semantics.',
        result: 'pass',
        evidence: [
          {
            kind: 'file',
            ref: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
            path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
            line: 1,
          },
        ],
      },
      {
        id: 'contrast-tokens',
        aspect: 'contrast',
        method:
          'Foreground/background pairs come from token pairs reviewed in the token catalog.',
        result: 'pass',
        evidence: [
          {
            kind: 'file',
            ref: 'libs/foundation/ui-foundation/src/styles/foundation.css',
            path: 'libs/foundation/ui-foundation/src/styles/foundation.css',
            line: 1,
          },
        ],
      },
    ],
    findings: [],
  };
}

export const accessibilityReviewArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'accessibility-review',
    payloadSchema: ACCESSIBILITY_REVIEW_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    contentChecks: [semanticsCheck, evidenceCheck],
    fixtures: [accessibilityReviewFixture()],
  });
