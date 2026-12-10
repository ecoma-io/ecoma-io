import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { buildGraph, sourceFingerprint } from '@workspace/knowledge-model';
import {
  artifactFingerprint,
  graphSummary,
  knowledgePaths,
  loadCanonical,
  resolveContainedFile,
  sourceEntries,
  writeYaml,
  yamlFiles,
} from './workspace.ts';
import type { SourceEntry } from './workspace.ts';
import {
  checkEvidence,
  currentCommit,
  evidenceFile,
  type EvidenceRecord,
} from './evidence.ts';

export interface BaselineEntry {
  readonly id: string;
  readonly sha256: string;
  readonly sources?: readonly SourceEntry[];
}

export interface BaselineEvidenceEntry {
  readonly artifactId: string;
  readonly evidenceSha256: string;
}

export interface Baseline {
  readonly name: string;
  readonly createdAt: string;
  readonly commit: string;
  readonly graphSha256: string;
  readonly artifacts: readonly BaselineEntry[];
  readonly evidence: readonly BaselineEvidenceEntry[];
}

export const baselineFollowUps = [
  'Wire validate, impact --fail-on-impact and baseline verify --latest into CI.',
  'Add CODEOWNERS for know/ before relying on approval governance.',
] as const;

export interface BaselineVerification {
  readonly ok: boolean;
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly changed: readonly string[];
  readonly evidenceStale: readonly string[];
  readonly problems: readonly string[];
}

function graphFingerprint(
  entries: readonly (readonly [string, string])[],
): string {
  return sourceFingerprint(
    [...entries]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([id, sha256]) => `${id}:${sha256}`)
      .join('\n'),
  );
}

export function baselineFile(root: string, name: string): string {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new Error(`Baseline name "${name}" is invalid.`);
  }
  return join(knowledgePaths(root).baselines, `${name}.yaml`);
}

export function latestBaselineName(root: string): string {
  const files = yamlFiles(knowledgePaths(root).baselines);
  const baselines = files.map((file) => {
    const stored = parseYaml(readFileSync(file, 'utf8')) as Partial<Baseline>;
    return {
      name: basename(file).replace(/\.ya?ml$/, ''),
      createdAt: stored.createdAt ?? '',
    };
  });
  if (baselines.length === 0) {
    throw new Error('No baseline exists in know/baselines.');
  }
  baselines.sort((left, right) =>
    left.createdAt === right.createdAt
      ? left.name.localeCompare(right.name)
      : left.createdAt.localeCompare(right.createdAt),
  );
  return (baselines[baselines.length - 1] as { name: string }).name;
}

export function createBaseline(
  root: string,
  name: string,
  createdAt = new Date(),
): Baseline & { readonly followUps: readonly string[] } {
  const file = baselineFile(root, name);
  if (existsSync(file)) {
    throw new Error(`Baseline "${name}" already exists and is immutable.`);
  }
  const canonical = loadCanonical(root);
  if (canonical.findings.length > 0) {
    throw new Error('Canonical knowledge has validation findings.');
  }
  const graph = buildGraph(canonical.artifacts);
  if (graph.duplicateIds.length > 0) {
    throw new Error('Canonical knowledge has duplicate ids.');
  }
  if (graph.unresolved.length > 0) {
    throw new Error('Canonical knowledge has unresolved relations.');
  }

  const artifacts: BaselineEntry[] = [];
  const evidence: BaselineEvidenceEntry[] = [];
  for (const artifact of [...canonical.artifacts].sort((left, right) =>
    left.id.localeCompare(right.id),
  )) {
    const artifactFile = canonical.files.get(artifact.id);
    if (artifactFile === undefined) {
      throw new Error(`Artifact "${artifact.id}" has no source file.`);
    }
    artifacts.push({
      id: artifact.id,
      sha256: artifactFingerprint(artifactFile),
      sources: sourceEntries(root, artifact),
    });
    if (artifact.kind === 'verification') {
      const check = checkEvidence(root, artifact, artifactFile);
      if (!check.fresh) {
        throw new Error(
          `Verification "${artifact.id}" has no fresh evidence: ${check.reasons.join(' ')}`,
        );
      }
      const stored = parseYaml(
        readFileSync(evidenceFile(root, artifact.id), 'utf8'),
      ) as EvidenceRecord;
      evidence.push({
        artifactId: artifact.id,
        evidenceSha256: stored.evidenceSha256,
      });
    }
  }

  const baseline: Baseline = {
    name,
    createdAt: createdAt.toISOString(),
    commit: currentCommit(root),
    graphSha256: graphFingerprint(
      artifacts.map((entry) => [entry.id, entry.sha256] as const),
    ),
    artifacts,
    evidence,
  };
  writeYaml(file, baseline);
  return { ...baseline, followUps: baselineFollowUps };
}

export function verifyBaseline(
  root: string,
  name: string,
): BaselineVerification {
  const file = baselineFile(root, name);
  if (!existsSync(file)) {
    throw new Error(`Baseline "${name}" does not exist.`);
  }
  const baseline = parseYaml(readFileSync(file, 'utf8')) as Baseline;
  const canonical = loadCanonical(root);
  const current = new Map<string, string>();
  for (const artifact of canonical.artifacts) {
    const artifactFile = canonical.files.get(artifact.id);
    if (artifactFile !== undefined) {
      current.set(artifact.id, artifactFingerprint(artifactFile));
    }
  }
  const recorded = new Map(
    baseline.artifacts.map((entry) => [entry.id, entry.sha256]),
  );
  const added = [...current.keys()].filter((id) => !recorded.has(id)).sort();
  const removed = [...recorded.keys()].filter((id) => !current.has(id)).sort();
  const changedSet = new Set(
    [...current.entries()]
      .filter(([id, sha]) => recorded.has(id) && recorded.get(id) !== sha)
      .map(([id]) => id),
  );

  for (const entry of baseline.artifacts) {
    for (const source of entry.sources ?? []) {
      let unchanged: boolean;
      try {
        const sourcePath = resolveContainedFile(root, source.path);
        unchanged =
          sourceFingerprint(readFileSync(sourcePath, 'utf8')) === source.sha256;
      } catch {
        unchanged = false;
      }
      if (!unchanged) {
        changedSet.add(entry.id);
      }
    }
  }

  const problems: string[] = [];
  if (canonical.findings.length > 0) {
    problems.push(
      `Canonical knowledge has ${canonical.findings.length} validation finding(s).`,
    );
  }
  const graph = buildGraph(canonical.artifacts);
  if (graph.duplicateIds.length > 0) {
    problems.push('Canonical knowledge has duplicate ids.');
  }
  if (graph.unresolved.length > 0) {
    problems.push('Canonical knowledge has unresolved relations.');
  }
  if (baseline.graphSha256 !== graphFingerprint([...current.entries()])) {
    problems.push(
      'Knowledge graph fingerprints changed since the baseline was created.',
    );
  }

  const evidenceStale: string[] = [];
  for (const entry of baseline.evidence) {
    const artifact = canonical.artifacts.find(
      (candidate) => candidate.id === entry.artifactId,
    );
    const artifactFile = canonical.files.get(entry.artifactId);
    const evidencePath = evidenceFile(root, entry.artifactId);
    if (
      artifact === undefined ||
      artifactFile === undefined ||
      !existsSync(evidencePath)
    ) {
      evidenceStale.push(entry.artifactId);
      continue;
    }
    const check = checkEvidence(root, artifact, artifactFile);
    const stored = parseYaml(
      readFileSync(evidencePath, 'utf8'),
    ) as EvidenceRecord;
    if (!check.fresh || stored.evidenceSha256 !== entry.evidenceSha256) {
      evidenceStale.push(entry.artifactId);
    }
  }

  const changed = [...changedSet].sort();
  return {
    ok:
      added.length === 0 &&
      removed.length === 0 &&
      changed.length === 0 &&
      evidenceStale.length === 0 &&
      problems.length === 0,
    added,
    removed,
    changed,
    evidenceStale: [...new Set(evidenceStale)].sort(),
    problems,
  };
}

export function baselineSummary(root: string, name: string) {
  return {
    ...verifyBaseline(root, name),
    graph: graphSummary(loadCanonical(root)),
  };
}
