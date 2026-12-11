import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type {
  ArtifactRelation,
  KnowledgeArtifact,
  RelationProvenance,
  SourceMapping,
} from '@workspace/knowledge-model';
import {
  artifactIssues,
  assertEngagementSlug,
  knowledgePaths,
  loadCanonical,
  resolveContainedFile,
  writeYaml,
} from './workspace.ts';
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

function proposalPath(
  root: string,
  engagement: string,
  group: string,
  artifactId: string,
): string {
  return join(
    knowledgePaths(root).proposals,
    assertEngagementSlug(engagement),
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

function stampRelations(
  relations: readonly ArtifactRelation[],
  provenance: RelationProvenance,
): ArtifactRelation[] {
  return relations.map((relation) =>
    relation.provenance === undefined ? { ...relation, provenance } : relation,
  );
}

function proposalOf(
  artifact: KnowledgeArtifact,
  createdAt: Date,
  keepCreatedAt?: string,
): KnowledgeArtifact {
  const date = keepCreatedAt ?? createdAt.toISOString().slice(0, 10);
  return {
    ...artifact,
    status: 'proposed',
    relations: stampRelations(artifact.relations, {
      origin: 'generated',
      author: 'knowledge-cli',
      recordedAt: date,
    }),
    provenance: {
      origin: 'generated',
      author: 'knowledge-cli',
      createdAt: date,
      approval: null,
    },
  };
}

export function proposeFromScan(
  root: string,
  createdAt = new Date(),
  engagement = 'shared',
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
    const file = proposalPath(root, engagement, 'source-scan', scanned.id);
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

export function proposeArtifact(
  root: string,
  draftFile: string,
  author: string,
  createdAt = new Date(),
  engagement = 'shared',
): string {
  let parsed: unknown;
  try {
    parsed = parseYaml(readFileSync(draftFile, 'utf8'));
  } catch (error) {
    throw new Error(
      `Draft YAML could not be parsed: ${(error as Error).message}`,
      { cause: error },
    );
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Draft must be a single artifact object.');
  }
  const draft = parsed as Record<string, unknown>;
  const date = createdAt.toISOString().slice(0, 10);
  const envelope = {
    ...draft,
    relations: Array.isArray(draft.relations)
      ? stampRelations(draft.relations as readonly ArtifactRelation[], {
          origin: 'authored' as const,
          author,
          recordedAt: date,
        })
      : draft.relations,
    status: 'proposed' as const,
    provenance: {
      origin: 'authored' as const,
      author,
      createdAt: date,
      approval: null,
    },
  };
  const issues = artifactIssues(envelope);
  if (issues.length > 0) {
    throw new Error(
      `Draft artifact is invalid: ${issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  const artifact = envelope as unknown as KnowledgeArtifact;
  if (
    loadCanonical(root).artifacts.some(
      (candidate) => candidate.id === artifact.id,
    )
  ) {
    throw new Error(
      `Artifact "${artifact.id}" already exists in know/artifacts.`,
    );
  }
  const file = proposalPath(root, engagement, 'authored', artifact.id);
  writeYaml(file, artifact);
  return file;
}

export function linkSource(
  root: string,
  artifactId: string,
  mapping: SourceMapping,
  createdAt = new Date(),
  engagement = 'shared',
): string {
  const canonical = loadCanonical(root);
  const artifact = canonical.artifacts.find(
    (candidate) => candidate.id === artifactId,
  );
  if (artifact === undefined) {
    throw new Error(`Artifact "${artifactId}" does not exist.`);
  }
  const absolute = resolveContainedFile(root, mapping.path);
  if (!fileDeclaresSymbol(absolute, mapping.symbol)) {
    throw new Error(
      `Source path "${mapping.path}" does not declare "${mapping.symbol}".`,
    );
  }

  const file = proposalPath(root, engagement, 'links', artifactId);
  const existed = existsSync(file);
  const base = existed
    ? (parseYaml(readFileSync(file, 'utf8')) as KnowledgeArtifact)
    : artifact;
  const existing = base.sourceMappings.find(
    (candidate) =>
      candidate.path === mapping.path && candidate.symbol === mapping.symbol,
  );
  const mappings =
    existing === undefined
      ? [...base.sourceMappings, mapping]
      : base.sourceMappings.map((candidate) =>
          candidate === existing
            ? { ...candidate, role: mapping.role }
            : candidate,
        );
  const proposal: KnowledgeArtifact = {
    ...proposalOf(
      base,
      createdAt,
      existed ? base.provenance.createdAt : undefined,
    ),
    sourceMappings: mappings,
  };
  writeYaml(file, proposal);
  return file;
}

export function linkRelation(
  root: string,
  artifactId: string,
  relation: {
    type: ArtifactRelation['type'];
    target: string;
    via?: ArtifactRelation['via'];
  },
  createdAt = new Date(),
  engagement = 'shared',
): string {
  const canonical = loadCanonical(root);
  const artifact = canonical.artifacts.find(
    (candidate) => candidate.id === artifactId,
  );
  if (artifact === undefined) {
    throw new Error(`Artifact "${artifactId}" does not exist.`);
  }
  const target = canonical.artifacts.find(
    (candidate) => candidate.id === relation.target,
  );
  if (target === undefined) {
    throw new Error(
      `Relation target "${relation.target}" does not exist in know/artifacts.`,
    );
  }
  if (
    relation.type === 'upstream-of' &&
    (artifact.kind !== 'bounded-context' || target.kind !== 'bounded-context')
  ) {
    throw new Error(
      `"upstream-of" must connect two bounded contexts ("${artifactId}" is ${artifact.kind}, "${relation.target}" is ${target.kind}).`,
    );
  }
  if (
    relation.type === 'reshapes' &&
    (artifact.kind !== 'pivotal-event' || target.kind !== 'bounded-context')
  ) {
    throw new Error(
      `"reshapes" must run from a pivotal event to a bounded context ("${artifactId}" is ${artifact.kind}, "${relation.target}" is ${target.kind}).`,
    );
  }
  if (
    relation.type === 'composes' &&
    (artifact.kind !== 'service' || target.kind !== 'bounded-context')
  ) {
    throw new Error(
      `"composes" must run from a service to a bounded context ("${artifactId}" is ${artifact.kind}, "${relation.target}" is ${target.kind}).`,
    );
  }
  if (
    relation.type === 'reaches' &&
    (artifact.kind !== 'service' || target.kind !== 'service')
  ) {
    throw new Error(
      `"reaches" must run from a service to a service ("${artifactId}" is ${artifact.kind}, "${relation.target}" is ${target.kind}).`,
    );
  }
  if (relation.type === 'reaches' && relation.via === undefined) {
    throw new Error(
      `"reaches" must declare its transport in "via" ("${artifactId}" -> "${relation.target}").`,
    );
  }
  if (relation.via !== undefined && relation.type !== 'reaches') {
    throw new Error(
      `"via" records the transport of a "reaches" relation and belongs on no other relation type ("${artifactId}" -> "${relation.target}").`,
    );
  }
  if (
    relation.type === 'requires' &&
    (artifact.kind !== 'service' || target.kind !== 'infrastructure')
  ) {
    throw new Error(
      `"requires" must run from a service to an infrastructure artifact ("${artifactId}" is ${artifact.kind}, "${relation.target}" is ${target.kind}).`,
    );
  }
  const file = proposalPath(root, engagement, 'links', artifactId);
  const existed = existsSync(file);
  const base = existed
    ? (parseYaml(readFileSync(file, 'utf8')) as KnowledgeArtifact)
    : artifact;
  if (
    base.relations.some(
      (candidate) =>
        candidate.type === relation.type &&
        candidate.target === relation.target,
    )
  ) {
    return file;
  }
  const proposal: KnowledgeArtifact = {
    ...proposalOf(
      base,
      createdAt,
      existed ? base.provenance.createdAt : undefined,
    ),
    relations: [
      ...base.relations,
      {
        type: relation.type,
        target: relation.target,
        ...(relation.via === undefined ? {} : { via: relation.via }),
        provenance: {
          origin: 'generated',
          author: 'knowledge-cli',
          recordedAt: createdAt.toISOString().slice(0, 10),
        },
      },
    ],
  };
  const issues = artifactIssues(proposal);
  if (issues.length > 0) {
    throw new Error(
      `Relation proposal is invalid: ${issues
        .map((issue) => `${issue.path}: ${issue.message}`)
        .join('; ')}`,
    );
  }
  writeYaml(file, proposal);
  return file;
}

export function reconcile(
  root: string,
  createdAt = new Date(),
  engagement = 'shared',
): { findings: ReconcileFinding[]; proposals: string[] } {
  const canonical = loadCanonical(root);
  const findings: ReconcileFinding[] = [];
  const proposals: string[] = [];

  for (const artifact of canonical.artifacts) {
    for (const mapping of artifact.sourceMappings) {
      let problem: 'missing-file' | 'missing-symbol' | null;
      try {
        const absolute = resolveContainedFile(root, mapping.path);
        problem = fileDeclaresSymbol(absolute, mapping.symbol)
          ? null
          : 'missing-symbol';
      } catch {
        problem = 'missing-file';
      }
      if (problem === null) {
        continue;
      }
      findings.push({
        artifactId: artifact.id,
        path: mapping.path,
        symbol: mapping.symbol,
        problem,
      });
      const file = proposalPath(root, engagement, 'reconcile', artifact.id);
      if (existsSync(file)) {
        continue;
      }
      const proposal: KnowledgeArtifact = {
        ...proposalOf(artifact, createdAt),
        summary: `Reconciliation detected ${problem} for ${mapping.path} (${mapping.symbol}).`,
      };
      writeYaml(file, proposal);
      proposals.push(file);
    }
  }

  return { findings, proposals };
}
