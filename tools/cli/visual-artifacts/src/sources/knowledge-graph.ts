import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { Ajv2020 } from 'ajv/dist/2020.js';

import {
  buildGraph,
  knowledgeArtifactSchema,
  validateArtifactSemantics,
  type KnowledgeArtifact,
} from '@workspace/knowledge-model';
import { parse as parseYaml } from 'yaml';

import { fingerprint } from '../domain/canonical';
import {
  KNOWLEDGE_GRAPH_EMPTY,
  KNOWLEDGE_GRAPH_FILE_INVALID,
  KNOWLEDGE_GRAPH_ID_DUPLICATE,
  KNOWLEDGE_GRAPH_RELATION_UNRESOLVED,
} from '../domain/codes';
import { ArtifactError } from '../domain/errors';
import type { KnowledgeMapPayload } from '../domain/types/knowledge-map';
import { knowledgeMapArtifactType } from '../domain/types/knowledge-map';
import type {
  AdapterContext,
  AdapterOutput,
  Finding,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import { sourceRefKind, sourceRefPath } from './source-ref';

const ajv = new Ajv2020({ allErrors: true, strict: false });
const validateKnowledgeArtifact = ajv.compile(
  knowledgeArtifactSchema as object,
);

function yamlFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true })
    .map((entry) => String(entry))
    .filter((entry) => entry.toLowerCase().endsWith('.yaml'))
    .filter((entry) => statSync(join(directory, entry)).isFile())
    .sort();
}

function fileFindings(relPath: string, message: string): Finding {
  return {
    code: KNOWLEDGE_GRAPH_FILE_INVALID,
    severity: 'error',
    path: relPath,
    message: `knowledge artifact file ${relPath} is invalid: ${message}`,
  };
}

function parseArtifact(
  relPath: string,
  content: string,
  findings: Finding[],
): KnowledgeArtifact | undefined {
  let parsed: unknown;
  try {
    parsed = parseYaml(content);
  } catch (error) {
    findings.push(
      fileFindings(
        relPath,
        error instanceof Error ? error.message : String(error),
      ),
    );
    return undefined;
  }
  if (!validateKnowledgeArtifact(parsed)) {
    const issues = (validateKnowledgeArtifact.errors ?? [])
      .map(
        (issue) => `${issue.instancePath || '(root)'} ${issue.message ?? ''}`,
      )
      .join('; ');
    findings.push(fileFindings(relPath, issues));
    return undefined;
  }
  const artifact = parsed as KnowledgeArtifact;
  const semanticFindings = validateArtifactSemantics(artifact);
  if (semanticFindings.length > 0) {
    for (const semanticFinding of semanticFindings) {
      findings.push(
        fileFindings(
          relPath,
          `${semanticFinding.path} ${semanticFinding.message}`,
        ),
      );
    }
    return undefined;
  }
  return artifact;
}

function buildPayload(
  artifacts: readonly KnowledgeArtifact[],
): KnowledgeMapPayload {
  const graph = buildGraph(artifacts);
  const nodes = [...graph.artifacts.values()]
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    )
    .map((artifact) => ({
      id: artifact.id,
      label: artifact.title,
      kind: artifact.kind,
      context: artifact.context,
      status: artifact.status,
      summary: artifact.summary,
      sources: artifact.sourceMappings.map(({ path, symbol, role }) => ({
        path,
        symbol,
        role,
      })),
    }));
  const edges = [...graph.edges]
    .sort(
      (left, right) =>
        left.from.localeCompare(right.from) ||
        left.to.localeCompare(right.to) ||
        left.type.localeCompare(right.type),
    )
    .map((edge) => ({ from: edge.from, to: edge.to, kind: edge.type }));
  return { title: 'Knowledge graph', nodes, edges };
}

export const knowledgeGraphSourceAdapter: SourceAdapter = {
  sourceType: 'knowledge-graph',
  sourceArgument: 'directory',
  artifactTypeIds: ['knowledge-map'],
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    const kind = sourceRefKind(ref);
    if (kind !== 'knowledge-graph') {
      throw new ArtifactError(
        `source adapter knowledge-graph requires a source ref of kind knowledge-graph, got ${kind}`,
      );
    }
    const refPath = sourceRefPath(ref);
    if (refPath === undefined) {
      throw new ArtifactError(
        'source adapter knowledge-graph requires a source ref with a "path" field',
      );
    }
    const directory = resolve(context.workspaceRoot, refPath);
    const findings: Finding[] = [];
    let files: string[];
    try {
      files = yamlFiles(directory);
    } catch (error) {
      throw new ArtifactError(
        `cannot read knowledge directory ${directory}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const artifacts: KnowledgeArtifact[] = [];
    const seenIds = new Map<string, string>();
    for (const relPath of files) {
      const content = readFileSync(join(directory, relPath), 'utf8');
      const artifact = parseArtifact(relPath, content, findings);
      if (artifact === undefined) {
        continue;
      }
      const owner = seenIds.get(artifact.id);
      if (owner !== undefined) {
        findings.push({
          code: KNOWLEDGE_GRAPH_ID_DUPLICATE,
          severity: 'error',
          path: relPath,
          message: `knowledge artifact id "${artifact.id}" in ${relPath} is already defined in ${owner}`,
        });
        continue;
      }
      seenIds.set(artifact.id, relPath);
      artifacts.push(artifact);
    }
    const graph = buildGraph(artifacts);
    for (const relation of graph.unresolved) {
      findings.push({
        code: KNOWLEDGE_GRAPH_RELATION_UNRESOLVED,
        severity: 'error',
        path: relation.from,
        message: `relation ${relation.from} --${relation.type}--> ${relation.target} does not resolve to a known artifact`,
      });
    }
    if (artifacts.length === 0) {
      findings.push({
        code: KNOWLEDGE_GRAPH_EMPTY,
        severity: 'error',
        path: refPath,
        message: `knowledge directory ${refPath} contains no valid knowledge artifacts`,
      });
    }
    const payload = buildPayload(artifacts);
    return Promise.resolve({
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: knowledgeMapArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'knowledge-graph', ref },
      findings,
    });
  },
};
