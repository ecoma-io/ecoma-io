import { defineCommand } from 'citty';

import { errorMessage } from '@workspace/process';

import { loadManifest } from './library.ts';
import { workspaceRoot } from './workspace-root.ts';

/**
 * Subcommand `validate`: parse và validate manifest, báo lỗi chi tiết khi bất
 * hợp lệ. Exit 0 khi manifest hợp lệ, 1 khi không.
 */
export default defineCommand({
  meta: {
    name: 'validate',
    description: 'Validate the toolchain manifest',
  },
  args: {},
  async run() {
    const root = workspaceRoot();

    try {
      const manifest = await loadManifest(`${root}/toolchain.yaml`);

      console.log(
        `manifest valid: ${Object.keys(manifest.tools).length} tool(s), schema_version ${manifest.schema_version}`,
      );
    } catch (error) {
      console.error(errorMessage(error));
      process.exitCode = 1;
    }
  },
});
