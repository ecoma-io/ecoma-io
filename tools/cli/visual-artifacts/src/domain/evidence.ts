import type { Finding } from './types';

import {
  REPORT_EVIDENCE_ARTIFACT_MISSING,
  REPORT_EVIDENCE_COMMIT_UNKNOWN,
  REPORT_EVIDENCE_COMMIT_UNVERIFIED,
  REPORT_EVIDENCE_FILE_MISSING,
  REPORT_EVIDENCE_LINE_OUT_OF_RANGE,
  REPORT_EVIDENCE_PATH_UNSAFE,
  REPORT_EVIDENCE_UNREADABLE,
} from './codes';

export type EvidenceKind =
  'file' | 'commit' | 'command' | 'url' | 'artifact' | 'observation';

export interface EvidenceRef {
  readonly kind: EvidenceKind;
  readonly ref: string;
  readonly path?: string;
  readonly line?: number;
  readonly detail?: string;
  readonly sourceId?: string;
  readonly quote?: string;
}

export interface EvidenceProbe {
  fileExists(relativePath: string): boolean;
  lineCount(relativePath: string): number | undefined;
  commitExists(ref: string): boolean | 'unknown';
}

export interface EvidenceRecord {
  readonly id: string;
  readonly evidence: readonly EvidenceRef[];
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

export function evidenceFindingPath(findingId: string, index: number): string {
  return `findings/${findingId}/evidence/${index}`;
}

export function evidenceRecordPath(
  label: string,
  recordId: string,
  index: number,
): string {
  return `${label}/${recordId}/evidence/${index}`;
}

function checkFileEvidence(
  evidence: EvidenceRef,
  probe: EvidenceProbe,
  path: string,
): Finding[] {
  const filePath = evidence.path ?? evidence.ref;
  if (!isSafeEvidencePath(filePath)) {
    return [
      {
        code: REPORT_EVIDENCE_PATH_UNSAFE,
        severity: 'error',
        path,
        message: `evidence path "${filePath}" must stay inside the workspace`,
      },
    ];
  }
  if (!probe.fileExists(filePath)) {
    return [
      {
        code: REPORT_EVIDENCE_FILE_MISSING,
        severity: 'error',
        path,
        message: `evidence file "${filePath}" does not exist under the workspace root`,
      },
    ];
  }
  if (evidence.line === undefined) {
    return [];
  }
  const lines = probe.lineCount(filePath);
  if (lines === undefined) {
    return [
      {
        code: REPORT_EVIDENCE_UNREADABLE,
        severity: 'warning',
        path,
        message: `evidence file "${filePath}" could not be read to verify line ${evidence.line}`,
      },
    ];
  }
  if (evidence.line > lines) {
    return [
      {
        code: REPORT_EVIDENCE_LINE_OUT_OF_RANGE,
        severity: 'error',
        path,
        message: `evidence line ${evidence.line} is beyond the end of "${filePath}" (${lines} lines)`,
      },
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
        {
          code: REPORT_EVIDENCE_PATH_UNSAFE,
          severity: 'error',
          path,
          message: `evidence artifact "${artifactPath}" must stay inside the workspace`,
        },
      ];
    }
    if (!probe.fileExists(artifactPath)) {
      return [
        {
          code: REPORT_EVIDENCE_ARTIFACT_MISSING,
          severity: 'error',
          path,
          message: `evidence artifact "${artifactPath}" does not exist under the workspace root`,
        },
      ];
    }
    return [];
  }
  if (evidence.kind === 'commit') {
    const state = probe.commitExists(evidence.ref);
    if (state === false) {
      return [
        {
          code: REPORT_EVIDENCE_COMMIT_UNKNOWN,
          severity: 'error',
          path,
          message: `evidence commit "${evidence.ref}" is not present in this repository`,
        },
      ];
    }
    if (state === 'unknown') {
      return [
        {
          code: REPORT_EVIDENCE_COMMIT_UNVERIFIED,
          severity: 'warning',
          path,
          message: `evidence commit "${evidence.ref}" could not be verified because git is unavailable`,
        },
      ];
    }
  }
  return [];
}

export function checkEvidence(
  recordId: string,
  index: number,
  evidence: EvidenceRef,
  probe: EvidenceProbe,
): Finding[] {
  return checkEvidenceAt(evidenceFindingPath(recordId, index), evidence, probe);
}

export function checkEvidenceRefs(
  records: readonly EvidenceRecord[],
  probe: EvidenceProbe,
  label = 'findings',
): Finding[] {
  const findings: Finding[] = [];
  for (const record of records) {
    for (const [index, evidence] of record.evidence.entries()) {
      findings.push(
        ...checkEvidenceAt(
          evidenceRecordPath(label, record.id, index),
          evidence,
          probe,
        ),
      );
    }
  }
  return findings;
}
