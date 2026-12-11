import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createGitRepo } from '@workspace/test-utils';

import { createEvidenceProbe } from '../src/domain/evidence-probe-fs';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');

let root: string;
let repo: ReturnType<typeof createGitRepo>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'visual-artifacts-probe-'));
  writeFileSync(join(root, 'lines.txt'), 'a\nb\nc');
  writeFileSync(join(root, 'empty.txt'), '');
  writeFileSync(join(root, 'newline.txt'), 'a\nb\n');
  writeFileSync(join(root, 'huge.txt'), 'x'.repeat(5 * 1024 * 1024 + 1));
  writeFileSync(
    join(root, 'mod.ts'),
    'export class Publisher {\n  publish(): void {}\n}\nexport interface PublishTarget {}\n',
  );
  writeFileSync(join(root, 'notes.md'), 'cites buildSidecar here\n');
  mkdirSync(join(root, 'nested'));
  writeFileSync(join(root, 'nested', 'real.txt'), 'one\n');
  symlinkSync(join(root, 'nested', 'real.txt'), join(root, 'inside-link.txt'));
  symlinkSync(
    join(tmpdir(), 'outside-probe-target'),
    join(root, 'escape-link.txt'),
  );
  repo = createGitRepo({
    prefix: 'visual-artifacts-probe-git-',
    files: { 'evidence.txt': 'committed\n' },
    initialCommit: true,
  });
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  repo.cleanup();
});

describe('filesystem evidence probe', () => {
  it('counts lines with and without a trailing newline', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.lineCount('newline.txt')).toBe(2);
    expect(probe.lineCount('lines.txt')).toBe(3);
    expect(probe.lineCount('empty.txt')).toBe(0);
  });

  it('declines to count a file beyond the size cap', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.lineCount('huge.txt')).toBeUndefined();
  });

  it('reports directories as missing files', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.fileExists('nested')).toBe(false);
    expect(probe.fileExists('nested/real.txt')).toBe(true);
    expect(probe.lineCount('nested')).toBeUndefined();
  });

  it('follows symlinks that resolve inside the workspace', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.fileExists('inside-link.txt')).toBe(true);
    expect(probe.lineCount('inside-link.txt')).toBe(1);
  });

  it('treats symlinks escaping the workspace as missing', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.fileExists('escape-link.txt')).toBe(false);
    expect(probe.lineCount('escape-link.txt')).toBeUndefined();
  });

  it('reports declared TypeScript symbols through the parser', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.declaresSymbol('mod.ts', 'Publisher')).toBe(true);
    expect(probe.declaresSymbol('mod.ts', 'PublishTarget')).toBe(true);
    expect(probe.declaresSymbol('mod.ts', 'Publisher.publish')).toBe(true);
    expect(probe.declaresSymbol('mod.ts', 'Ghost')).toBe(false);
    expect(probe.declaresSymbol('mod.ts', 'Ghost.publish')).toBe(false);
  });

  it('matches symbols in non-TypeScript files by word boundary', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.declaresSymbol('notes.md', 'buildSidecar')).toBe(true);
    expect(probe.declaresSymbol('notes.md', 'Sidecar')).toBe(false);
  });

  it('declines to verify symbols for unsafe or missing paths', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.declaresSymbol('../outside.ts', 'Publisher')).toBeUndefined();
    expect(probe.declaresSymbol('absent.ts', 'Publisher')).toBeUndefined();
    expect(probe.declaresSymbol('nested', 'Publisher')).toBeUndefined();
  });
});

describe('git evidence probe', () => {
  it('verifies a commit that exists in a real repository', () => {
    const sha = repo.git(['rev-parse', 'HEAD']).trim();
    const probe = createEvidenceProbe(repo.dir);
    expect(probe.commitExists(sha)).toBe(true);
  });

  it('rejects a commit sha that is not in the repository', () => {
    const probe = createEvidenceProbe(repo.dir);
    expect(probe.commitExists('deadbeefdeadbeef')).toBe(false);
  });

  it('rejects a commit outside a non-repository workspace', () => {
    const probe = createEvidenceProbe(root);
    expect(probe.commitExists('deadbeefdeadbeef')).toBe(false);
  });

  it('verifies the workspace commit through the workspace root probe', () => {
    const probe = createEvidenceProbe(WORKSPACE_ROOT);
    expect(
      probe.fileExists('tools/cli/visual-artifacts/src/domain/sidecar.ts'),
    ).toBe(true);
    expect(probe.commitExists('deadbeefdeadbeef')).toBe(false);
  });
});
