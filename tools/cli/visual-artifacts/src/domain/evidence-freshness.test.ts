import { describe, expect, it } from 'vitest';

import { checkEvidenceFreshness } from './evidence-freshness';
import { sha256Hex } from './sidecar';
import type { SidecarMetadata } from './types';

const DIGEST = 'a'.repeat(64);
const ORIGINAL_BYTES = new TextEncoder().encode('original content');
const ORIGINAL_DIGEST = sha256Hex(ORIGINAL_BYTES);

function sidecar(
  evidenceFingerprints?: Record<string, string>,
): SidecarMetadata {
  return {
    schema_version: 1,
    artifact_type: 'report',
    generator: 'visual-artifacts',
    generator_version: '0.5.0',
    payload_schema_version: 1,
    created_at: '2026-12-11T00:00:00.000Z',
    output: 'report.html',
    output_sha256: 'b'.repeat(64),
    source_fingerprints: {},
    sources: [],
    formats: [
      {
        format_id: 'html',
        validated: true,
        findings_summary: { errors: 0, warnings: 0 },
      },
    ],
    ...(evidenceFingerprints === undefined
      ? {}
      : { evidence_fingerprints: evidenceFingerprints }),
  };
}

describe('checkEvidenceFreshness', () => {
  it('reports nothing for a workspace file that still matches its recorded digest', () => {
    const result = checkEvidenceFreshness(
      sidecar({ 'src/domain/sidecar.ts': ORIGINAL_DIGEST }),
      () => ORIGINAL_BYTES,
    );
    expect(result.findings).toEqual([]);
    expect(result).toMatchObject({ checked: 1, stale: 0, missing: 0 });
  });

  it('flags a workspace file whose content changed since the build', () => {
    const result = checkEvidenceFreshness(
      sidecar({ 'src/domain/sidecar.ts': DIGEST }),
      () => new TextEncoder().encode('different bytes'),
    );
    expect(result).toMatchObject({ checked: 1, stale: 1, missing: 0 });
    expect(result.findings[0]).toMatchObject({
      code: 'VA-EVIDENCE-FRESHNESS-STALE',
      severity: 'warning',
      path: 'evidence_fingerprints/src/domain/sidecar.ts',
    });
    expect(result.findings[0]?.message).toContain('changed since the artifact');
  });

  it('flags a cited file that is missing or unreadable in the workspace', () => {
    const result = checkEvidenceFreshness(
      sidecar({ 'gone.ts': DIGEST }),
      () => undefined,
    );
    expect(result).toMatchObject({ checked: 1, stale: 0, missing: 1 });
    expect(result.findings[0]).toMatchObject({
      code: 'VA-EVIDENCE-FRESHNESS-MISSING',
      severity: 'warning',
    });
    expect(result.findings[0]?.message).toContain('no longer exists');
  });

  it('treats a recorded path that leaves the workspace as unverifiable', () => {
    const result = checkEvidenceFreshness(
      sidecar({ '../escape.ts': DIGEST }),
      () => new TextEncoder().encode(DIGEST),
    );
    expect(result).toMatchObject({ checked: 1, missing: 1, stale: 0 });
    expect(result.findings[0]?.message).toContain(
      'not a safe workspace-relative path',
    );
  });

  it('warns that an unrecorded sidecar cannot be re-verified', () => {
    const result = checkEvidenceFreshness(sidecar(), () => undefined);
    expect(result).toMatchObject({ checked: 0, stale: 0, missing: 0 });
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      code: 'VA-EVIDENCE-FRESHNESS-UNRECORDED',
      severity: 'warning',
      path: 'evidence_fingerprints',
    });
  });
});
