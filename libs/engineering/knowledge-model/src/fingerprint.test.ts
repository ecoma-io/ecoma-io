import {
  checkEvidenceFreshness,
  normalizeSource,
  sourceFingerprint,
} from './fingerprint.ts';
import { describe, expect, it } from 'vitest';

describe('normalizeSource', () => {
  it('removes line-ending, trailing whitespace and blank-line churn', () => {
    const windows = 'line one  \r\n\r\n\r\nline two\t\r\n';
    const unix = '\nline one\n\nline two\n';

    expect(normalizeSource(windows)).toBe('line one\n\nline two');
    expect(normalizeSource(unix)).toBe(normalizeSource(windows));
  });

  it('strips a byte-order mark', () => {
    expect(normalizeSource(String.fromCharCode(0xfeff) + 'code')).toBe('code');
  });
});

describe('sourceFingerprint', () => {
  it('ignores formatting-only changes', () => {
    const original = 'const answer = 42;\r\nconst name = "x";  \r\n';
    const reformatted = 'const answer = 42;\nconst name = "x";\n';

    expect(sourceFingerprint(original)).toBe(sourceFingerprint(reformatted));
  });

  it('changes when the content changes', () => {
    expect(sourceFingerprint('const answer = 42;')).not.toBe(
      sourceFingerprint('const answer = 43;'),
    );
  });
});

describe('checkEvidenceFreshness', () => {
  const base = {
    artifactFingerprint: 'a',
    recordedFingerprint: 'a',
    evidenceSha256: 'b',
    recordedEvidenceSha256: 'b',
  };

  it('accepts matching fingerprints', () => {
    expect(checkEvidenceFreshness(base)).toEqual({
      stale: false,
      reason: null,
    });
  });

  it('flags a changed artifact', () => {
    expect(
      checkEvidenceFreshness({ ...base, artifactFingerprint: 'changed' }),
    ).toEqual({
      stale: true,
      reason: 'Artifact content changed after the evidence was recorded.',
    });
  });

  it('flags tampered evidence', () => {
    expect(
      checkEvidenceFreshness({ ...base, evidenceSha256: 'tampered' }),
    ).toEqual({
      stale: true,
      reason: 'Evidence file changed after it was recorded.',
    });
  });
});
