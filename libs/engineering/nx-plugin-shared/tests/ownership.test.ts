import { afterEach, describe, expect, it } from 'vitest';

import { createTempFixture } from '@workspace/test-utils';

import { isInsideExistingProject, isRootProject } from '../src/ownership.ts';

const fixtures: { cleanup(): void }[] = [];

function workspace(files: Record<string, string>): string {
  const fixture = createTempFixture({ files });
  fixtures.push(fixture);
  return fixture.dir;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

describe('isRootProject', () => {
  it('accepts any non-root project', () => {
    const root = workspace({});

    expect(isRootProject(root, 'apps/demo')).toBe(true);
  });

  it('rejects the workspace root without a project.json', () => {
    const root = workspace({});

    expect(isRootProject(root, '.')).toBe(false);
  });

  it('accepts the workspace root with a project.json', () => {
    const root = workspace({ 'project.json': '{}' });

    expect(isRootProject(root, '.')).toBe(true);
  });

  it('does not count a root package.json as project registration', () => {
    const root = workspace({ 'package.json': '{}' });

    expect(isRootProject(root, '.')).toBe(false);
  });
});

describe('isInsideExistingProject', () => {
  it('accepts a manifest with no project.json ancestor', () => {
    const root = workspace({});

    expect(isInsideExistingProject(root, 'apps/demo')).toBe(false);
  });

  it('claims a manifest nested under an immediate project.json parent', () => {
    const root = workspace({ 'apps/demo/project.json': '{}' });

    expect(isInsideExistingProject(root, 'apps/demo/src/sub')).toBe(true);
  });

  it('claims a vendored manifest under a grandparent project', () => {
    // Case thật: helper crate vendored trong tools/cli/archify/src/code-analysis.
    const root = workspace({ 'tools/cli/archify/project.json': '{}' });

    expect(
      isInsideExistingProject(root, 'tools/cli/archify/src/code-analysis'),
    ).toBe(true);
  });

  it('ignores sibling project.json files outside the ancestor chain', () => {
    const root = workspace({ 'libs/other/project.json': '{}' });

    expect(isInsideExistingProject(root, 'apps/demo')).toBe(false);
  });

  it('never claims the workspace root itself', () => {
    const root = workspace({ 'project.json': '{}' });

    // Root là việc của isRootProject; duyệt cha ở đây không xét root.
    expect(isInsideExistingProject(root, '.')).toBe(false);
  });
});
