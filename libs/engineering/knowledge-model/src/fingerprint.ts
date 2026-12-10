import { createHash } from 'node:crypto';

export function normalizeSource(text: string): string {
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return withoutBom
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function sourceFingerprint(text: string): string {
  return createHash('sha256')
    .update(normalizeSource(text), 'utf8')
    .digest('hex');
}

export interface EvidenceFreshness {
  readonly stale: boolean;
  readonly reason: string | null;
}

export function checkEvidenceFreshness(input: {
  readonly artifactFingerprint: string;
  readonly recordedFingerprint: string;
  readonly evidenceSha256: string;
  readonly recordedEvidenceSha256: string;
}): EvidenceFreshness {
  if (input.artifactFingerprint !== input.recordedFingerprint) {
    return {
      stale: true,
      reason: 'Artifact content changed after the evidence was recorded.',
    };
  }
  if (input.evidenceSha256 !== input.recordedEvidenceSha256) {
    return {
      stale: true,
      reason: 'Evidence file changed after it was recorded.',
    };
  }
  return { stale: false, reason: null };
}
