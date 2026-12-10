import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { errorMessage, run } from '@workspace/process';

import { fingerprint, isPlainObject } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import type {
  ArchitectureElement,
  ArchitectureMapPayload,
  ArchitectureRelationship,
} from '../domain/types/architecture-map';
import { architectureMapArtifactType } from '../domain/types/architecture-map';
import type { AdapterContext, SourceAdapter, SourceRef } from '../domain/types';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import { sourceRefKind } from './source-ref';

export const NX_ARCHITECTURE_TIMEOUT_MS = 60_000;

export interface NxProjectEntry {
  readonly name: string;
  readonly root: string;
}

export interface NxDependencyEntry {
  readonly source: string;
  readonly target: string;
  readonly type: string;
}

export interface NxArchitectureInput {
  readonly projects: readonly NxProjectEntry[];
  readonly dependencies: readonly NxDependencyEntry[];
}

const SYSTEM_BY_ROOT_PREFIX: Record<string, string> = {
  apps: 'applications',
  libs: 'libraries',
  tools: 'tooling',
  infras: 'infrastructure',
  iac: 'infrastructure',
  e2e: 'end-to-end-tests',
};

const SYSTEM_LABELS: Record<string, string> = {
  applications: 'Applications',
  libraries: 'Libraries',
  tooling: 'Tooling',
  infrastructure: 'Infrastructure',
  'end-to-end-tests': 'End-to-end tests',
  workspace: 'Workspace root',
};

function systemIdForRoot(root: string): string {
  const prefix = root === '' ? '' : (root.split('/')[0] ?? '');
  return SYSTEM_BY_ROOT_PREFIX[prefix] ?? 'workspace';
}

function toKebabId(value: string): string {
  const id = value
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-+|-+$/gu, '');
  return id === '' ? 'unnamed' : id;
}

export function parseNxGraphDocument(value: unknown): NxArchitectureInput {
  if (!isPlainObject(value) || !isPlainObject(value.graph)) {
    throw new ArtifactError(
      'nx graph output must be a JSON object with a "graph" field',
    );
  }
  const graph = value.graph;
  if (!isPlainObject(graph.nodes) || !isPlainObject(graph.dependencies)) {
    throw new ArtifactError(
      'nx graph output "graph" field must contain "nodes" and "dependencies" objects',
    );
  }
  const projects: NxProjectEntry[] = [];
  for (const [name, node] of Object.entries(graph.nodes)) {
    const data =
      isPlainObject(node) && isPlainObject(node.data) ? node.data : {};
    projects.push({
      name,
      root: typeof data.root === 'string' ? data.root : '',
    });
  }
  const dependencies: NxDependencyEntry[] = [];
  for (const entries of Object.values(graph.dependencies)) {
    if (!Array.isArray(entries)) {
      throw new ArtifactError('nx graph "dependencies" values must be arrays');
    }
    for (const entry of entries) {
      if (!isPlainObject(entry)) {
        throw new ArtifactError('nx graph dependency entries must be objects');
      }
      const { source, target, type } = entry;
      if (
        typeof source !== 'string' ||
        typeof target !== 'string' ||
        typeof type !== 'string'
      ) {
        throw new ArtifactError(
          'nx graph dependency entries must have string "source", "target" and "type" fields',
        );
      }
      dependencies.push({ source, target, type });
    }
  }
  return { projects, dependencies };
}

export function mapNxArchitecture(
  input: NxArchitectureInput,
): ArchitectureMapPayload {
  const systemIds = [
    ...new Set(input.projects.map((project) => systemIdForRoot(project.root))),
  ].sort();
  const usedIds = new Set<string>(systemIds);
  const idByProject = new Map<string, string>();
  const elements: ArchitectureElement[] = systemIds.map((systemId) => ({
    id: systemId,
    name: SYSTEM_LABELS[systemId] ?? systemId,
    kind: 'software-system' as const,
  }));
  for (const project of [...input.projects].sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
  )) {
    const systemId = systemIdForRoot(project.root);
    const baseId = toKebabId(project.name);
    let projectId = baseId;
    let suffix = 2;
    while (usedIds.has(projectId)) {
      projectId = `${baseId}-${suffix}`;
      suffix += 1;
    }
    usedIds.add(projectId);
    idByProject.set(project.name, projectId);
    elements.push({
      id: projectId,
      name: project.name,
      kind: 'container',
      parent: systemId,
      description: project.root === '' ? undefined : project.root,
    });
  }
  const projectIds = new Set(
    elements
      .filter((element) => element.kind === 'container')
      .map((element) => element.id),
  );
  const relationships: ArchitectureRelationship[] = input.dependencies
    .flatMap((dependency) => {
      const from = idByProject.get(dependency.source);
      const to = idByProject.get(dependency.target);
      if (
        from === undefined ||
        to === undefined ||
        !projectIds.has(from) ||
        !projectIds.has(to) ||
        from === to
      ) {
        return [];
      }
      return [{ from, to, interaction: 'sync' as const }];
    })
    .sort(
      (left, right) =>
        left.from.localeCompare(right.from) || left.to.localeCompare(right.to),
    );
  const seen = new Set<string>();
  const unique = relationships.filter((relationship) => {
    const key = `${relationship.from}\u0000${relationship.to}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return {
    title: 'Nx Workspace Architecture',
    elements,
    relationships: unique,
    views: [
      { id: 'landscape', title: 'Landscape', kind: 'landscape' },
      { id: 'containers', title: 'Projects by bucket', kind: 'container' },
    ],
  };
}

function describeRunFailure(
  status: number | null,
  stderr: string,
  timeoutMs: number,
  timedOut: boolean,
): string {
  if (timedOut) {
    return `command timed out after ${timeoutMs} ms`;
  }
  const trimmed = stderr.trim();
  return `exit code ${status === null ? 'null' : status}${trimmed === '' ? '' : `: ${trimmed}`}`;
}

export const nxArchitectureSourceAdapter: SourceAdapter = {
  sourceType: 'nx-architecture',
  sourceArgument: 'none',
  artifactTypeIds: ['architecture-map'],
  async load(ref: SourceRef, context: AdapterContext) {
    const kind = sourceRefKind(ref);
    if (kind !== 'nx-architecture') {
      throw new ArtifactError(
        `source adapter nx-architecture requires a source ref of kind nx-architecture, got ${kind}`,
      );
    }
    const parsedTimeout = Number.parseInt(
      process.env.NX_ARCHITECTURE_TIMEOUT_MS ?? '',
      10,
    );
    const timeoutMs =
      Number.isFinite(parsedTimeout) && parsedTimeout > 0
        ? parsedTimeout
        : NX_ARCHITECTURE_TIMEOUT_MS;
    const tempDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-nx-arch-'));
    const graphPath = join(tempDir, 'graph.json');
    try {
      const result = await run(
        ['pnpm', 'exec', 'nx', 'graph', `--file=${graphPath}`],
        { cwd: context.workspaceRoot, timeoutMs },
      );
      if (
        result.timedOut ||
        result.spawnError !== undefined ||
        result.status !== 0
      ) {
        throw new ArtifactError(
          `nx graph command failed: ${describeRunFailure(result.status, result.stderr, timeoutMs, result.timedOut)}`,
        );
      }
      const input = parseNxGraphDocument(
        JSON.parse(readFileSync(graphPath, 'utf8')),
      );
      const payload = mapNxArchitecture(input);
      return {
        payload: {
          schema_version: SUPPORTED_SCHEMA_VERSION,
          artifact_type: architectureMapArtifactType.typeId,
          payload,
        },
        fingerprint: fingerprint(payload),
        provenance: { sourceType: 'nx-architecture', ref },
      };
    } catch (error) {
      if (error instanceof ArtifactError) {
        throw error;
      }
      throw new ArtifactError(
        `nx-architecture source failed: ${errorMessage(error)}`,
      );
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  },
};
