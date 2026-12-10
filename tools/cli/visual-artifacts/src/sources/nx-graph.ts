import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { errorMessage, run, type RunResult } from '@workspace/process';

import { isPlainObject, fingerprint } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import type {
  CodebaseMapEdgeKind,
  CodebaseMapNodeKind,
  CodebaseMapPayload,
} from '../domain/types/codebase-map';
import { codebaseMapArtifactType } from '../domain/types/codebase-map';
import type { AdapterContext, SourceAdapter, SourceRef } from '../domain/types';

export const NX_GRAPH_TIMEOUT_MS = 60_000;

const KIND_BY_ROOT_PREFIX: Record<string, CodebaseMapNodeKind> = {
  apps: 'app',
  libs: 'lib',
  tools: 'tool',
  infras: 'infra',
  e2e: 'e2e',
};

interface NxGraphNode {
  readonly name: string;
  readonly root: string;
}

interface NxGraphEdge {
  readonly source: string;
  readonly target: string;
  readonly type: string;
}

export interface NxGraphData {
  readonly nodes: NxGraphNode[];
  readonly edges: NxGraphEdge[];
}

function kindForRoot(root: string): CodebaseMapNodeKind {
  const prefix = root === '' ? '' : (root.split('/')[0] ?? '');
  return KIND_BY_ROOT_PREFIX[prefix] ?? 'lib';
}

function groupForRoot(root: string): string {
  const index = root.lastIndexOf('/');
  if (index === -1) {
    return '(root)';
  }
  return root.slice(0, index);
}

function edgeKindForType(type: string): CodebaseMapEdgeKind {
  return type === 'static' ? 'static' : 'implicit';
}

function parseNxGraph(value: unknown): NxGraphData {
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
  const nodes: NxGraphNode[] = [];
  for (const [name, node] of Object.entries(graph.nodes)) {
    if (!isPlainObject(node) || !isPlainObject(node.data)) {
      throw new ArtifactError(
        `nx graph node ${name} must be an object with a "data" field`,
      );
    }
    const root = typeof node.data.root === 'string' ? node.data.root : '';
    nodes.push({ name, root });
  }
  const edges: NxGraphEdge[] = [];
  for (const dependencies of Object.values(graph.dependencies)) {
    if (!Array.isArray(dependencies)) {
      throw new ArtifactError('nx graph "dependencies" values must be arrays');
    }
    for (const dependency of dependencies) {
      if (!isPlainObject(dependency)) {
        throw new ArtifactError('nx graph dependency entries must be objects');
      }
      const { source, target, type } = dependency;
      if (
        typeof source !== 'string' ||
        typeof target !== 'string' ||
        typeof type !== 'string'
      ) {
        throw new ArtifactError(
          'nx graph dependency entries must have string "source", "target" and "type" fields',
        );
      }
      edges.push({ source, target, type });
    }
  }
  return { nodes, edges };
}

export function mapNxGraph(data: NxGraphData): CodebaseMapPayload {
  const nodeIds = new Set(data.nodes.map((node) => node.name));
  const nodes = [...data.nodes]
    .sort((left, right) =>
      left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
    )
    .map((node) => ({
      id: node.name,
      label: node.name,
      kind: kindForRoot(node.root),
      group: groupForRoot(node.root),
    }));
  const edges = data.edges
    .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    .map((edge) => ({
      from: edge.source,
      to: edge.target,
      kind: edgeKindForType(edge.type),
    }))
    .sort((left, right) =>
      left.from < right.from
        ? -1
        : left.from > right.from
          ? 1
          : left.to < right.to
            ? -1
            : left.to > right.to
              ? 1
              : left.kind < right.kind
                ? -1
                : left.kind > right.kind
                  ? 1
                  : 0,
    );
  return {
    title: 'Workspace Project Graph',
    nodes,
    edges,
    layout: {
      algorithm: 'elk-layered',
      options: { 'elk.direction': 'RIGHT' },
    },
  };
}

export function readProjectDescription(
  root: string,
  workspaceRoot: string,
): string | undefined {
  try {
    const parsed: unknown = JSON.parse(
      readFileSync(join(workspaceRoot, root, 'project.json'), 'utf8'),
    );
    if (!isPlainObject(parsed) || !isPlainObject(parsed.metadata)) {
      return undefined;
    }
    const { description } = parsed.metadata;
    return typeof description === 'string' && description !== ''
      ? description
      : undefined;
  } catch {
    return undefined;
  }
}

export function mapNxGraphWithProjectDescriptions(
  data: NxGraphData,
  workspaceRoot: string,
): CodebaseMapPayload {
  const payload = mapNxGraph(data);
  const rootByNodeId = new Map(
    data.nodes.map((node) => [node.name, node.root]),
  );
  return {
    ...payload,
    nodes: payload.nodes.map((node) => {
      const root = rootByNodeId.get(node.id);
      const description =
        root === undefined
          ? undefined
          : readProjectDescription(root, workspaceRoot);
      return description === undefined ? node : { ...node, description };
    }),
  };
}

function describeRunFailure(result: RunResult, timeoutMs: number): string {
  if (result.spawnError !== undefined) {
    return `could not spawn pnpm: ${result.spawnError.message}`;
  }
  if (result.timedOut) {
    return `command timed out after ${timeoutMs} ms`;
  }
  const stderr = result.stderr.trim();
  return `exit code ${result.status === null ? 'null' : result.status}${stderr === '' ? '' : `: ${stderr}`}`;
}

function effectiveTimeoutMs(): number {
  const raw = process.env.NX_GRAPH_TIMEOUT_MS ?? '';
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : NX_GRAPH_TIMEOUT_MS;
}

export const nxGraphSourceAdapter: SourceAdapter = {
  sourceType: 'nx-graph',
  sourceArgument: 'none',
  artifactTypeIds: ['codebase-map'],
  async load(ref: SourceRef, context: AdapterContext) {
    if (ref.kind !== 'nx-graph') {
      throw new ArtifactError(
        `source adapter nx-graph requires a source ref of kind nx-graph, got ${ref.kind}`,
      );
    }
    const tempDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-nx-graph-'));
    const graphPath = join(tempDir, 'graph.json');
    const timeoutMs = effectiveTimeoutMs();
    try {
      let result: RunResult;
      try {
        result = await run(
          ['pnpm', 'exec', 'nx', 'graph', `--file=${graphPath}`],
          { cwd: context.workspaceRoot, timeoutMs },
        );
      } catch (error) {
        throw new ArtifactError(
          `nx graph command failed: ${errorMessage(error)}`,
        );
      }
      if (
        result.timedOut ||
        result.spawnError !== undefined ||
        result.status !== 0
      ) {
        throw new ArtifactError(
          `nx graph command failed: ${describeRunFailure(result, timeoutMs)}`,
        );
      }
      let payload: CodebaseMapPayload;
      try {
        payload = mapNxGraphWithProjectDescriptions(
          parseNxGraph(JSON.parse(readFileSync(graphPath, 'utf8'))),
          context.workspaceRoot,
        );
      } catch (error) {
        if (error instanceof ArtifactError) {
          throw error;
        }
        throw new ArtifactError(
          `cannot read nx graph output ${graphPath}: ${errorMessage(error)}`,
        );
      }
      return {
        payload: {
          schema_version: SUPPORTED_SCHEMA_VERSION,
          artifact_type: codebaseMapArtifactType.typeId,
          payload,
        },
        fingerprint: fingerprint(payload),
        provenance: { sourceType: 'nx-graph', ref },
      };
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  },
};
