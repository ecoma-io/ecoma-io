import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { parseArtifactModel } from '../domain/artifact-model';
import { fingerprint } from '../domain/canonical';
import { inlineSourceAdapter } from './inline';

const VALID_WRAPPER = {
  schema_version: 1,
  artifact_type: 'codebase-map',
  payload: {
    title: 'Inline Test Map',
    nodes: [],
    edges: [],
    layout: { algorithm: 'elk-layered', options: {} },
  },
};

let dir: string;

function context(): { workspaceRoot: string; log: () => undefined } {
  return { workspaceRoot: dir, log: () => undefined };
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-inline-'));
  writeFileSync(join(dir, 'valid.json'), JSON.stringify(VALID_WRAPPER));
  writeFileSync(join(dir, 'broken.json'), 'not json');
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('inline source adapter', () => {
  it('loads a valid Artifact Model wrapper with a fingerprint and provenance', async () => {
    const output = await inlineSourceAdapter.load(
      { kind: 'inline', path: 'valid.json' },
      context(),
    );
    const model = parseArtifactModel(output.payload);
    expect(model.artifact_type).toBe('codebase-map');
    expect(output.fingerprint).toBe(fingerprint(VALID_WRAPPER));
    expect(output.provenance).toEqual({
      sourceType: 'inline',
      ref: { kind: 'inline', path: 'valid.json' },
    });
  });

  it('rejects a source ref of the wrong kind', async () => {
    await expect(
      inlineSourceAdapter.load({ kind: 'nx-graph' }, context()),
    ).rejects.toThrow(/requires a source ref of kind inline, got nx-graph/u);
  });

  it('rejects a source file that cannot be read', async () => {
    await expect(
      inlineSourceAdapter.load(
        { kind: 'inline', path: 'absent.json' },
        context(),
      ),
    ).rejects.toThrow(/cannot read source file/u);
  });

  it('rejects a source file that is not valid JSON', async () => {
    await expect(
      inlineSourceAdapter.load(
        { kind: 'inline', path: 'broken.json' },
        context(),
      ),
    ).rejects.toThrow(/is not valid JSON/u);
  });
});
