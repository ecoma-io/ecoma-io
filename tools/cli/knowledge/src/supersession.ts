import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import type { KnowledgeArtifact } from '@workspace/knowledge-model';

export interface SupersessionFinding {
  readonly file: string;
  readonly message: string;
}

export interface SupersessionChange {
  readonly file: string;
  readonly before: KnowledgeArtifact | undefined;
  readonly after: KnowledgeArtifact | undefined;
}

const SPEC_KEYS = [
  'verification',
  'invariant',
  'classification',
  'lifecycle',
  'relationship',
  'boundedContext',
  'service',
  'infrastructure',
  'decision',
  'assumption',
  'hotSpot',
  'pivotalEvent',
] as const;

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortValue((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

function relationKey(relation: {
  type: string;
  target: string;
  via?: string;
}): string {
  return relation.via === undefined
    ? `${relation.type}->${relation.target}`
    : `${relation.type}->${relation.target}@${relation.via}`;
}

function mappingKey(mapping: {
  role: string;
  path: string;
  symbol: string;
}): string {
  return `${mapping.role}:${mapping.path}:${mapping.symbol}`;
}

function assumptionCore(
  spec: NonNullable<KnowledgeArtifact['assumption']>,
): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...spec };
  delete rest.resolvedBy;
  delete rest.resolvedAt;
  return rest;
}

function resolvesAssumption(
  before: KnowledgeArtifact['assumption'],
  after: KnowledgeArtifact['assumption'],
): boolean {
  if (before === undefined || after === undefined) {
    return false;
  }
  if (
    before.resolvedBy !== undefined ||
    before.resolvedAt !== undefined ||
    after.resolvedBy === undefined ||
    after.resolvedAt === undefined
  ) {
    return false;
  }
  return (
    canonicalJson(assumptionCore(before)) ===
    canonicalJson(assumptionCore(after))
  );
}

export function checkSupersession(
  change: SupersessionChange,
): SupersessionFinding | undefined {
  const { file, before, after } = change;
  if (after === undefined) {
    return {
      file,
      message:
        'deleted in place — replacement is a new artifact plus a replaces edge, never a deletion.',
    };
  }
  if (before === undefined) {
    return undefined;
  }
  const identity = [
    ['id', before.id, after.id],
    ['kind', before.kind, after.kind],
    ['context', before.context, after.context],
    ['title', before.title, after.title],
    ['summary', before.summary, after.summary],
  ] as const;
  for (const [field, was, is] of identity) {
    if (was !== is) {
      return {
        file,
        message: `rewrote "${field}" in place — replacement is a new artifact plus a replaces edge.`,
      };
    }
  }
  for (const key of SPEC_KEYS) {
    const was = before[key];
    const is = after[key];
    if (
      (was !== undefined || is !== undefined) &&
      canonicalJson(was) !== canonicalJson(is)
    ) {
      if (key === 'assumption' && resolvesAssumption(before[key], after[key])) {
        continue;
      }
      return {
        file,
        message: `rewrote the "${key}" spec in place — replacement is a new artifact plus a replaces edge.`,
      };
    }
  }
  const keptRelations = new Set(
    after.relations.map((relation) => relationKey(relation)),
  );
  for (const relation of before.relations) {
    if (!keptRelations.has(relationKey(relation))) {
      return {
        file,
        message: `removed or retargeted relation "${relationKey(relation)}" in place — retarget through a superseding successor.`,
      };
    }
  }
  const keptMappings = new Set(
    after.sourceMappings.map((mapping) => mappingKey(mapping)),
  );
  for (const mapping of before.sourceMappings) {
    if (!keptMappings.has(mappingKey(mapping))) {
      return {
        file,
        message: `removed or retargeted source mapping "${mappingKey(mapping)}" in place — replace the artifact through supersession.`,
      };
    }
  }
  return undefined;
}

export function loadSupersessionChanges(
  root: string,
  revision: string,
): SupersessionChange[] {
  const tracked = execFileSync('git', ['diff', '--name-only', revision], {
    cwd: root,
    encoding: 'utf8',
  });
  const untracked = execFileSync(
    'git',
    ['ls-files', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8' },
  );
  const files = [...new Set([...tracked.split('\n'), ...untracked.split('\n')])]
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.startsWith('know/artifacts/') &&
        line.endsWith('.yaml') &&
        line.length > 'know/artifacts/'.length,
    );
  const baseTree = execFileSync(
    'git',
    ['ls-tree', '-r', '--name-only', revision, '--', 'know/artifacts'],
    { cwd: root, encoding: 'utf8' },
  );
  const baseFiles = new Set(
    baseTree.split('\n').filter((line) => line.length > 0),
  );
  const changes: SupersessionChange[] = [];
  for (const file of files) {
    let before: KnowledgeArtifact | undefined;
    if (baseFiles.has(file)) {
      try {
        before = parseYaml(
          execFileSync('git', ['show', `${revision}:${file}`], {
            cwd: root,
            encoding: 'utf8',
          }),
        ) as KnowledgeArtifact;
      } catch {
        before = undefined;
      }
    }
    let after: KnowledgeArtifact | undefined;
    try {
      after = parseYaml(
        readFileSync(join(root, file), 'utf8'),
      ) as KnowledgeArtifact;
    } catch {
      after = undefined;
    }
    changes.push({ file, before, after });
  }
  return changes;
}
