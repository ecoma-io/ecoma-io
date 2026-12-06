import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Schema, validateOptsAgainstSchema } from 'nx/src/utils/params';

// JSON import thay vì `import schema from './schema.json'`: import JSON đưa
// schema.json vào file list của tsconfig.spec và TS6307 trong solution build.
const schema = JSON.parse(
  readFileSync(new URL('./schema.json', import.meta.url), 'utf8'),
) as Schema;

// Nx batch workers merge CLI flags (`--dry-run`, `--verbose`, …) into task
// overrides and validate them against this schema outside any catch block
// (runTasks in nx/dist/tasks-runner/batch/run-batch.js). Rejecting those keys
// kills the worker with an unhandled rejection and fails the whole batch, so
// the schema must tolerate the passthrough payload Nx actually sends.
const nxPassthroughOverrides = {
  'dry-run': true,
  __overrides_unparsed__: ['--dry-run'],
};

describe('tsc executor schema', () => {
  it('accepts Nx CLI passthrough overrides merged into target options', () => {
    expect(() => {
      validateOptsAgainstSchema(
        {
          cwd: 'tools/plugins/nx/typecheck',
          tsConfig: 'tsconfig.json',
          ...nxPassthroughOverrides,
        },
        schema,
      );
    }).not.toThrow();
  });
});
