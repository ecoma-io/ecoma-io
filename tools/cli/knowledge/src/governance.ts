import { existsSync, readFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { parse as parseYaml } from 'yaml';
import {
  validateManifest,
  type RatificationManifest,
} from '@workspace/knowledge-model';
import { currentCommit } from './evidence.ts';
import {
  knowledgePaths,
  loadCanonical,
  loadProposals,
  locateArtifact,
  writeYaml,
  yamlFiles,
  assertEngagementSlug,
} from './workspace.ts';

export interface ManifestLoad {
  readonly manifests: readonly RatificationManifest[];
  readonly files: ReadonlyMap<string, string>;
  readonly findings: readonly { file: string; path: string; message: string }[];
}

export function ratificationFile(root: string, name: string): string {
  return join(knowledgePaths(root).governance, 'ratifications', `${name}.yaml`);
}

export function loadManifests(
  root: string,
  knownArtifactIds?: ReadonlySet<string>,
): ManifestLoad {
  const directory = join(knowledgePaths(root).governance, 'ratifications');
  const manifests: RatificationManifest[] = [];
  const files = new Map<string, string>();
  const findings: { file: string; path: string; message: string }[] = [];
  for (const file of yamlFiles(directory)) {
    const relativeFile = relative(root, file);
    let parsed: unknown;
    try {
      parsed = parseYaml(readFileSync(file, 'utf8'));
    } catch (error) {
      findings.push({
        file: relativeFile,
        path: '',
        message: `Manifest YAML could not be parsed: ${(error as Error).message}`,
      });
      continue;
    }
    const manifestFindings = validateManifest(parsed);
    if (manifestFindings.length > 0) {
      for (const finding of manifestFindings) {
        findings.push({ file: relativeFile, ...finding });
      }
      continue;
    }
    const manifest = parsed as RatificationManifest;
    const fileName = basename(file).replace(/\.ya?ml$/, '');
    if (manifest.name !== fileName) {
      findings.push({
        file: relativeFile,
        path: 'name',
        message: `Manifest name "${manifest.name}" does not match its file name "${fileName}".`,
      });
      continue;
    }
    const existing = files.get(manifest.name);
    if (existing !== undefined) {
      findings.push({
        file: relativeFile,
        path: 'name',
        message: `Duplicate manifest name "${manifest.name}" also defined in ${relative(root, existing)}.`,
      });
      continue;
    }
    manifests.push(manifest);
    files.set(manifest.name, file);
  }
  const ratified = new Map<string, string>();
  for (const manifest of manifests) {
    for (const id of manifest.artifactIds) {
      const previous = ratified.get(id);
      if (previous !== undefined) {
        findings.push({
          file: relative(root, files.get(manifest.name) ?? ''),
          path: 'artifactIds',
          message: `Artifact id "${id}" is ratified by both "${previous}" and "${manifest.name}".`,
        });
        continue;
      }
      if (knownArtifactIds !== undefined && !knownArtifactIds.has(id)) {
        findings.push({
          file: relative(root, files.get(manifest.name) ?? ''),
          path: 'artifactIds',
          message: `Artifact id "${id}" ratified by "${manifest.name}" exists neither in know/artifacts nor know/proposals.`,
        });
      }
      ratified.set(id, manifest.name);
    }
  }
  return { manifests, files, findings };
}

export function ratifiedArtifactIds(root: string): ReadonlySet<string> {
  const { manifests, findings } = loadManifests(root);
  if (findings.length > 0) {
    return new Set();
  }
  return new Set(manifests.flatMap((manifest) => manifest.artifactIds));
}

function knownArtifactIdSet(root: string): ReadonlySet<string> {
  return new Set([
    ...loadCanonical(root).files.keys(),
    ...loadProposals(root).files.keys(),
  ]);
}

export function verifyManifests(root: string): {
  ok: boolean;
  manifests: number;
  findings: readonly { file: string; path: string; message: string }[];
} {
  const { manifests, findings } = loadManifests(root, knownArtifactIdSet(root));
  return { ok: findings.length === 0, manifests: manifests.length, findings };
}

export interface RatifyOptions {
  readonly name: string;
  readonly engagement: string;
  readonly checkpoint: string;
  readonly artifactIds: readonly string[];
  readonly approvedBy: string;
  readonly note?: string;
}

export function ratifyManifest(
  root: string,
  options: RatifyOptions,
  createdAt = new Date(),
): RatificationManifest {
  const engagement = assertEngagementSlug(options.engagement);
  if (options.checkpoint.trim().length === 0) {
    throw new Error('Ratification requires a non-empty checkpoint reference.');
  }
  if (options.approvedBy.trim().length === 0) {
    throw new Error('Ratification requires a non-empty approver.');
  }
  if (options.artifactIds.length === 0) {
    throw new Error(
      'Ratification requires a non-empty named set of artifact ids.',
    );
  }
  const seen = new Set<string>();
  for (const id of options.artifactIds) {
    if (seen.has(id)) {
      throw new Error(`Artifact id "${id}" is named more than once.`);
    }
    seen.add(id);
    if (locateArtifact(root, id) === undefined) {
      throw new Error(
        `Artifact "${id}" does not exist in know/artifacts or know/proposals.`,
      );
    }
  }
  const file = ratificationFile(root, options.name);
  if (existsSync(file)) {
    throw new Error(
      `Manifest "${options.name}" already exists and is immutable.`,
    );
  }
  const commit = currentCommit(root);
  const manifest: RatificationManifest = {
    name: options.name,
    kind: 'ratification-manifest',
    engagement,
    checkpoint: options.checkpoint.trim(),
    approvedBy: options.approvedBy.trim(),
    approvedAt: createdAt.toISOString(),
    commit,
    artifactIds: options.artifactIds,
    note: options.note,
  };
  const findings = validateManifest(manifest);
  if (findings.length > 0) {
    throw new Error(
      `Ratification manifest is invalid: ${findings
        .map((finding) => `${finding.path}: ${finding.message}`)
        .join('; ')}`,
    );
  }
  writeYaml(file, manifest);
  return manifest;
}
