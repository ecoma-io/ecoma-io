import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parseArtifactModel } from '../domain/artifact-model';
import { fingerprint } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { errorMessage } from '@workspace/process';
import { assertSupportedSchemaVersion } from '../domain/versions';
import type { AdapterContext, SourceAdapter, SourceRef } from '../domain/types';

export const inlineSourceAdapter: SourceAdapter = {
  sourceType: 'inline',
  sourceArgument: 'file',
  async load(ref: SourceRef, context: AdapterContext) {
    if (ref.kind !== 'inline') {
      throw new ArtifactError(
        `source adapter inline requires a source ref of kind inline, got ${ref.kind}`,
      );
    }
    const absolutePath = resolve(context.workspaceRoot, ref.path);
    const raw = await readFile(absolutePath, 'utf8').catch((error: unknown) => {
      throw new ArtifactError(
        `cannot read source file ${absolutePath}: ${errorMessage(error)}`,
      );
    });
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new ArtifactError(
        `source file ${absolutePath} is not valid JSON: ${errorMessage(error)}`,
      );
    }
    const model = parseArtifactModel(parsed);
    assertSupportedSchemaVersion(model.schema_version, 'source');
    return {
      payload: model,
      fingerprint: fingerprint(model),
      provenance: { sourceType: 'inline', ref },
    };
  },
};
