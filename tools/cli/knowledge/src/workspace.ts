import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import {
  buildGraph,
  knowledgeArtifactSchema,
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
  } as const;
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
      message: 'Knowledge directory does not exist.',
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
    if (!validateShape(parsed)) {
      for (const issue of validateShape.errors ?? []) {
        findings.push({
          file: relativeFile,
          path: issue.instancePath,
          message: issue.message ?? 'Schema validation failed.',
        });
      }
      continue;
    }
    const artifact = parsed as KnowledgeArtifact;
    const semantic = validateArtifactSemantics(artifact);
    if (semantic.length > 0) {
      for (const issue of semantic) {
        findings.push({
          file: relativeFile,
          path: issue.path,
          message: issue.message,
        });
      }
      continue;
    }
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

export function sourceEntries(
  root: string,
  artifact: KnowledgeArtifact,
): SourceEntry[] {
  return [...new Set(artifact.sourceMappings.map((mapping) => mapping.path))]
    .sort()
    .map((path) => {
      const file = join(root, path);
      if (!existsSync(file)) {
        throw new Error(
          `Source file "${path}" mapped by "${artifact.id}" does not exist.`,
        );
      }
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
  };
}

export function resolveRoot(value: string | undefined): string {
  return resolve(value ?? process.cwd());
}
