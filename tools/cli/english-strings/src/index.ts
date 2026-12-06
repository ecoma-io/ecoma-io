import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { defineCommand } from 'citty';

import { extractGoStrings } from './extract/go';
import { extractRustStrings } from './extract/rust';
import { extractTsStrings, scriptKindFor } from './extract/ts';
import type { ExtractedString } from './extract/shared';
import { extractVueStrings } from './extract/vue';
import { isExempt } from './exemptions';
import {
  formatCaveat,
  formatReportedFinding,
  type ReportedFinding,
  type SourceLanguage,
} from './report';
import { validateEnglishOnly } from '../../../../libs/foundation/quality/english-validator/index';

// The devtools manifest routes whole file classes here (code-text also passes
// json/yaml/md), so the extension filter is part of the contract: unknown
// extensions are skipped silently, never an error.
const LANGUAGE_BY_EXTENSION: Record<string, SourceLanguage> = {
  ts: 'ts',
  tsx: 'ts',
  mts: 'ts',
  cts: 'ts',
  js: 'ts',
  jsx: 'ts',
  mjs: 'ts',
  cjs: 'ts',
  vue: 'vue',
  go: 'go',
  rs: 'rust',
};

export function extensionOf(path: string): string {
  const base = path.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot + 1);
}

export function languageFor(path: string): SourceLanguage | undefined {
  return LANGUAGE_BY_EXTENSION[extensionOf(path)];
}

export function extractFile(path: string, content: string): ExtractedString[] {
  switch (languageFor(path)) {
    case 'ts':
      return extractTsStrings(content, scriptKindFor(extensionOf(path)));
    case 'vue':
      return extractVueStrings(content);
    case 'go':
      return extractGoStrings(content);
    case 'rust':
      return extractRustStrings(content);
    case undefined:
    default:
      return [];
  }
}

export function collectFindings(
  path: string,
  content: string,
  language: SourceLanguage,
): ReportedFinding[] {
  const reported: ReportedFinding[] = [];
  for (const extracted of extractFile(path, content)) {
    const result = validateEnglishOnly(extracted.text);
    if (result.verdict !== 'BLOCK') continue;
    for (const finding of result.findings) {
      reported.push({
        path,
        line: extracted.line,
        column: extracted.column,
        language,
        finding,
      });
    }
  }
  return reported;
}

export async function listTrackedFiles(root: string): Promise<string[]> {
  const { stdout } = await promisify(execFile)(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { cwd: root, maxBuffer: 1 << 28, encoding: 'utf-8' },
  );
  return stdout.split('\0').filter((entry) => entry !== '');
}

const HELP_EXEMPTIONS = [
  '**/english-validator/src/words/** (wordlist data)',
  '**/*.{test,spec}.*, **/*_test.go, **/*_test.rs, **/*.stories.*',
  '**/*.d.ts, **/.snapshots/**, **/.fixtures/**, **/{locales,i18n}/**',
].join('; ');

const app = defineCommand({
  meta: {
    name: 'english-strings',
    description: `Validate that runtime string literals in ts/tsx/js/jsx/vue/go/rs sources pass the english-validator policy (verdict BLOCK fails, REVIEW is tolerated silently).\nExempt paths: ${HELP_EXEMPTIONS}.`,
    version: '0.1.0',
  },
  args: {
    root: {
      type: 'string',
      description:
        'Walk this directory for files instead of validating positional files (respects .gitignore via git ls-files).',
    },
  },
  run: async (ctx) => {
    const files = ctx.args._.map(String);
    const root = ctx.args.root;
    let paths = files;
    if (files.length === 0) {
      if (!root) {
        console.error(
          'english-strings: no input files and no --root directory',
        );
        process.exitCode = 2;
        return;
      }
      try {
        paths = await listTrackedFiles(root);
      } catch (error) {
        console.error(
          `english-strings: cannot list files under ${root}: ${String(error)}`,
        );
        process.exitCode = 2;
        return;
      }
    }
    const findings: ReportedFinding[] = [];
    const unreadable: string[] = [];
    // Paths from the --root walk are relative to root, not to process cwd.
    const base = files.length === 0 ? root : undefined;
    for (const path of paths) {
      if (isExempt(path)) continue;
      let content: string;
      try {
        content = readFileSync(base ? join(base, path) : path, 'utf-8');
      } catch {
        unreadable.push(path);
        continue;
      }
      const language = languageFor(path);
      if (!language) continue;
      findings.push(...collectFindings(path, content, language));
    }
    for (const finding of findings) {
      console.log(formatReportedFinding(finding));
    }
    if (findings.length > 0) console.log(formatCaveat());
    if (unreadable.length > 0) {
      console.error(`english-strings: cannot read: ${unreadable.join(', ')}`);
      process.exitCode = 2;
      return;
    }
    process.exitCode = findings.length > 0 ? 1 : 0;
  },
});

export default app;
