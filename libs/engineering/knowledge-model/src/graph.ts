import type {
  KnowledgeArtifact,
  RelationType,
  SubdomainClassification,
} from './artifact.ts';

const nameableKinds: ReadonlySet<string> = new Set([
  'bounded-context',
  'aggregate',
  'entity',
  'value-object',
  'invariant',
  'port',
  'module',
  'domain-event',
  'domain-service',
  'use-case',
  'command',
  'query',
  'business-rule',
]);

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

export type ImpactOutcome =
  | 'must-update'
  | 'must-review'
  | 'must-reverify'
  | 'affected'
  | 'unreviewed'
  | 'unaffected';

export interface ImpactReport {
  readonly changed: readonly string[];
  readonly affected: readonly string[];
  readonly mustUpdate: readonly string[];
  readonly mustReview: readonly string[];
  readonly mustReverify: readonly string[];
  readonly notPropagated: readonly string[];
  readonly unaffected: readonly string[];
  readonly unknown: readonly string[];
  readonly outcomes: Readonly<Record<string, ImpactOutcome>>;
  readonly tiers: Readonly<Record<string, SubdomainClassification['tier']>>;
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

export interface GraphFinding {
  readonly artifactId: string;
  readonly path: string;
  readonly message: string;
}

export function validateGraphSemantics(
  graph: KnowledgeGraph,
): readonly GraphFinding[] {
  const findings: GraphFinding[] = [];
  const replaces = new Map<string, string>();
  for (const [id, artifact] of graph.artifacts) {
    for (const relation of artifact.relations) {
      const target = graph.artifacts.get(relation.target);
      if (target === undefined) {
        continue;
      }
      if (
        target.status === 'superseded' &&
        relation.type !== 'replaces' &&
        artifact.status !== 'superseded'
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"${relation.type}" from "${id}" points at superseded artifact "${target.id}" — retarget the successor named by its supersededBy.`,
        });
      }
      if (relation.type === 'verifies' && artifact.kind !== 'verification') {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `Only verification artifacts may use "verifies" ("${id}" is ${artifact.kind}).`,
        });
      }
      if (
        relation.type === 'upstream-of' &&
        (artifact.kind !== 'bounded-context' ||
          target.kind !== 'bounded-context')
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"upstream-of" must connect two bounded contexts ("${id}" -> "${target.id}").`,
        });
      }
      if (relation.type === 'names' && artifact.kind !== 'term') {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `Only term artifacts may use "names" ("${id}" is ${artifact.kind}).`,
        });
      }
      if (
        relation.type === 'names' &&
        artifact.kind === 'term' &&
        !nameableKinds.has(target.kind)
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"names" must target a model concept, not a ${target.kind} ("${id}" -> "${target.id}").`,
        });
      }
      if (
        (relation.type === 'aligns-with' ||
          relation.type === 'distinct-from') &&
        (artifact.kind !== 'term' || target.kind !== 'term')
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"${relation.type}" must connect two term artifacts ("${id}" -> "${target.id}").`,
        });
      }
      if (
        relation.type === 'reshapes' &&
        (artifact.kind !== 'pivotal-event' || target.kind !== 'bounded-context')
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"reshapes" must run from a pivotal event to a bounded context ("${id}" is ${artifact.kind}, "${target.id}" is ${target.kind}).`,
        });
      }
      if (
        relation.type === 'composes' &&
        (artifact.kind !== 'service' || target.kind !== 'bounded-context')
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"composes" must run from a service to a bounded context ("${id}" is ${artifact.kind}, "${target.id}" is ${target.kind}).`,
        });
      }
      if (
        relation.type === 'reaches' &&
        (artifact.kind !== 'service' || target.kind !== 'service')
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"reaches" must run from a service to a service ("${id}" is ${artifact.kind}, "${target.id}" is ${target.kind}).`,
        });
      }
      if (
        relation.type === 'reaches' &&
        artifact.kind === 'service' &&
        target.kind === 'service' &&
        relation.via === undefined
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"reaches" must declare its transport in "via" ("${id}" -> "${target.id}").`,
        });
      }
      if (relation.via !== undefined && relation.type !== 'reaches') {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"via" records the transport of a "reaches" relation and belongs on no other relation type ("${id}" -> "${target.id}").`,
        });
      }
      if (
        relation.type === 'requires' &&
        (artifact.kind !== 'service' || target.kind !== 'infrastructure')
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"requires" must run from a service to an infrastructure artifact ("${id}" is ${artifact.kind}, "${target.id}" is ${target.kind}).`,
        });
      }
      if (
        (relation.type === 'aligns-with' ||
          relation.type === 'distinct-from') &&
        artifact.kind === 'term' &&
        target.kind === 'term' &&
        artifact.context === target.context
      ) {
        findings.push({
          artifactId: id,
          path: 'relations',
          message: `"${relation.type}" records cross-context language alignment; both terms must come from different contexts ("${id}" -> "${target.id}").`,
        });
      }
      if (relation.type === 'replaces') {
        if (target.kind !== artifact.kind) {
          findings.push({
            artifactId: id,
            path: 'relations',
            message: `"replaces" must connect artifacts of the same kind ("${id}" is ${artifact.kind}, "${target.id}" is ${target.kind}).`,
          });
        }
        if (replaces.has(id)) {
          findings.push({
            artifactId: id,
            path: 'relations',
            message: `"${id}" replaces more than one artifact.`,
          });
        } else {
          replaces.set(id, target.id);
        }
      }
    }
  }

  for (const [id, artifact] of graph.artifacts) {
    if (artifact.assumption?.resolvedBy !== undefined) {
      const resolver = graph.artifacts.get(artifact.assumption.resolvedBy);
      if (resolver === undefined) {
        findings.push({
          artifactId: id,
          path: 'assumption.resolvedBy',
          message: `resolvedBy target "${artifact.assumption.resolvedBy}" does not exist.`,
        });
      }
    }
    if (artifact.supersededBy === undefined) {
      continue;
    }
    const successor = graph.artifacts.get(artifact.supersededBy);
    if (successor === undefined) {
      findings.push({
        artifactId: id,
        path: 'supersededBy',
        message: `supersededBy target "${artifact.supersededBy}" does not exist.`,
      });
      continue;
    }
    const back = successor.relations.some(
      (relation) => relation.type === 'replaces' && relation.target === id,
    );
    if (!back) {
      findings.push({
        artifactId: id,
        path: 'supersededBy',
        message: `"${successor.id}" must replace "${id}" to be named in supersededBy.`,
      });
    }
  }

  const walked = new Set<string>();
  for (const start of replaces.keys()) {
    if (walked.has(start)) {
      continue;
    }
    const chain: string[] = [];
    const visiting = new Set<string>();
    let current: string | undefined = start;
    while (current !== undefined && !walked.has(current)) {
      if (visiting.has(current)) {
        findings.push({
          artifactId: current,
          path: 'relations',
          message: `Supersession chain contains a cycle at "${current}".`,
        });
        break;
      }
      visiting.add(current);
      chain.push(current);
      current = replaces.get(current);
    }
    for (const id of chain) {
      walked.add(id);
    }
  }

  return findings;
}

export function analyzeImpact(
  graph: KnowledgeGraph,
  changedPaths: readonly string[],
): ImpactReport {
  const direct = new Set<string>();
  const unknown: string[] = [];
  for (const path of changedPaths) {
    const owners = [...graph.artifacts.values()].filter((artifact) =>
      artifact.sourceMappings.some((mapping) => mapping.path === path),
    );
    if (owners.length === 0) {
      unknown.push(path);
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
  const kindOf = (id: string) => graph.artifacts.get(id)?.kind;
  const statusOf = (id: string) => graph.artifacts.get(id)?.status;
  const mustUpdate = [...direct].sort();
  const mustReview = affected.filter((id) => kindOf(id) === 'invariant');
  const mustReverify = affected.filter(
    (id) => kindOf(id) === 'verification' && statusOf(id) !== 'superseded',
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
  const unaffected = [...graph.artifacts.values()]
    .filter(
      (artifact) =>
        !affectedContexts.has(artifact.context) && !reachable.has(artifact.id),
    )
    .map((artifact) => artifact.id)
    .sort();

  const outcomes: Record<string, ImpactOutcome> = {};
  for (const id of affected) {
    outcomes[id] = 'affected';
  }
  for (const id of notPropagated) {
    outcomes[id] = 'unreviewed';
  }
  for (const id of mustReverify) {
    outcomes[id] = 'must-reverify';
  }
  for (const id of mustReview) {
    outcomes[id] = 'must-review';
  }
  for (const id of mustUpdate) {
    outcomes[id] = 'must-update';
  }
  for (const id of unaffected) {
    outcomes[id] = 'unaffected';
  }

  const tierRank: Record<SubdomainClassification['tier'], number> = {
    core: 0,
    supporting: 1,
    generic: 2,
  };
  const tierByContext = new Map<string, SubdomainClassification['tier']>();
  for (const edge of graph.edges) {
    if (edge.type !== 'implements') {
      continue;
    }
    const from = graph.artifacts.get(edge.from);
    const to = graph.artifacts.get(edge.to);
    if (from?.kind !== 'bounded-context' || to?.kind !== 'subdomain') {
      continue;
    }
    const tier = to.classification?.tier;
    if (tier === undefined) {
      continue;
    }
    const current = tierByContext.get(from.context);
    if (current === undefined || tierRank[tier] < tierRank[current]) {
      tierByContext.set(from.context, tier);
    }
  }
  const tiers: Record<string, SubdomainClassification['tier']> = {};
  for (const id of [...affected, ...notPropagated]) {
    const artifact = graph.artifacts.get(id);
    if (artifact === undefined) {
      continue;
    }
    const tier =
      artifact.kind === 'subdomain'
        ? artifact.classification?.tier
        : tierByContext.get(artifact.context);
    if (tier !== undefined) {
      tiers[id] = tier;
    }
  }

  return {
    changed: [...changedPaths].sort(),
    affected,
    mustUpdate,
    mustReview,
    mustReverify,
    notPropagated,
    unaffected,
    unknown,
    outcomes,
    tiers,
  };
}
