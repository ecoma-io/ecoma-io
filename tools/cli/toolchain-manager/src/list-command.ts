import { defineCommand } from 'citty';

import { errorMessage } from '@workspace/process';

import {
  checkTool,
  loadManifest,
  resolveDirs,
  selectTools,
} from './library.ts';
import type { ToolStatus } from './library.ts';
import { workspaceRoot } from './workspace-root.ts';

/**
 * Subcommand `list`: in trạng thái cài đặt của mọi tool dạng bảng, hoặc JSON
 * ổn định khi có `--json`.
 */
export default defineCommand({
  meta: {
    name: 'list',
    description: 'List tool versions and installation status',
  },
  args: {
    json: {
      type: 'boolean',
      description: 'Emit stable JSON output',
    },
  },
  async run({ args }) {
    try {
      const root = workspaceRoot(),
        manifest = await loadManifest(`${root}/toolchain.yaml`),
        selected = selectTools(manifest),
        dirs = resolveDirs(root);

      const statuses: ToolStatus[] = [];

      for (const [name, tool] of selected) {
        statuses.push(await checkTool(name, tool, dirs));
      }

      if (args.json === true) {
        // JSON ổn định: field order cố định theo shape ToolStatus.
        console.log(JSON.stringify(statuses));
      } else {
        for (const status of statuses) {
          const state = status.installed
            ? 'installed'
            : `not installed (${status.problem})`;

          console.log(`${status.name} ${status.version} ${state}`);
        }
      }
    } catch (error) {
      console.error(`list failed: ${errorMessage(error)}`);
      process.exitCode = 1;
    }
  },
});
