import { defineCommand } from 'citty';

import { errorMessage } from '@ecoma-io/process';

import {
  loadManifest,
  resolveDirs,
  selectTools,
  whichTool,
} from './library.ts';
import { workspaceRoot } from './workspace-root.ts';

/**
 * Subcommand `which`: in đường dẫn binary đã cài trong cache của một tool;
 * không fallback sang system PATH. Exit 1 khi tool không có trong manifest.
 */
export default defineCommand({
  meta: {
    name: 'which',
    description: 'Print the cached binary path for a tool',
  },
  args: {
    tool: {
      type: 'positional',
      required: true,
      description: 'Tool name',
    },
  },
  async run({ args }) {
    const root = workspaceRoot(),
      manifest = await loadManifest(`${root}/toolchain.yaml`),
      dirs = resolveDirs(root);

    try {
      const toolName = args.tool,
        selected = selectTools(manifest, [toolName]);

      if (selected.length === 0) {
        console.error(`Unknown tool '${toolName}' in manifest`);
        process.exitCode = 1;

        return;
      }

      const entry = selected[0];

      if (entry === undefined) {
        console.error(`Unknown tool '${toolName}' in manifest`);
        process.exitCode = 1;

        return;
      }

      console.log(whichTool(entry[0], entry[1], dirs));
    } catch (error) {
      console.error(errorMessage(error));
      process.exitCode = 1;
    }
  },
});
