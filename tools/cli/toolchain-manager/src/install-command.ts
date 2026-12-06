import { defineCommand } from 'citty';

import { errorMessage } from '@workspace/process';

import {
  installTool,
  loadManifest,
  resolveDirs,
  selectTools,
} from './library.ts';
import { workspaceRoot } from './workspace-root.ts';

/**
 * Subcommand `install`: cài mọi tool trong manifest (hoặc tool được chọn qua
 * `--tool`, lặp lại được), idempotent, verify checksum + version.
 */
export default defineCommand({
  meta: {
    name: 'install',
    description: 'Install tools from the manifest (default: all tools)',
  },
  args: {
    tool: {
      type: 'string',
      required: false,
      description: 'Tool name to install (repeatable; default: all tools)',
    },
  },
  async run({ args }) {
    const root = workspaceRoot(),
      manifest = await loadManifest(`${root}/toolchain.yaml`),
      dirs = resolveDirs(root);

    // `--tool` lặp lại được: citty gom thành array khi có nhiều lần xuất hiện.
    const rawNames = args.tool,
      names =
        rawNames === undefined
          ? undefined
          : Array.isArray(rawNames)
            ? rawNames
            : [rawNames];

    try {
      const selected = selectTools(manifest, names);

      for (const [name, tool] of selected) {
        const source = await installTool(name, tool, dirs);

        console.log(`${name} ${tool.version} ${source}`);
      }
    } catch (error) {
      console.error(`install failed: ${errorMessage(error)}`);
      process.exitCode = 1;
    }
  },
});
