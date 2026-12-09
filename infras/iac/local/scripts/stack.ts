import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { deploymentSlug, localSchema } from '@workspace/deployment-id';

import { worktreeRootFrom } from '../src/paths';

const scriptDir = path.resolve(fileURLToPath(new URL('.', import.meta.url)));
const programDir = path.resolve(scriptDir, '..');
const worktreePath = worktreeRootFrom(scriptDir);
const stack = localSchema(worktreePath);

process.env.PULUMI_CONFIG_PASSPHRASE ??= '';

const runPulumi = (args: string[]): number => {
  const result = spawnSync('pulumi', args, {
    cwd: programDir,
    stdio: 'inherit',
  });
  if (result.error) {
    throw result.error;
  }
  return result.status ?? 1;
};

const ensureStack = (): void => {
  const selected = spawnSync('pulumi', ['stack', 'select', stack], {
    cwd: programDir,
  });
  if ((selected.status ?? 1) !== 0) {
    process.exit(runPulumi(['stack', 'init', stack]));
  }
};

const tagPreviewImage = (): void => {
  const iidPath = path.join(worktreePath, '.ecoma-local', 'preview-image-id');
  if (!fs.existsSync(iidPath)) {
    throw new Error(`missing ${iidPath}; run nx build preview-container first`);
  }
  const imageId = fs.readFileSync(iidPath, 'utf8').trim();
  const imageTag = `ecoma-preview:${deploymentSlug(stack)}`;
  const result = spawnSync('docker', ['tag', imageId, imageTag], {
    stdio: 'inherit',
  });
  if ((result.status ?? 1) !== 0) {
    throw new Error(`docker tag ${imageId} ${imageTag} failed`);
  }
};

const subcommand = process.argv[2];
runPulumi(['login', '--local']);
if (subcommand === 'up') {
  ensureStack();
  tagPreviewImage();
  process.exit(runPulumi(['up', '--refresh', '--yes', '--stack', stack]));
} else if (subcommand === 'destroy' || subcommand === 'refresh') {
  process.exit(runPulumi([subcommand, '--yes', '--stack', stack]));
} else {
  throw new Error(
    `usage: tsx scripts/stack.ts <up|destroy|refresh>, got ${String(subcommand)}`,
  );
}
