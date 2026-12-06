import { detectPackageManager, getPackageManagerCommand } from '@nx/devkit';
import { afterEach, describe, expect, it } from 'vitest';
// Chạy qua entry công khai để test đúng bề mặt Nx tiêu thụ (index.ts chỉ re-export).
import { createNodes } from '../index';
import {
  cleanupTempDirs,
  contextFor,
  createFixture,
  type ServeTarget,
} from '../src/testing';

// Fixture nằm ở /tmp, không có lockfile hay field packageManager, nên pmc
// ổn định theo môi trường; tính cùng cách plugin tính thay vì hard-code.
const STORYBOOK_MAIN = [
  "import type { StorybookConfig } from '@storybook/vue3-vite';",
  'export default { framework: { name: "@storybook/vue3-vite" } } satisfies StorybookConfig;',
].join('\n');
const APP_MAIN = "import { createApp } from 'vue';\ncreateApp({});";

afterEach(cleanupTempDirs);

async function runCreateNodes(
  workspaceRoot: string,
  configFiles: string[],
): Promise<Record<string, { targets?: { serve?: ServeTarget } }>> {
  const results = await createNodes[1](
    configFiles,
    {},
    contextFor(workspaceRoot),
  );
  return Object.fromEntries(
    results.flatMap(([, value]) => Object.entries(value.projects ?? {})),
  );
}

describe('storybook branch', () => {
  it('infers serve for a Storybook config under src/ and binds it to the owning project', async () => {
    const dir = createFixture({
      'apps/web/project.json': JSON.stringify({ name: 'web' }),
      'apps/web/src/main.ts': STORYBOOK_MAIN,
    });
    const exec = getPackageManagerCommand(detectPackageManager(dir)).exec;

    const projects = await runCreateNodes(dir, ['apps/web/src/main.ts']);

    expect(Object.keys(projects)).toEqual(['apps/web']);
    const serve = projects['apps/web']?.targets?.serve;
    expect(serve?.command).toBe(`${exec} storybook dev --config-dir ./src`);
    expect(serve?.options?.cwd).toBe('apps/web');
    expect(serve?.continuous).toBe(true);
    expect(serve?.cache).toBe(false);
    expect(serve?.metadata?.technologies).toEqual(['storybook']);
  });

  it('infers nothing for an app-style main.ts without a @storybook reference', async () => {
    const dir = createFixture({
      'apps/app/project.json': JSON.stringify({ name: 'app' }),
      'apps/app/src/main.ts': APP_MAIN,
    });

    const projects = await runCreateNodes(dir, ['apps/app/src/main.ts']);

    expect(projects).toEqual({});
  });

  it('skips a root-level Storybook config when the workspace root has no project.json', async () => {
    const dir = createFixture({
      // package.json ở root không đủ: rule skip-root chỉ nhận project.json.
      'package.json': JSON.stringify({ name: 'root' }),
      'main.ts': STORYBOOK_MAIN,
    });

    const projects = await runCreateNodes(dir, ['main.ts']);

    expect(projects).toEqual({});
  });
});

describe('nuxt branch', () => {
  it('infers serve for a Nuxt config at the project root', async () => {
    const dir = createFixture({
      'apps/home/project.json': JSON.stringify({ name: 'home' }),
      'apps/home/nuxt.config.ts': 'export default defineNuxtConfig({});',
    });
    const exec = getPackageManagerCommand(detectPackageManager(dir)).exec;

    const projects = await runCreateNodes(dir, ['apps/home/nuxt.config.ts']);

    expect(Object.keys(projects)).toEqual(['apps/home']);
    const serve = projects['apps/home']?.targets?.serve;
    expect(serve?.command).toBe(`${exec} nuxt dev`);
    expect(serve?.options?.cwd).toBe('apps/home');
    expect(serve?.continuous).toBe(true);
    expect(serve?.cache).toBe(false);
    expect(serve?.metadata?.technologies).toEqual(['nuxt']);
  });

  it('skips a root-level Nuxt config when the workspace root has no project.json', async () => {
    const dir = createFixture({
      'nuxt.config.ts': 'export default defineNuxtConfig({});',
    });

    const projects = await runCreateNodes(dir, ['nuxt.config.ts']);

    expect(projects).toEqual({});
  });
});
