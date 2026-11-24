import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineCommand } from 'citty';

import { run } from '@ecoma-io/process';

import { resolveWorkspaceRoot } from './workspace-root.ts';

interface GraphNode {
  data?: { root?: string; metadata?: { description?: string } };
}

export function formatCodebaseMap(graphJson: unknown): string {
  const nodes =
    (graphJson as { graph?: { nodes?: Record<string, GraphNode> } } | undefined)
      ?.graph?.nodes ?? {};

  return Object.entries(nodes)
    .filter(
      ([name, node]) =>
        !name.startsWith('npm::') && node.data?.root !== undefined,
    )
    .map(([name, node]) => {
      const description = node.data?.metadata?.description ?? '';
      return description === ''
        ? `${name} (${node.data?.root}):`
        : `${name} (${node.data?.root}): ${description}`;
    })
    .sort()
    .join('\n');
}

export default defineCommand({
  meta: {
    name: 'codebase-map',
    description:
      'Print one line per Nx project: [name] ([root]): [description]',
  },
  async run() {
    const root = resolveWorkspaceRoot();
    const dir = mkdtempSync(join(tmpdir(), 'agent-hooks-codebase-map-'));
    const graphPath = join(dir, 'graph.json');

    try {
      const result = await run(
        ['pnpm', 'exec', 'nx', 'graph', `--file=${graphPath}`],
        { cwd: root },
      );

      if (result.spawnError !== undefined || result.status !== 0) {
        const reason = result.spawnError?.message ?? result.stderr.trim();
        console.error(`nx graph failed: ${reason}`);
        process.exitCode = 1;

        return;
      }

      console.log(
        formatCodebaseMap(JSON.parse(readFileSync(graphPath, 'utf8'))),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
});
