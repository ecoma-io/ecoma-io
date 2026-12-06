import { createTempFixture } from '@workspace/test-utils';

const fixtures: { cleanup(): void }[] = [];

export function createFixture(files: Record<string, string>): string {
  const fixture = createTempFixture({ files, prefix: 'nx-plugin-typecheck-' });
  fixtures.push(fixture);
  return fixture.dir;
}

export function cleanupTempDirs(): void {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
}
