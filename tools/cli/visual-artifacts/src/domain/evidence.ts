import type { SchemaObject } from 'ajv/dist/types';

import {
  REPORT_EVIDENCE_ARTIFACT_MISSING,
  REPORT_EVIDENCE_COMMIT_UNKNOWN,
  REPORT_EVIDENCE_COMMIT_UNVERIFIED,
  REPORT_EVIDENCE_FILE_MISSING,
  REPORT_EVIDENCE_LINE_OUT_OF_RANGE,
  REPORT_EVIDENCE_PATH_UNSAFE,
  REPORT_EVIDENCE_SYMBOL_UNKNOWN,
  REPORT_EVIDENCE_SYMBOL_UNVERIFIED,
  REPORT_EVIDENCE_UNREADABLE,
  RESEARCH_SOURCE_CAPTURE_MISSING,
  RESEARCH_SOURCE_CAPTURE_UNSAFE,
  RESEARCH_SOURCE_CLASS_MISMATCH,
  RESEARCH_SOURCE_UNPROVENANCED,
  RESEARCH_SOURCE_UNUSED,
} from './codes';
import type { Finding } from './types';

export type EvidenceKind =
  'file' | 'commit' | 'command' | 'url' | 'artifact' | 'observation';

export type SourceKind = EvidenceKind;

export type SourceClassification =
  'primary' | 'external' | 'testimonial' | 'derived';

export interface EvidenceRef {
  readonly kind: EvidenceKind;
  readonly ref: string;
  readonly path?: string;
  readonly line?: number;
  readonly symbol?: string;
  readonly detail?: string;
  readonly sourceId?: string;
  readonly quote?: string;
}

export interface SourceProvenance {
  readonly retrievedAt?: string;
  readonly contentSha256?: string;
  readonly captureNote?: string;
}

export interface SourceRecord {
  readonly id: string;
  readonly kind: SourceKind;
  readonly ref: string;
  readonly title?: string;
  readonly classification: SourceClassification;
  readonly provenance?: SourceProvenance;
}

export const SOURCE_CLASSIFICATION_BY_KIND: Record<
  SourceKind,
  SourceClassification
> = {
  file: 'primary',
  commit: 'primary',
  artifact: 'primary',
  url: 'external',
  observation: 'testimonial',
  command: 'derived',
};

export const EVIDENCE_SCHEMA_V2: SchemaObject = {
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
    sourceId: {
      type: 'string',
      pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
      maxLength: 64,
    },
    quote: { type: 'string', minLength: 1, maxLength: 500 },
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

const SOURCE_PROVENANCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    retrievedAt: { type: 'string', minLength: 1, maxLength: 64 },
    contentSha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    captureNote: { type: 'string', minLength: 1, maxLength: 300 },
  },
  required: [],
  additionalProperties: false,
};

export const SOURCE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
      maxLength: 64,
    },
    kind: {
      type: 'string',
      enum: ['file', 'commit', 'command', 'url', 'artifact', 'observation'],
    },
    ref: { type: 'string', minLength: 1, maxLength: 1000 },
    title: { type: 'string', minLength: 1, maxLength: 300 },
    classification: {
      type: 'string',
      enum: ['primary', 'external', 'testimonial', 'derived'],
    },
    provenance: SOURCE_PROVENANCE_SCHEMA,
  },
  required: ['id', 'kind', 'ref', 'classification'],
  additionalProperties: false,
};

export const SOURCE_REGISTRY_SCHEMA: SchemaObject = {
  type: 'array',
  minItems: 1,
  items: SOURCE_SCHEMA,
};

export interface EvidenceProbe {
  fileExists(relativePath: string): boolean;
  lineCount(relativePath: string): number | undefined;
  commitExists(ref: string): boolean | 'unknown';
  declaresSymbol(relativePath: string, symbol: string): boolean | undefined;
}

const WINDOWS_DRIVE_PATTERN = /^[A-Za-z]:[\\/]/;

export function isSafeEvidencePath(relativePath: string): boolean {
  if (relativePath === '' || relativePath.startsWith('/')) {
    return false;
  }
  if (WINDOWS_DRIVE_PATTERN.test(relativePath)) {
    return false;
  }
  return relativePath
    .split('/')
    .every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

function finding(
  code: string,
  severity: Finding['severity'],
  path: string,
  message: string,
): Finding {
  return { code, severity, path, message };
}

function checkFileEvidence(
  evidence: EvidenceRef,
  probe: EvidenceProbe,
  path: string,
): Finding[] {
  const filePath = evidence.path ?? evidence.ref;
  if (!isSafeEvidencePath(filePath)) {
    return [
      finding(
        REPORT_EVIDENCE_PATH_UNSAFE,
        'error',
        path,
        `evidence path "${filePath}" must stay inside the workspace`,
      ),
    ];
  }
  if (!probe.fileExists(filePath)) {
    return [
      finding(
        REPORT_EVIDENCE_FILE_MISSING,
        'error',
        path,
        `evidence file "${filePath}" does not exist under the workspace root`,
      ),
    ];
  }
  if (evidence.line === undefined) {
    return checkSymbol(evidence, probe, path, filePath);
  }
  const lines = probe.lineCount(filePath);
  if (lines === undefined) {
    return [
      finding(
        REPORT_EVIDENCE_UNREADABLE,
        'warning',
        path,
        `evidence file "${filePath}" could not be read to verify line ${evidence.line}`,
      ),
    ];
  }
  if (evidence.line > lines) {
    return [
      finding(
        REPORT_EVIDENCE_LINE_OUT_OF_RANGE,
        'error',
        path,
        `evidence line ${evidence.line} is beyond the end of "${filePath}" (${lines} lines)`,
      ),
    ];
  }
  return checkSymbol(evidence, probe, path, filePath);
}

function checkSymbol(
  evidence: EvidenceRef,
  probe: EvidenceProbe,
  path: string,
  filePath: string,
): Finding[] {
  if (evidence.symbol === undefined) {
    return [];
  }
  const declared = probe.declaresSymbol(filePath, evidence.symbol);
  if (declared === undefined) {
    return [
      finding(
        REPORT_EVIDENCE_SYMBOL_UNVERIFIED,
        'warning',
        path,
        `evidence file "${filePath}" could not be read or parsed to verify symbol "${evidence.symbol}"`,
      ),
    ];
  }
  if (!declared) {
    return [
      finding(
        REPORT_EVIDENCE_SYMBOL_UNKNOWN,
        'error',
        path,
        `evidence symbol "${evidence.symbol}" is not declared in "${filePath}"`,
      ),
    ];
  }
  return [];
}

export function checkEvidenceAt(
  path: string,
  evidence: EvidenceRef,
  probe: EvidenceProbe,
): Finding[] {
  if (evidence.kind === 'file') {
    return checkFileEvidence(evidence, probe, path);
  }
  if (evidence.kind === 'artifact') {
    const artifactPath = evidence.ref;
    if (!isSafeEvidencePath(artifactPath)) {
      return [
        finding(
          REPORT_EVIDENCE_PATH_UNSAFE,
          'error',
          path,
          `evidence artifact "${artifactPath}" must stay inside the workspace`,
        ),
      ];
    }
    if (!probe.fileExists(artifactPath)) {
      return [
        finding(
          REPORT_EVIDENCE_ARTIFACT_MISSING,
          'error',
          path,
          `evidence artifact "${artifactPath}" does not exist under the workspace root`,
        ),
      ];
    }
    return [];
  }
  if (evidence.kind === 'commit') {
    const state = probe.commitExists(evidence.ref);
    if (state === false) {
      return [
        finding(
          REPORT_EVIDENCE_COMMIT_UNKNOWN,
          'error',
          path,
          `evidence commit "${evidence.ref}" is not present in this repository`,
        ),
      ];
    }
    if (state === 'unknown') {
      return [
        finding(
          REPORT_EVIDENCE_COMMIT_UNVERIFIED,
          'warning',
          path,
          `evidence commit "${evidence.ref}" could not be verified because git is unavailable`,
        ),
      ];
    }
  }
  return [];
}

export function checkEvidence(
  containerLabel: string,
  entityId: string,
  index: number,
  evidence: EvidenceRef,
  probe: EvidenceProbe,
): Finding[] {
  return checkEvidenceAt(
    `${containerLabel}/${entityId}/evidence/${index}`,
    evidence,
    probe,
  );
}

export interface EvidenceGroup {
  readonly containerLabel: string;
  readonly entityId: string;
  readonly evidence: readonly EvidenceRef[];
}

export function checkEvidenceGroups(
  groups: readonly EvidenceGroup[],
  probe: EvidenceProbe,
): Finding[] {
  const findings: Finding[] = [];
  for (const group of groups) {
    for (const [index, evidence] of group.evidence.entries()) {
      findings.push(
        ...checkEvidence(
          group.containerLabel,
          group.entityId,
          index,
          evidence,
          probe,
        ),
      );
    }
  }
  return findings;
}

export function collectReferencedSourceIds(
  groups: readonly EvidenceGroup[],
): Set<string> {
  const referenced = new Set<string>();
  for (const group of groups) {
    for (const evidence of group.evidence) {
      if (evidence.sourceId !== undefined) {
        referenced.add(evidence.sourceId);
      }
    }
  }
  return referenced;
}

export function checkSourceRegistry(
  sources: readonly SourceRecord[],
  referencedSourceIds: ReadonlySet<string>,
  probe: EvidenceProbe,
): Finding[] {
  const findings: Finding[] = [];
  for (const [index, source] of sources.entries()) {
    const path = `sources/${index}`;
    const expected = SOURCE_CLASSIFICATION_BY_KIND[source.kind];
    if (source.classification !== expected) {
      findings.push(
        finding(
          RESEARCH_SOURCE_CLASS_MISMATCH,
          'error',
          `${path}/classification`,
          `source "${source.id}" kind "${source.kind}" must be classified "${expected}", not "${source.classification}"`,
        ),
      );
    }
    if (!referencedSourceIds.has(source.id)) {
      findings.push(
        finding(
          RESEARCH_SOURCE_UNUSED,
          'warning',
          path,
          `source "${source.id}" is registered but not cited by any evidence entry`,
        ),
      );
    }
    if (
      source.kind === 'url' &&
      source.provenance?.contentSha256 === undefined
    ) {
      findings.push(
        finding(
          RESEARCH_SOURCE_UNPROVENANCED,
          'warning',
          `${path}/provenance`,
          `url source "${source.id}" has no captured content digest; record provenance.contentSha256 at authoring time`,
        ),
      );
    }
    const captureNote = source.provenance?.captureNote;
    if (captureNote !== undefined) {
      if (!isSafeEvidencePath(captureNote)) {
        findings.push(
          finding(
            RESEARCH_SOURCE_CAPTURE_UNSAFE,
            'error',
            `${path}/provenance/captureNote`,
            `capture note "${captureNote}" must stay inside the workspace`,
          ),
        );
      } else if (!probe.fileExists(captureNote)) {
        findings.push(
          finding(
            RESEARCH_SOURCE_CAPTURE_MISSING,
            'error',
            `${path}/provenance/captureNote`,
            `capture note "${captureNote}" does not exist under the workspace root`,
          ),
        );
      }
    }
  }
  return findings;
}

export function collectFileEvidencePaths(payload: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item);
      }
      return;
    }
    if (typeof value !== 'object' || value === null) {
      return;
    }
    const record = value as Record<string, unknown>;
    const kind = record.kind;
    const ref = record.ref;
    if (typeof ref === 'string' && (kind === 'file' || kind === 'artifact')) {
      const path =
        kind === 'file' && typeof record.path === 'string' ? record.path : ref;
      if (isSafeEvidencePath(path)) {
        found.add(path);
      }
    }
    const captureNote = record.captureNote;
    if (typeof captureNote === 'string' && isSafeEvidencePath(captureNote)) {
      found.add(captureNote);
    }
    for (const child of Object.values(record)) {
      visit(child);
    }
  };
  visit(payload);
  return [...found].sort();
}
