import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type {
  KnowledgeArtifact,
  SourceMapping,
} from '@workspace/knowledge-model';
import { knowledgePaths, loadCanonical, writeYaml } from './workspace.ts';
import { fileDeclaresSymbol, scanSemanticIds } from './scan.ts';

export interface ReconcileFinding {
  readonly artifactId: string;
  readonly path: string;
  readonly symbol: string;
  readonly problem: 'missing-file' | 'missing-symbol';
}

function sanitize(artifactId: string): string {
  return artifactId.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
}

function proposalPath(root: string, group: string, artifactId: string): string {
  return join(
    knowledgePaths(root).proposals,
    group,
    `${sanitize(artifactId)}.yaml`,
  );
}

function humanize(name: string): string {
  return name
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function proposalOf(
  artifact: KnowledgeArtifact,
  createdAt: Date,
): KnowledgeArtifact {
  return {
    ...artifact,
    status: 'proposed',
    provenance: {
      origin: 'generated',
      author: 'knowledge-cli',
      createdAt: createdAt.toISOString().slice(0, 10),
      approval: null,
    },
  };
}

function withRefines(
  artifact: KnowledgeArtifact,
  target: string,
): KnowledgeArtifact['relations'] {
  if (artifact.relations.some((relation) => relation.target === target)) {
    return artifact.relations;
  }
  return [...artifact.relations, { type: 'refines', target }];
}

export function proposeFromScan(
  root: string,
  createdAt = new Date(),
): { written: string[]; skipped: string[] } {
  const canonical = loadCanonical(root);
  const canonicalIds = new Set(
    canonical.artifacts.map((artifact) => artifact.id),
  );
  const written: string[] = [];
  const skipped: string[] = [];

  for (const scanned of scanSemanticIds(root)) {
    if (canonicalIds.has(scanned.id)) {
      skipped.push(scanned.id);
      continue;
    }
    const file = proposalPath(root, 'source-scan', scanned.id);
    if (existsSync(file)) {
      skipped.push(scanned.id);
      continue;
    }
    const artifact: KnowledgeArtifact = {
      id: scanned.id,
      kind: scanned.kind,
      title: humanize(scanned.name),
      context: scanned.context,
      status: 'proposed',
      summary: `Semantic id declared by ${scanned.symbol} in ${scanned.path}.`,
      relations: [],
      sourceMappings: [
        { role: 'declaration', path: scanned.path, symbol: scanned.symbol },
      ],
      provenance: {
        origin: 'generated',
        author: 'knowledge-cli',
        createdAt: createdAt.toISOString().slice(0, 10),
        approval: null,
      },
    };
    writeYaml(file, artifact);
    written.push(file);
  }

  return { written, skipped };
}

export function linkSource(
  root: string,
  artifactId: string,
  mapping: SourceMapping,
  createdAt = new Date(),
): string {
  const canonical = loadCanonical(root);
  const artifact = canonical.artifacts.find(
    (candidate) => candidate.id === artifactId,
  );
  if (artifact === undefined) {
    throw new Error(`Artifact "${artifactId}" does not exist.`);
  }
  const absolute = resolve(root, mapping.path);
  if (!existsSync(absolute)) {
    throw new Error(`Source path "${mapping.path}" does not exist.`);
  }
  if (!fileDeclaresSymbol(absolute, mapping.symbol)) {
    throw new Error(
      `Source path "${mapping.path}" does not declare "${mapping.symbol}".`,
    );
  }

  const file = proposalPath(root, 'links', artifactId);
  const base = existsSync(file)
    ? (parseYaml(readFileSync(file, 'utf8')) as KnowledgeArtifact)
    : artifact;
  const mappings = base.sourceMappings.some(
    (candidate) =>
      candidate.path === mapping.path && candidate.symbol === mapping.symbol,
  )
    ? base.sourceMappings
    : [...base.sourceMappings, mapping];
  const proposal: KnowledgeArtifact = {
    ...proposalOf(base, createdAt),
    relations: withRefines(base, artifactId),
    sourceMappings: mappings,
  };
  writeYaml(file, proposal);
  return file;
}

export function reconcile(
  root: string,
  createdAt = new Date(),
): { findings: ReconcileFinding[]; proposals: string[] } {
  const canonical = loadCanonical(root);
  const findings: ReconcileFinding[] = [];
  const proposals: string[] = [];

  for (const artifact of canonical.artifacts) {
    for (const mapping of artifact.sourceMappings) {
      const absolute = resolve(root, mapping.path);
      const problem = !existsSync(absolute)
        ? 'missing-file'
        : !fileDeclaresSymbol(absolute, mapping.symbol)
          ? 'missing-symbol'
          : null;
      if (problem === null) {
        continue;
      }
      findings.push({
        artifactId: artifact.id,
        path: mapping.path,
        symbol: mapping.symbol,
        problem,
      });
      const file = proposalPath(root, 'reconcile', artifact.id);
      if (existsSync(file)) {
        continue;
      }
      const proposal: KnowledgeArtifact = {
        ...proposalOf(artifact, createdAt),
        summary: `Reconciliation detected ${problem} for ${mapping.path} (${mapping.symbol}).`,
        relations: withRefines(artifact, artifact.id),
      };
      writeYaml(file, proposal);
      proposals.push(file);
    }
  }

  return { findings, proposals };
}
