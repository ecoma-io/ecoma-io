import { defineCommand } from 'citty';

import { errorMessage } from '@workspace/process';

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
      // selectTools throw khi tên lạ nên mảng luôn đúng 1 entry; lặp là cách
      // bóc entry không cần branch chết cho compiler.
      for (const [name, tool] of selectTools(manifest, [args.tool])) {
        console.log(whichTool(name, tool, dirs));
      }
    } catch (error) {
      console.error(errorMessage(error));
      process.exitCode = 1;
    }
  },
});
