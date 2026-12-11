import { isSemanticId } from '@workspace/business-primitives';

export const manifestSlugPattern = /^[a-z0-9][a-z0-9-]*$/;

export const manifestCommitPattern = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export interface RatificationManifest {
  readonly name: string;
  readonly kind: 'ratification-manifest';
  readonly engagement: string;
  readonly checkpoint: string;
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly commit: string;
  readonly artifactIds: readonly string[];
  readonly note?: string;
}

export interface ManifestFinding {
  readonly path: string;
  readonly message: string;
}

const manifestKeys = [
  'name',
  'kind',
  'engagement',
  'checkpoint',
  'approvedBy',
  'approvedAt',
  'commit',
  'artifactIds',
  'note',
] as const;

export function validateManifest(value: unknown): readonly ManifestFinding[] {
  const findings: ManifestFinding[] = [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return [{ path: '', message: 'Ratification manifest must be an object.' }];
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (!manifestKeys.includes(key as (typeof manifestKeys)[number])) {
      findings.push({
        path: key,
        message: `Ratification manifest has an unexpected key "${key}".`,
      });
    }
  }
  const required = manifestKeys.filter(
    (key) => key !== 'note',
  ) as readonly Exclude<(typeof manifestKeys)[number], 'note'>[];
  for (const key of required) {
    if (record[key] === undefined) {
      findings.push({
        path: key,
        message: `Ratification manifest requires "${key}".`,
      });
    }
  }
  if (findings.length > 0) {
    return findings;
  }
  if (
    typeof record.name !== 'string' ||
    !manifestSlugPattern.test(record.name)
  ) {
    findings.push({
      path: 'name',
      message: `Manifest name "${String(record.name)}" is not a slug (lowercase alphanumerics and dashes).`,
    });
  }
  if (record.kind !== 'ratification-manifest') {
    findings.push({
      path: 'kind',
      message: `Manifest kind "${String(record.kind)}" must be "ratification-manifest".`,
    });
  }
  if (
    typeof record.engagement !== 'string' ||
    !manifestSlugPattern.test(record.engagement)
  ) {
    findings.push({
      path: 'engagement',
      message: `Manifest engagement "${String(record.engagement)}" is not a slug (lowercase alphanumerics and dashes).`,
    });
  }
  for (const key of ['checkpoint', 'approvedBy', 'approvedAt'] as const) {
    const value2 = record[key];
    if (typeof value2 !== 'string' || value2.trim().length === 0) {
      findings.push({
        path: key,
        message: `Manifest "${key}" must be a non-empty string.`,
      });
    }
  }
  if (
    typeof record.commit !== 'string' ||
    !manifestCommitPattern.test(record.commit)
  ) {
    findings.push({
      path: 'commit',
      message: `Manifest commit "${String(record.commit)}" is not a full commit sha.`,
    });
  }
  if (!Array.isArray(record.artifactIds) || record.artifactIds.length === 0) {
    findings.push({
      path: 'artifactIds',
      message: 'Ratification manifest must name at least one artifact id.',
    });
  } else {
    const seen = new Set<string>();
    for (const id of record.artifactIds) {
      if (typeof id !== 'string' || !isSemanticId(id)) {
        findings.push({
          path: 'artifactIds',
          message: `Ratified id "${String(id)}" is not a semantic id.`,
        });
        continue;
      }
      if (seen.has(id)) {
        findings.push({
          path: 'artifactIds',
          message: `Artifact id "${id}" is ratified more than once inside the manifest.`,
        });
        continue;
      }
      seen.add(id);
    }
  }
  if (
    record.note !== undefined &&
    (typeof record.note !== 'string' || record.note.trim().length === 0)
  ) {
    findings.push({
      path: 'note',
      message: 'Manifest note, when present, must be a non-empty string.',
    });
  }
  return findings;
}
