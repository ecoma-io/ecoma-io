import { execFileSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  mkdirSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { gitEnvironment } from '../src/index';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CLI_ENTRY = join(WORKSPACE_ROOT, 'tools/cli/language-policy/index.ts');
const TSX = join(WORKSPACE_ROOT, 'node_modules/.bin/tsx');
const FIXTURES = join(import.meta.dirname, './.fixtures');

// Fixture files are stored with a `.fixture` storage extension (a code-text
// fixture under tools/** would otherwise enter the typed-lint scope); the map
// restores their real names inside the scratch workspace.
const COPY_MAP: Readonly<Record<string, string>> = {
  'ts/descriptions.ts.fixture': 'src/descriptions.ts',
  'go/flags.go.fixture': 'src/flags.go',
  'vue/app.vue.fixture': 'src/app.vue',
  'rs/lib.rs.fixture': 'src/lib.rs',
  'clean/clean.ts.fixture': 'clean/clean.ts',
  'clean/clean.go.fixture': 'clean/clean.go',
  'exempt/skipped.test.ts.fixture': 'src/skipped.test.ts',
  'exempt/words/custom.ts.fixture':
    'libs/foundation/quality/english-validator/src/words/custom.ts',
  'exempt/locales/app.vue.fixture': 'locales/app.vue',
  'exempt/snap/inner.go.fixture': '.snapshots/inner.go',
  'unknown/data.json': 'data.json',
  'unknown/notes.md.fixture': 'notes.md',
  'config/ci.yaml.fixture': 'deploy/ci.yaml',
  'docs/guide.md.fixture': 'docs/guide.md',
  'env/local.env.fixture': 'apps/api/.env.local',
  'docker/docker.fixture': 'Dockerfile',
};

let workspace: string;

function copied(relPath: string): { path: string; lines: string[] } {
  const path = join(workspace, relPath);
  return { path: relPath, lines: readFileSync(path, 'utf-8').split('\n') };
}

function lineOf(entry: { lines: string[] }, marker: string): number {
  const index = entry.lines.findIndex((line) => line.includes(marker));
  expect(
    index,
    `marker ${JSON.stringify(marker)} not found`,
  ).toBeGreaterThanOrEqual(0);
  return index + 1;
}

function lineText(
  entry: { path: string; lines: string[] },
  line: number,
): string {
  const text = entry.lines[line - 1];
  if (text === undefined) {
    throw new Error(`line ${line} missing in ${entry.path}`);
  }
  return text;
}

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

function runCli(
  args: string[],
  cwd: string = workspace,
  env?: NodeJS.ProcessEnv,
  input?: string,
): RunResult {
  try {
    const stdout = execFileSync(TSX, [CLI_ENTRY, ...args], {
      cwd,
      encoding: 'utf-8',
      env: env === undefined ? undefined : { ...process.env, ...env },
      input,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const failure = error as {
      status?: number;
      stdout?: string;
      stderr?: string;
    };
    return {
      status: failure.status ?? -1,
      stdout: failure.stdout ?? '',
      stderr: failure.stderr ?? '',
    };
  }
}

function findingsFor(stdout: string, relPath: string): string[] {
  return stdout.split('\n').filter((line) => line.startsWith(`${relPath}:`));
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'language-policy-cli-'));
  // listTrackedFiles resolves --root via git ls-files, so the scratch
  // workspace must be a git repository.
  execFileSync('git', ['init', '-q'], {
    cwd: workspace,
    env: gitEnvironment(),
  });
  for (const [from, to] of Object.entries(COPY_MAP)) {
    const target = join(workspace, to);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, readFileSync(join(FIXTURES, from), 'utf-8'));
  }
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

describe('language-policy CLI end to end', () => {
  it('fails a Go file with findings at the exact positions of literal, escaped and raw strings', () => {
    const entry = copied('src/flags.go');
    const result = runCli(['src/flags.go']);
    expect(result.status).toBe(1);
    const findings = findingsFor(result.stdout, 'src/flags.go');
    for (const marker of [
      'Ngôn ngữ của bản dịch',
      'Thời gian chờ giữa các lần hỏi CI',
      'Nội dung đang được xây dựng',
    ]) {
      const line = lineOf(entry, marker);
      const column = lineText(entry, line).indexOf(marker) + 1;
      expect(
        findings.some((f) =>
          f.startsWith(`src/flags.go:${line}:${column}: BLOCK`),
        ),
      ).toBe(true);
    }
    // The VN comment line and the rune literal line must never appear.
    expect(
      findings.some((f) =>
        f.startsWith(`src/flags.go:${lineOf(entry, '// Nội dung bình luận')}:`),
      ),
    ).toBe(false);
    expect(
      findings.some((f) =>
        f.startsWith(`src/flags.go:${lineOf(entry, "r := 'ế'")}:`),
      ),
    ).toBe(false);
    expect(
      result.stdout
        .trimEnd()
        .endsWith(
          'Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable. See the english-validator and vi-en-validator wordlist policies.',
        ),
    ).toBe(true);
  });

  it('fails a TS file on literal, template and ASCII-only Vietnamese but stays silent on REVIEW', () => {
    const entry = copied('src/descriptions.ts');
    const result = runCli(['src/descriptions.ts']);
    expect(result.status).toBe(1);
    const findings = findingsFor(result.stdout, 'src/descriptions.ts');
    expect(
      findings.some((f) =>
        f.startsWith(
          `src/descriptions.ts:${lineOf(entry, 'Quản lý và cài đặt')}:`,
        ),
      ),
    ).toBe(true);
    expect(
      findings.some((f) =>
        f.startsWith(`src/descriptions.ts:${lineOf(entry, 'Xin chào')}:`),
      ),
    ).toBe(true);
    // ASCII Vietnamese outside the wordlist catch: the word-layer BLOCK.
    expect(
      findings.some((f) =>
        f.startsWith(`src/descriptions.ts:${lineOf(entry, 'khong co dau')}:`),
      ),
    ).toBe(true);
    // REVIEW verdict ("may nut bam") is tolerated with no output line.
    expect(
      findings.some((f) =>
        f.startsWith(`src/descriptions.ts:${lineOf(entry, 'may nut bam')}:`),
      ),
    ).toBe(false);
    expect(
      findings.some((f) =>
        f.startsWith(
          `src/descriptions.ts:${lineOf(entry, '// Nội dung bình luận')}:`,
        ),
      ),
    ).toBe(false);
  });

  it('reports Vue template text, static attributes and script strings at real file positions', () => {
    const entry = copied('src/app.vue');
    const result = runCli(['src/app.vue']);
    expect(result.status).toBe(1);
    const findings = findingsFor(result.stdout, 'src/app.vue');
    const templateLine = lineOf(entry, 'aria-label');
    const templateText = lineText(entry, templateLine);
    const attrColumn = templateText.indexOf('"Nút ghi âm"') + 2;
    expect(findings).toContainEqual(
      `src/app.vue:${templateLine}:${attrColumn}: BLOCK "ú" — Accented Latin character 'ú' (U+00FA). Text must be written in English.`,
    );
    // Template text node findings sit at the text start, not the char offset.
    const textColumn = templateText.indexOf('Ghi âm') + 1;
    expect(
      findings.some((f) =>
        f.startsWith(`src/app.vue:${templateLine}:${textColumn}:`),
      ),
    ).toBe(true);
    expect(
      findings.some((f) =>
        f.startsWith(`src/app.vue:${lineOf(entry, 'Trang chủ của Ecoma')}:`),
      ),
    ).toBe(true);
    expect(
      findings.some((f) =>
        f.startsWith(
          `src/app.vue:${lineOf(entry, '<!-- Nội dung bình luận')}:`,
        ),
      ),
    ).toBe(false);
  });

  it('decodes Rust unicode escapes and keeps raw and byte string content as-is', () => {
    const entry = copied('src/lib.rs');
    const result = runCli(['src/lib.rs']);
    expect(result.status).toBe(1);
    const findings = findingsFor(result.stdout, 'src/lib.rs');
    expect(
      findings.some((f) =>
        f.startsWith(`src/lib.rs:${lineOf(entry, 'Trạng thái đang chạy')}:`),
      ),
    ).toBe(true);
    // The \u{1ebf} escape decodes to ế before validation.
    expect(
      findings.some(
        (f) =>
          f.startsWith(`src/lib.rs:${lineOf(entry, '\\u{1ebf}')}:`) &&
          f.includes('ế'),
      ),
    ).toBe(true);
    expect(
      findings.some((f) => f.startsWith(`src/lib.rs:${lineOf(entry, 'r#"')}:`)),
    ).toBe(true);
    // Char literal, byte string and comment lines never produce findings.
    expect(
      findings.some((f) =>
        f.startsWith(`src/lib.rs:${lineOf(entry, "let ch = 'ế'")}:`),
      ),
    ).toBe(false);
    expect(
      findings.some((f) =>
        f.startsWith(`src/lib.rs:${lineOf(entry, 'b"bytes')}:`),
      ),
    ).toBe(false);
    expect(
      findings.some((f) =>
        f.startsWith(`src/lib.rs:${lineOf(entry, '// Nội dung bình luận')}:`),
      ),
    ).toBe(false);
  });

  it('exits 0 with no output for exempted paths, unknown extensions and clean files', () => {
    const result = runCli([
      'src/skipped.test.ts',
      'libs/foundation/quality/english-validator/src/words/custom.ts',
      'locales/app.vue',
      '.snapshots/inner.go',
      'data.json',
      'notes.md',
      'clean/clean.ts',
      'clean/clean.go',
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('exits 0 when the batch contains no known-extension file at all', () => {
    const result = runCli(['data.json']);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('honors ignore globs from language-policy.json in the workspace root', () => {
    const configPath = join(workspace, 'language-policy.json');
    writeFileSync(
      configPath,
      JSON.stringify({ ignore: ['src/flags.go', 'deploy/**'] }),
    );
    try {
      const result = runCli(['src/flags.go', 'deploy/ci.yaml']);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
    } finally {
      rmSync(configPath);
    }
  });

  it('exits 2 with the config path when language-policy.json is invalid', () => {
    const configPath = join(workspace, 'language-policy.json');
    writeFileSync(configPath, '{ not json');
    try {
      const result = runCli(['src/flags.go']);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain('language-policy.json');
    } finally {
      rmSync(configPath);
    }
  });

  it('walks a directory respecting the exemption list when given --root', () => {
    const result = runCli(['--root', workspace], WORKSPACE_ROOT);
    expect(result.status).toBe(1);
    const findings = result.stdout
      .split('\n')
      .filter((line) => line.includes(': BLOCK'));
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.some((f) => f.startsWith('src/flags.go:'))).toBe(true);
    expect(findings.some((f) => f.startsWith('src/descriptions.ts:'))).toBe(
      true,
    );
    expect(findings.some((f) => f.startsWith('src/app.vue:'))).toBe(true);
    expect(findings.some((f) => f.startsWith('src/lib.rs:'))).toBe(true);
    // Exempt shapes inside the same tree stay silent.
    expect(findings.some((f) => f.includes('skipped.test.ts'))).toBe(false);
    expect(
      findings.some((f) =>
        f.startsWith('libs/foundation/quality/english-validator/src/words/'),
      ),
    ).toBe(false);
    expect(findings.some((f) => f.startsWith('locales/'))).toBe(false);
    expect(findings.some((f) => f.startsWith('.snapshots/'))).toBe(false);
    expect(
      findings.some(
        (f) => f.startsWith('data.json') || f.startsWith('styles.css'),
      ),
    ).toBe(false);
  });

  it('walks the --root repository even under hostile git environment variables', () => {
    const result = runCli(['--root', workspace], WORKSPACE_ROOT, {
      GIT_DIR: join(WORKSPACE_ROOT, '.git'),
      GIT_WORK_TREE: WORKSPACE_ROOT,
      GIT_INDEX_FILE: join(workspace, 'hostile-index'),
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('');
    expect(findingsFor(result.stdout, 'src/flags.go').length).toBeGreaterThan(
      0,
    );
    expect(findingsFor(result.stdout, 'src/app.vue').length).toBeGreaterThan(0);
  });

  it('exits 2 with a stderr message for an unreadable file', () => {
    const result = runCli(['src/does-not-exist.go']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('cannot read');
    expect(result.stdout).toBe('');
  });

  it('exits 2 with usage guidance when called with neither files nor --root', () => {
    const result = runCli([]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('no input files and no --root directory');
  });
});

describe('language-policy comment and prose checks end to end', () => {
  it('accepts English yaml, env, Dockerfile comments and markdown prose while the ratio starts at 0', () => {
    const result = runCli([
      'deploy/ci.yaml',
      'apps/api/.env.local',
      'Dockerfile',
      'docs/guide.md',
    ]);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });

  it('exits 0 for a clean Vietnamese markdown batch', () => {
    const result = runCli(['notes.md']);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
  });
});

describe('language-policy --pr-body-file end to end', () => {
  it('passes a Vietnamese or English body piped on stdin silently', () => {
    const vietnamese = runCli(
      ['--pr-body-file', '-'],
      undefined,
      undefined,
      'Gate chạy trước khi mergedAt xuất hiện trong statusCheckRollup.',
    );
    expect(vietnamese.status).toBe(0);
    expect(vietnamese.stdout).toBe('');
    expect(vietnamese.stderr).toBe('');

    const english = runCli(
      ['--pr-body-file', '-'],
      undefined,
      undefined,
      'Update the configuration defaults.',
    );
    expect(english.status).toBe(0);
    expect(english.stderr).toBe('');
  });

  it('fails a REVIEW body piped on stdin with findings on stderr', () => {
    const result = runCli(
      ['--pr-body-file', '-'],
      undefined,
      undefined,
      'Après le rapport de suppression du café',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('[pr-body]');
    expect(result.stderr).toContain('verdict REVIEW');
  });

  it('fails an empty body piped on stdin', () => {
    const result = runCli(
      ['--pr-body-file', '-'],
      undefined,
      undefined,
      '  \n',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('the pull request body is empty');
  });

  it('validates a body file by path and exits silently when it passes', () => {
    const bodyPath = join(workspace, 'pr-body.md');
    writeFileSync(bodyPath, 'Body mô tả merge queue và statusCheckRollup.');
    const result = runCli(['--pr-body-file', bodyPath], WORKSPACE_ROOT);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  it('exits 2 with a stderr message when the body file does not exist', () => {
    const result = runCli(['--pr-body-file', join(workspace, 'missing.md')]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('cannot read the pull request body');
  });

  it('passes a body whose only third-language text sits inside a URL', () => {
    const result = runCli(
      ['--pr-body-file', '-'],
      undefined,
      undefined,
      'Xem thêm hướng dẫn tại https://example.com/es/inicio và cách cấu hình merge queue.',
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('rejects positional files and --root mixed into pr-body mode with exit 2', () => {
    const positional = runCli(
      ['--pr-body-file', '-', 'src/descriptions.ts'],
      undefined,
      undefined,
      'Update the configuration defaults.',
    );
    expect(positional.status).toBe(2);
    expect(positional.stderr).toContain(
      '--pr-body-file validates only the pull request body',
    );

    const root = runCli(
      ['--root', 'src', '--pr-body-file', '-'],
      undefined,
      undefined,
      'Update the configuration defaults.',
    );
    expect(root.status).toBe(2);
    expect(root.stderr).toContain(
      '--pr-body-file validates only the pull request body',
    );
  });
});
