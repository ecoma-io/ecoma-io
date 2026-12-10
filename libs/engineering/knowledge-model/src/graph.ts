import type { KnowledgeArtifact, RelationType } from './artifact.ts';

export interface GraphEdge {
  readonly from: string;
  readonly to: string;
  readonly type: RelationType;
}

export interface UnresolvedRelation {
  readonly from: string;
  readonly target: string;
  readonly type: RelationType;
}

export interface KnowledgeGraph {
  readonly artifacts: ReadonlyMap<string, KnowledgeArtifact>;
  readonly edges: readonly GraphEdge[];
  readonly unresolved: readonly UnresolvedRelation[];
  readonly duplicateIds: readonly string[];
}

export interface ImpactReport {
  readonly changed: readonly string[];
  readonly affected: readonly string[];
  readonly mustReview: readonly string[];
  readonly notPropagated: readonly string[];
  readonly unmapped: readonly string[];
}

export function buildGraph(
  artifacts: readonly KnowledgeArtifact[],
): KnowledgeGraph {
  const byId = new Map<string, KnowledgeArtifact>();
  const duplicateIds = new Set<string>();
  for (const artifact of artifacts) {
    if (byId.has(artifact.id)) {
      duplicateIds.add(artifact.id);
    } else {
      byId.set(artifact.id, artifact);
    }
  }

  const edges: GraphEdge[] = [];
  const unresolved: UnresolvedRelation[] = [];
  for (const artifact of byId.values()) {
    for (const relation of artifact.relations) {
      if (byId.has(relation.target)) {
        edges.push({
          from: artifact.id,
          to: relation.target,
          type: relation.type,
        });
      } else {
        unresolved.push({
          from: artifact.id,
          target: relation.target,
          type: relation.type,
        });
      }
    }
  }

  return {
    artifacts: byId,
    edges,
    unresolved,
    duplicateIds: [...duplicateIds].sort(),
  };
}

export function analyzeImpact(
  graph: KnowledgeGraph,
  changedPaths: readonly string[],
): ImpactReport {
  const direct = new Set<string>();
  const unmapped: string[] = [];
  for (const path of changedPaths) {
    const owners = [...graph.artifacts.values()].filter((artifact) =>
      artifact.sourceMappings.some((mapping) => mapping.path === path),
    );
    if (owners.length === 0) {
      unmapped.push(path);
    }
    for (const owner of owners) {
      direct.add(owner.id);
    }
  }

  const reachable = new Set(direct);
  let frontier = [...direct];
  while (frontier.length > 0) {
    const next: string[] = [];
    for (const edge of graph.edges) {
      if (frontier.includes(edge.to) && !reachable.has(edge.from)) {
        reachable.add(edge.from);
        next.push(edge.from);
      }
    }
    frontier = next;
  }

  const affected = [...reachable].sort();
  const mustReview = affected.filter(
    (id) => graph.artifacts.get(id)?.kind === 'invariant',
  );
  const affectedContexts = new Set(
    affected.map((id) => graph.artifacts.get(id)?.context),
  );
  const notPropagated = [...graph.artifacts.values()]
    .filter(
      (artifact) =>
        affectedContexts.has(artifact.context) &&
        !reachable.has(artifact.id) &&
        artifact.kind !== 'bounded-context',
    )
    .map((artifact) => artifact.id)
    .sort();

  return {
    changed: [...changedPaths].sort(),
    affected,
    mustReview,
    notPropagated,
    unmapped,
  };
}
