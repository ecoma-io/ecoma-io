import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { parseArtifactModel } from '../src/domain/artifact-model';
import { parseCodebaseMapPayload } from '../src/domain/types/codebase-map';
import { nxGraphSourceAdapter } from '../src/sources/nx-graph';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');

function adapterContext(): {
  workspaceRoot: string;
  log: () => undefined;
} {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

function workspaceWithFakeNx(script: string): string {
  const root = mkdtempSync(join(tmpdir(), 'va-nx-fake-'));
  const bin = join(root, 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  const nx = join(bin, 'nx');
  writeFileSync(nx, `#!/bin/sh\n${script}\n`);
  chmodSync(nx, 0o755);
  return root;
}

describe('nx-graph source adapter against the real workspace', () => {
  it('loads the workspace graph as a codebase-map model with a fingerprint', async () => {
    const output = await nxGraphSourceAdapter.load(
      { kind: 'nx-graph' },
      adapterContext(),
    );
    const model = parseArtifactModel(output.payload);
    expect(model.schema_version).toBe(1);
    expect(model.artifact_type).toBe('codebase-map');
    const payload = parseCodebaseMapPayload(model.payload);
    expect(payload.nodes.length).toBeGreaterThan(10);
    for (const node of payload.nodes) {
      expect(typeof node.description).toBe('string');
    }
    const ids = payload.nodes.map((node) => node.id);
    expect([...ids].sort()).toEqual(ids);
    const idSet = new Set(ids);
    for (const edge of payload.edges) {
      expect(idSet.has(edge.from) && idSet.has(edge.to)).toBe(true);
    }
    const selfNode = payload.nodes.find(
      (node) => node.id === 'visual-artifacts-cli',
    );
    expect(selfNode).toMatchObject({ kind: 'tool', group: 'tools/cli' });
    expect(output.fingerprint).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(output.provenance).toEqual({
      sourceType: 'nx-graph',
      ref: { kind: 'nx-graph' },
    });
  });

  it('rejects a source ref of the wrong kind', async () => {
    await expect(
      nxGraphSourceAdapter.load(
        { kind: 'inline', path: 'x' },
        adapterContext(),
      ),
    ).rejects.toThrow(/requires a source ref of kind nx-graph/u);
  });

  it('rejects when the nx graph command cannot run', async () => {
    const absentRoot = join(mkdtempSync(join(tmpdir(), 'va-nx-')), 'gone');
    await expect(
      nxGraphSourceAdapter.load(
        { kind: 'nx-graph' },
        {
          workspaceRoot: absentRoot,
          log: () => undefined,
        },
      ),
    ).rejects.toThrow(/nx graph command failed/u);
  });

  it('honors the NX_GRAPH_TIMEOUT_MS override when the nx graph command hangs', async () => {
    const root = workspaceWithFakeNx('exec sleep 30');
    process.env.NX_GRAPH_TIMEOUT_MS = '300';
    try {
      await expect(
        nxGraphSourceAdapter.load(
          { kind: 'nx-graph' },
          { workspaceRoot: root, log: () => undefined },
        ),
      ).rejects.toThrow(/command timed out after 300 ms/u);
    } finally {
      delete process.env.NX_GRAPH_TIMEOUT_MS;
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports the exit code and stderr when the nx graph command fails', async () => {
    const root = workspaceWithFakeNx('echo boom >&2\nexit 3');
    try {
      await expect(
        nxGraphSourceAdapter.load(
          { kind: 'nx-graph' },
          { workspaceRoot: root, log: () => undefined },
        ),
      ).rejects.toThrow(/exit code 3: boom/u);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
