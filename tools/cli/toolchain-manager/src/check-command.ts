import { defineCommand } from 'citty';

import { errorMessage } from '@workspace/process';

import {
  checkTool,
  loadManifest,
  resolveDirs,
  selectTools,
} from './library.ts';
import { workspaceRoot } from './workspace-root.ts';

/**
 * Subcommand `check`: verify mọi tool (hoặc tool được chọn qua `--tool`,
 * lặp lại được): binary tồn tại, metadata khớp, binary report đúng version.
 * Exit 1 khi có tool không ổn.
 */
export default defineCommand({
  meta: {
    name: 'check',
    description: 'Check installed tools against the manifest (default: all)',
  },
  args: {
    tool: {
      type: 'string',
      required: false,
      description: 'Tool name to check (repeatable; default: all tools)',
    },
  },
  async run({ args }) {
    const root = workspaceRoot(),
      manifest = await loadManifest(`${root}/toolchain.yaml`),
      dirs = resolveDirs(root),
      rawNames = args.tool,
      names =
        rawNames === undefined
          ? undefined
          : Array.isArray(rawNames)
            ? rawNames
            : [rawNames];

    try {
      const selected = selectTools(manifest, names);
      let failed = false;

      for (const [name, tool] of selected) {
        const status = await checkTool(name, tool, dirs);

        if (status.installed) {
          console.log(`${name} ${status.version} ok`);
        } else {
          failed = true;
          console.error(`${name} ${status.version}: ${status.problem}`);
        }
      }

      if (failed) {
        process.exitCode = 1;
      }
    } catch (error) {
      console.error(`check failed: ${errorMessage(error)}`);
      process.exitCode = 1;
    }
  },
});
