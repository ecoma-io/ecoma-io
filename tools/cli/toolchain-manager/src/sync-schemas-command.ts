import { defineCommand } from 'citty';

import { errorMessage } from '@workspace/process';

import { loadManifest } from './library.ts';
import { syncSchemas } from './schema-sync.ts';
import type { SchemaSyncEntry } from './schema-sync.ts';
import { workspaceRoot } from './workspace-root.ts';

/**
 * Chuỗi một dòng mô tả kết quả sync một schema, khớp house style của `list`.
 * @returns Dòng text như `downloaded <url> -> <file>`.
 */
function formatEntry(entry: SchemaSyncEntry): string {
  const file = entry.file.split('/').pop() ?? entry.file;

  return `${entry.status} ${entry.url} -> ${file}`;
}

/**
 * Subcommand `sync-schemas`: quét `$schema` remote trong repo, tải về
 * `.schemas/` với conditional GET (ETag), ghi catalog.json cho
 * schema-resolver của ESLint. Có entry 'stale' (lỗi mạng) → exit 1
 * để CI phát hiện catalog có thể thiếu schema mới.
 */
export default defineCommand({
  meta: {
    name: 'sync-schemas',
    description:
      'Download and cache JSON Schemas referenced by $schema refs into .schemas/',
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
        result = await syncSchemas({ manifest, root });

      if (args.json === true) {
        console.log(JSON.stringify(result));
      } else {
        for (const entry of result.entries) {
          console.log(formatEntry(entry));
        }

        for (const name of result.pruned) {
          console.log(`pruned ${name}`);
        }

        if (result.pruneSkipped) {
          console.log(
            'prune skipped: schema content unavailable for some entries',
          );
        }
      }

      if (result.entries.some((entry) => entry.status === 'stale')) {
        console.error(
          'One or more schemas could not be fetched; .schemas/ may be stale.',
        );
        process.exitCode = 1;
      }
    } catch (error) {
      console.error(`sync-schemas failed: ${errorMessage(error)}`);
      process.exitCode = 1;
    }
  },
});
