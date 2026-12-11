import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, dirname, join, relative, resolve, sep } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import {
  buildGraph,
  knowledgeArtifactSchema,
  manifestSlugPattern,
  sourceFingerprint,
  validateArtifactSemantics,
  type KnowledgeArtifact,
} from '@workspace/knowledge-model';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';

export interface Finding {
  readonly file: string;
  readonly path: string;
  readonly message: string;
}

export interface LoadedKnowledge {
  readonly artifacts: readonly KnowledgeArtifact[];
  readonly files: ReadonlyMap<string, string>;
  readonly findings: readonly Finding[];
}

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateShape = ajv.compile(knowledgeArtifactSchema as object);

export function knowledgePaths(root: string) {
  return {
    artifacts: join(root, 'know', 'artifacts'),
    proposals: join(root, 'know', 'proposals'),
    evidence: join(root, 'know', 'evidence'),
    baselines: join(root, 'know', 'baselines'),
    governance: join(root, 'know', 'governance'),
    adoption: join(root, 'know', 'adoption.yaml'),
  } as const;
}

export function assertEngagementSlug(engagement: string): string {
  if (!manifestSlugPattern.test(engagement)) {
    throw new Error(
      `Engagement "${engagement}" is not a slug (lowercase alphanumerics and dashes).`,
    );
  }
  return engagement;
}

export function yamlFiles(directory: string): string[] {
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
}

export function loadArtifacts(
  root: string,
  directory: string,
  required = false,
): LoadedKnowledge {
  const artifacts: KnowledgeArtifact[] = [];
  const files = new Map<string, string>();
  const findings: Finding[] = [];

  if (required && !existsSync(directory)) {
    findings.push({
      file: relative(root, directory),
      path: '',
      message:
        'Knowledge directory does not exist. Create the know/ skeleton first (see the knowledge-engine skill, cold start).',
    });
    return { artifacts, files, findings };
  }

  let candidates: string[];
  try {
    candidates = yamlFiles(directory);
  } catch (error) {
    findings.push({
      file: relative(root, directory),
      path: '',
      message: `Knowledge directory could not be read: ${(error as Error).message}`,
    });
    return { artifacts, files, findings };
  }

  for (const file of candidates) {
    const relativeFile = relative(root, file);
    let parsed: unknown;
    try {
      parsed = parseYaml(readFileSync(file, 'utf8'));
    } catch (error) {
      findings.push({
        file: relativeFile,
        path: '',
        message: `YAML could not be parsed: ${(error as Error).message}`,
      });
      continue;
    }
    const artifactFindings = artifactIssues(parsed);
    if (artifactFindings.length > 0) {
      for (const issue of artifactFindings) {
        findings.push({ file: relativeFile, ...issue });
      }
      continue;
    }
    const artifact = parsed as KnowledgeArtifact;
    if (files.has(artifact.id)) {
      findings.push({
        file: relativeFile,
        path: 'id',
        message: `Duplicate artifact id "${artifact.id}" also defined in ${relative(root, files.get(artifact.id) ?? '')}.`,
      });
      continue;
    }
    artifacts.push(artifact);
    files.set(artifact.id, file);
  }

  return { artifacts, files, findings };
}

export function artifactIssues(
  parsed: unknown,
): readonly { path: string; message: string }[] {
  if (!validateShape(parsed)) {
    return (validateShape.errors ?? []).map((issue) => ({
      path: issue.instancePath,
      message: issue.message ?? 'Schema validation failed.',
    }));
  }
  return validateArtifactSemantics(parsed as KnowledgeArtifact).map(
    (issue) => ({ path: issue.path, message: issue.message }),
  );
}

export interface LocatedArtifact {
  readonly artifact: KnowledgeArtifact;
  readonly source: 'canonical' | 'proposal';
}

export function locateArtifact(
  root: string,
  id: string,
): LocatedArtifact | undefined {
  const canonical = loadCanonical(root);
  const artifact = canonical.artifacts.find((candidate) => candidate.id === id);
  if (artifact !== undefined) {
    const file = canonical.files.get(id);
    return file === undefined ? undefined : { artifact, source: 'canonical' };
  }
  const proposals = loadProposals(root);
  const proposal = proposals.artifacts.find((candidate) => candidate.id === id);
  return proposal === undefined
    ? undefined
    : { artifact: proposal, source: 'proposal' };
}

export function loadCanonical(root: string): LoadedKnowledge {
  return loadArtifacts(root, knowledgePaths(root).artifacts, true);
}

export function loadProposals(root: string): LoadedKnowledge {
  return loadArtifacts(root, knowledgePaths(root).proposals);
}

export interface SourceEntry {
  readonly path: string;
  readonly sha256: string;
}

export function resolveContainedFile(root: string, path: string): string {
  if (path.trim().length === 0) {
    throw new Error('Source path must not be empty.');
  }
  if (isAbsolute(path)) {
    throw new Error(`Source path "${path}" must be repository-relative.`);
  }
  const absolute = resolve(root, path);
  const containment = relative(resolve(root), absolute);
  if (
    containment === '' ||
    containment === '..' ||
    containment.startsWith(`..${sep}`) ||
    isAbsolute(containment)
  ) {
    throw new Error(`Source path "${path}" escapes the repository root.`);
  }
  if (!existsSync(absolute) || !statSync(absolute).isFile()) {
    throw new Error(`Source path "${path}" does not exist.`);
  }
  const realContainment = relative(realpathSync(root), realpathSync(absolute));
  if (
    realContainment === '' ||
    realContainment === '..' ||
    realContainment.startsWith(`..${sep}`) ||
    isAbsolute(realContainment)
  ) {
    throw new Error(
      `Source path "${path}" resolves outside the repository root.`,
    );
  }
  return absolute;
}

export function sourceEntries(
  root: string,
  artifact: KnowledgeArtifact,
): SourceEntry[] {
  return [...new Set(artifact.sourceMappings.map((mapping) => mapping.path))]
    .sort()
    .map((path) => {
      const file = resolveContainedFile(root, path);
      return { path, sha256: sourceFingerprint(readFileSync(file, 'utf8')) };
    });
}

export function writeYaml(file: string, data: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, stringifyYaml(data), 'utf8');
}

export function artifactFingerprint(file: string): string {
  return sourceFingerprint(readFileSync(file, 'utf8'));
}

export function graphSummary(loaded: LoadedKnowledge) {
  const graph = buildGraph(loaded.artifacts);
  const byKind: Record<string, number> = {};
  const byContext: Record<string, number> = {};
  for (const artifact of graph.artifacts.values()) {
    byKind[artifact.kind] = (byKind[artifact.kind] ?? 0) + 1;
    byContext[artifact.context] = (byContext[artifact.context] ?? 0) + 1;
  }
  return {
    nodes: [...graph.artifacts.values()].map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      context: artifact.context,
      status: artifact.status,
    })),
    edges: graph.edges,
    unresolved: graph.unresolved,
    duplicates: graph.duplicateIds,
    byKind,
    byContext,
    findings: loaded.findings,
  };
}

export function resolveRoot(value: string | undefined): string {
  return resolve(value ?? process.cwd());
}
