import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { readFileSync } from 'node:fs';

import { fingerprint, isPlainObject } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import type {
  CodebaseMapEdge,
  CodebaseMapNode,
  CodebaseMapNodeKind,
  CodebaseMapPayload,
} from '../domain/types/codebase-map';
import { codebaseMapArtifactType } from '../domain/types/codebase-map';
import type {
  AdapterContext,
  AdapterOutput,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import { sourceRefKind, sourceRefPath } from './source-ref';

export interface PackageEntry {
  readonly name: string;
  readonly path: string;
  readonly dependencies: readonly string[];
}

const KIND_BY_ROOT_PREFIX: Record<string, CodebaseMapNodeKind> = {
  apps: 'app',
  libs: 'lib',
  tools: 'tool',
  infras: 'infra',
  iac: 'infra',
  e2e: 'e2e',
};

export function parsePackageDocument(value: unknown): PackageEntry[] {
  const entries = Array.isArray(value)
    ? value
    : isPlainObject(value) && Array.isArray(value.importers)
      ? value.importers
      : [value];
  const packages: PackageEntry[] = [];
  for (const [index, entry] of entries.entries()) {
    if (
      !isPlainObject(entry) ||
      typeof entry.name !== 'string' ||
      typeof entry.path !== 'string'
    ) {
      throw new ArtifactError(
        `packages/${index} must be an object with string "name" and "path" fields`,
      );
    }
    const dependencies: string[] = [];
    for (const field of ['dependencies', 'devDependencies'] as const) {
      const block = entry[field];
      if (block === undefined) {
        continue;
      }
      if (!isPlainObject(block)) {
        throw new ArtifactError(
          `packages/${index}/${field} must be an object keyed by package name`,
        );
      }
      dependencies.push(...Object.keys(block));
    }
    packages.push({ name: entry.name, path: entry.path, dependencies });
  }
  return packages;
}

export function groupForPath(workspaceRoot: string, path: string): string {
  const absolute = isAbsolute(path) ? path : resolve(workspaceRoot, path);
  const relativePath = relative(workspaceRoot, absolute).replaceAll('\\', '/');
  if (relativePath === '' || relativePath.startsWith('..')) {
    return '(external)';
  }
  const directory = dirname(relativePath);
  return directory === '.' ? '(root)' : directory;
}

function kindForGroup(group: string): CodebaseMapNodeKind {
  const prefix = group === '(root)' ? '' : (group.split('/')[0] ?? '');
  return KIND_BY_ROOT_PREFIX[prefix] ?? 'lib';
}

export function mapPackageGraph(
  workspaceRoot: string,
  packages: readonly PackageEntry[],
): CodebaseMapPayload {
  const deduped = packages.filter(
    (entry, index) =>
      packages.findIndex((candidate) => candidate.name === entry.name) ===
      index,
  );
  const names = new Set(deduped.map((entry) => entry.name));
  const nodes: CodebaseMapNode[] = deduped
    .map((entry) => {
      const group = groupForPath(workspaceRoot, entry.path);
      return {
        id: entry.name,
        label: entry.name,
        kind: kindForGroup(group),
        group,
      };
    })
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
  const edges: CodebaseMapEdge[] = deduped
    .flatMap((entry) =>
      entry.dependencies
        .filter(
          (dependency) => names.has(dependency) && dependency !== entry.name,
        )
        .map((dependency) => ({
          from: entry.name,
          to: dependency,
          kind: 'static' as const,
        })),
    )
    .sort(
      (left, right) =>
        left.from.localeCompare(right.from) || left.to.localeCompare(right.to),
    );
  const seen = new Set<string>();
  const unique = edges.filter((edge) => {
    const key = `${edge.from}\u0000${edge.to}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
  return {
    title: 'Package Dependency Map',
    nodes,
    edges: unique,
    layout: {
      algorithm: 'elk-layered',
      options: { 'elk.direction': 'RIGHT' },
    },
  };
}

export const packageGraphSourceAdapter: SourceAdapter = {
  sourceType: 'package-graph',
  sourceArgument: 'file',
  artifactTypeIds: ['codebase-map'],
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    const kind = sourceRefKind(ref);
    if (kind !== 'package-graph') {
      throw new ArtifactError(
        `source adapter package-graph requires a source ref of kind package-graph, got ${kind}`,
      );
    }
    const refPath = sourceRefPath(ref);
    if (refPath === undefined) {
      throw new ArtifactError(
        'source adapter package-graph requires a source ref with a "path" field',
      );
    }
    const absolutePath = resolve(context.workspaceRoot, refPath);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(absolutePath, 'utf8'));
    } catch (error) {
      throw new ArtifactError(
        `cannot read package graph ${absolutePath}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const payload = mapPackageGraph(
      context.workspaceRoot,
      parsePackageDocument(parsed),
    );
    return Promise.resolve({
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: codebaseMapArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'package-graph', ref },
    });
  },
};
