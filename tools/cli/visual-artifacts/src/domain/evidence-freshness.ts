import { sha256Hex } from './sidecar';
import { isSafeEvidencePath } from './evidence';
import {
  EVIDENCE_FRESHNESS_MISSING,
  EVIDENCE_FRESHNESS_STALE,
  EVIDENCE_FRESHNESS_UNRECORDED,
} from './codes';
import type { Finding, SidecarMetadata } from './types';

export interface EvidenceFreshnessResult {
  readonly findings: readonly Finding[];
  readonly checked: number;
  readonly stale: number;
  readonly missing: number;
}

export type EvidenceFileReader = (
  relativePath: string,
) => Uint8Array | undefined;

export function checkEvidenceFreshness(
  sidecar: SidecarMetadata,
  readFile: EvidenceFileReader,
): EvidenceFreshnessResult {
  const fingerprints = sidecar.evidence_fingerprints;
  if (fingerprints === undefined) {
    return {
      findings: [
        {
          code: EVIDENCE_FRESHNESS_UNRECORDED,
          severity: 'warning',
          path: 'evidence_fingerprints',
          message:
            'sidecar records no evidence fingerprints; file evidence cited by this artifact is not re-verifiable; rebuild with the current generator to record them',
        },
      ],
      checked: 0,
      stale: 0,
      missing: 0,
    };
  }
  const findings: Finding[] = [];
  let stale = 0;
  let missing = 0;
  for (const [relativePath, recorded] of Object.entries(fingerprints).sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    if (!isSafeEvidencePath(relativePath)) {
      missing++;
      findings.push({
        code: EVIDENCE_FRESHNESS_MISSING,
        severity: 'warning',
        path: `evidence_fingerprints/${relativePath}`,
        message: `recorded evidence path "${relativePath}" is not a safe workspace-relative path; the cited file cannot be re-verified`,
      });
      continue;
    }
    const bytes = readFile(relativePath);
    if (bytes === undefined) {
      missing++;
      findings.push({
        code: EVIDENCE_FRESHNESS_MISSING,
        severity: 'warning',
        path: `evidence_fingerprints/${relativePath}`,
        message: `cited file "${relativePath}" is missing or unreadable in the current workspace; the artifact was built from a version that no longer exists`,
      });
      continue;
    }
    const actual = sha256Hex(bytes);
    if (actual !== recorded) {
      stale++;
      findings.push({
        code: EVIDENCE_FRESHNESS_STALE,
        severity: 'warning',
        path: `evidence_fingerprints/${relativePath}`,
        message: `cited file "${relativePath}" changed since the artifact was built (recorded sha256 ${recorded}, now ${actual}); the artifact may describe stale content`,
      });
    }
  }
  return {
    findings,
    checked: Object.keys(fingerprints).length,
    stale,
    missing,
  };
}
