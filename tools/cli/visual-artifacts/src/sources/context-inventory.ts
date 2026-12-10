import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { fingerprint, isPlainObject } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import type {
  ContextMapContext,
  ContextMapPayload,
} from '../domain/types/context-map';
import { contextMapArtifactType } from '../domain/types/context-map';
import type {
  AdapterContext,
  AdapterOutput,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';
import { sourceRefKind } from './source-ref';

export const CONTEXTS_ROOT = 'libs/contexts';

const LAYER_PROJECT_DIRECTORIES = [
  'business',
  'executor',
  'infrastructure',
  'application',
] as const;

function readLayerDescription(
  workspaceRoot: string,
  contextId: string,
): string | undefined {
  for (const layer of LAYER_PROJECT_DIRECTORIES) {
    try {
      const parsed: unknown = JSON.parse(
        readFileSync(
          join(workspaceRoot, CONTEXTS_ROOT, contextId, layer, 'project.json'),
          'utf8',
        ),
      );
      if (!isPlainObject(parsed) || !isPlainObject(parsed.metadata)) {
        continue;
      }
      const { description } = parsed.metadata;
      if (typeof description === 'string' && description !== '') {
        return description;
      }
    } catch {
      continue;
    }
  }
  return undefined;
}

export function listContextDirectories(workspaceRoot: string): string[] {
  const root = join(workspaceRoot, CONTEXTS_ROOT);
  let entries: string[];
  try {
    entries = readdirSync(root);
  } catch {
    return [];
  }
  return entries
    .filter((entry) => statSync(join(root, entry)).isDirectory())
    .filter((entry) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(entry))
    .sort();
}

export function mapContextInventory(workspaceRoot: string): ContextMapPayload {
  const contexts: ContextMapContext[] = listContextDirectories(
    workspaceRoot,
  ).map((contextId) => {
    const description = readLayerDescription(workspaceRoot, contextId);
    return description === undefined
      ? { id: contextId, name: contextId }
      : { id: contextId, name: contextId, description };
  });
  return {
    title: 'Ecoma Bounded Contexts',
    contexts,
    relationships: [],
  };
}

export const contextInventorySourceAdapter: SourceAdapter = {
  sourceType: 'context-inventory',
  sourceArgument: 'none',
  artifactTypeIds: ['context-map'],
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    const kind = sourceRefKind(ref);
    if (kind !== 'context-inventory') {
      throw new ArtifactError(
        `source adapter context-inventory requires a source ref of kind context-inventory, got ${kind}`,
      );
    }
    const payload = mapContextInventory(context.workspaceRoot);
    return Promise.resolve({
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: contextMapArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: 'context-inventory', ref },
    });
  },
};
