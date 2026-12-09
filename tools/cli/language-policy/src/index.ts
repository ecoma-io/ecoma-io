import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { defineCommand } from 'citty';

import { extractHashComments, extractJsoncComments } from './extract/comments';
import type { ExtractedString } from './extract/shared';
import { extractGoComments, extractGoStrings } from './extract/go';
import { extractMarkdownProse } from './extract/markdown';
import { extractRustComments, extractRustStrings } from './extract/rust';
import {
  extractTsComments,
  extractTsStrings,
  scriptKindFor,
} from './extract/ts';
import { extractVueComments, extractVueStrings } from './extract/vue';
import {
  CONFIG_FILENAME,
  createExemptionMatcher,
  loadIgnorePatterns,
} from './exemptions';
import {
  formatCaveat,
  formatReportedFinding,
  type ReportedFinding,
  type SourceLanguage,
} from './report';
import { validateEnglishOnly } from '../../../../libs/foundation/quality/english-validator/index';
import { validateViEn } from '../../../../libs/foundation/quality/vi-en-validator/index';

// Khởi động ở 0 để các session đang chạy không bị gãy loạt; tăng dần khi
// repo đã dịch xong.
const MIN_VIETNAMESE_PERCENT = 0;

// The devtools manifest routes whole file classes here (code-text cũng đẩy
// json/yaml/md, các class dockerfile và dotenv đẩy glob riêng), nên bộ lọc
// extension là một phần contract: extension lạ bị bỏ qua lặng lẽ, không bao
// giờ là lỗi.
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
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  jsonc: 'jsonc',
  json5: 'jsonc',
  md: 'markdown',
  markdown: 'markdown',
};

export function extensionOf(path: string): string {
  const base = path.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot <= 0 ? '' : base.slice(dot + 1);
}

export function languageFor(path: string): SourceLanguage | undefined {
  const base = path.split('/').pop() ?? '';
  if (
    base === 'Dockerfile' ||
    base.startsWith('Dockerfile.') ||
    base.endsWith('.dockerfile')
  ) {
    return 'dockerfile';
  }
  if (base === '.env' || base.startsWith('.env.')) return 'env';
  return LANGUAGE_BY_EXTENSION[extensionOf(path)];
}

// URL và email không mang tín hiệu ngôn ngữ của comment; bỏ chúng để một
// comment chỉ toàn link không đội số từ của tỷ lệ tiếng Việt.
const URL_LIKE = /https?:\/\/\S+|\b[\w.-]+@[\w.-]+\.\w+\b/g;

function stripUrls(text: string): string {
  return text.replace(URL_LIKE, ' ');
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
    case 'yaml':
    case 'toml':
    case 'jsonc':
    case 'env':
    case 'dockerfile':
    case 'markdown':
    case undefined:
      return [];
    default:
      return [];
  }
}

export function extractComments(
  path: string,
  content: string,
): ExtractedString[] {
  switch (languageFor(path)) {
    case 'ts':
      return extractTsComments(content, scriptKindFor(extensionOf(path)));
    case 'vue':
      return extractVueComments(content);
    case 'go':
      return extractGoComments(content);
    case 'rust':
      return extractRustComments(content);
    case 'yaml':
    case 'toml':
    case 'env':
    case 'dockerfile':
      return extractHashComments(content);
    case 'jsonc':
      return extractJsoncComments(content);
    case 'markdown':
    case undefined:
      return [];
    default:
      return [];
  }
}

export function extractProse(path: string, content: string): ExtractedString[] {
  return languageFor(path) === 'markdown' ? extractMarkdownProse(content) : [];
}

// Nhóm span liền kề dòng (comment nhiều dòng) thành một văn bản duy nhất để
// tỷ lệ tiếng Việt được đo trên cả khối comment, không phải từng dòng rời.
function groupAdjacentSpans(spans: ExtractedString[]): ExtractedString[] {
  const groups: ExtractedString[] = [];
  for (const span of spans) {
    const last = groups[groups.length - 1];
    const lastEnd =
      last === undefined ? 0 : last.line + last.text.split('\n').length - 1;
    if (last !== undefined && span.line === lastEnd + 1) {
      last.text = `${last.text}\n${span.text}`;
      continue;
    }
    groups.push({ ...span });
  }
  return groups;
}

function collectViEnFindings(
  path: string,
  spans: ExtractedString[],
  language: SourceLanguage,
): ReportedFinding[] {
  const reported: ReportedFinding[] = [];
  for (const span of groupAdjacentSpans(spans)) {
    const result = validateViEn(stripUrls(span.text), {
      minVietnamesePercent: MIN_VIETNAMESE_PERCENT,
    });
    if (result.verdict !== 'BLOCK') continue;
    for (const finding of result.findings) {
      reported.push({
        path,
        line: span.line,
        column: span.column,
        language,
        verdict: 'BLOCK',
        finding,
      });
    }
  }
  return reported;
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
        verdict: 'BLOCK',
        finding,
      });
    }
  }
  return reported;
}

export function collectCommentFindings(
  path: string,
  content: string,
  language: SourceLanguage,
): ReportedFinding[] {
  if (language === 'markdown') return [];
  return collectViEnFindings(path, extractComments(path, content), language);
}

export function collectProseFindings(
  path: string,
  content: string,
  language: SourceLanguage,
): ReportedFinding[] {
  if (language !== 'markdown') return [];
  return collectViEnFindings(path, extractMarkdownProse(content), language);
}

const GIT_ENV_KEEP = new Set([
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_CONFIG_NOSYSTEM',
]);

export function gitEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (!name.startsWith('GIT_') || GIT_ENV_KEEP.has(name)) {
      env[name] = value;
    }
  }
  return env;
}

export async function listTrackedFiles(root: string): Promise<string[]> {
  const { stdout } = await promisify(execFile)(
    'git',
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    {
      cwd: root,
      maxBuffer: 1 << 28,
      encoding: 'utf-8',
      env: gitEnvironment(),
    },
  );
  return stdout.split('\0').filter((entry) => entry !== '');
}

const HELP_EXEMPTIONS = [
  '**/english-validator/src/words/** (wordlist data)',
  '**/*.{test,spec}.*, **/*_test.go, **/*_test.rs, **/*.stories.*',
  '**/*.d.ts, **/.snapshots/**, **/.fixtures/**, **/{locales,i18n}/**',
  `plus the "ignore" globs from ${CONFIG_FILENAME} at the workspace root (English-mandated surfaces such as AGENTS.md, .agents, .github, LLM review-rule docs)`,
].join('; ');

// Gate body của pull request: body chỉ được tiếng Việt hoặc tiếng Anh (giống
// bước CI "Check pull request body language"), body rỗng không thỏa chính
// sách. REVIEW cũng fail — gate phải fail closed như CI, khác với chế độ
// quét file (REVIEW chỉ bị bỏ qua lặng lẽ).
export function validatePrBodyText(body: string): string[] {
  if (!body.trim()) {
    return [
      '[pr-body] the pull request body is empty; write the body in Vietnamese (English is also allowed) and rerun.',
    ];
  }
  const result = validateViEn(stripUrls(body));
  if (result.verdict === 'ALLOW') return [];
  const lines = result.findings.map((finding) => {
    const token =
      finding.token === undefined ? '' : ' ' + JSON.stringify(finding.token);
    const language =
      finding.language === undefined ? '' : ` (${finding.language})`;
    return `[pr-body] ${finding.layer}${language}${token}: ${finding.detail}`;
  });
  lines.push(
    `[pr-body] verdict ${result.verdict}: the pull request body must contain Vietnamese or English only.`,
  );
  return lines;
}

function readPrBody(source: string): string {
  if (source === '-') return readFileSync(0, 'utf-8');
  return readFileSync(source, 'utf-8');
}

function runPrBodyMode(source: string): void {
  let body: string;
  try {
    body = readPrBody(source);
  } catch (error) {
    console.error(
      `language-policy: cannot read the pull request body from ${
        source === '-' ? 'stdin' : source
      }: ${String(error)}`,
    );
    process.exitCode = 2;
    return;
  }
  const lines = validatePrBodyText(body);
  for (const line of lines) console.error(line);
  process.exitCode = lines.length > 0 ? 1 : 0;
}

const app = defineCommand({
  meta: {
    name: 'language-policy',
    description: `Enforce the workspace language policy: English-only runtime strings in ts/tsx/js/jsx/vue/go/rs (english-validator BLOCK fails), Vietnamese comments with English technical terms in code and config files, and Vietnamese markdown prose (vi-en-validator BLOCK fails below the configured minimum, starting at 0%).\nExempt paths: ${HELP_EXEMPTIONS}.`,
    version: '0.1.0',
  },
  args: {
    root: {
      type: 'string',
      description:
        'Walk this directory for files instead of validating positional files (respects .gitignore via git ls-files).',
    },
    prBodyFile: {
      type: 'string',
      description:
        'Validate one pull-request body (a file path, or - to pipe it on stdin) instead of the file walk: an empty body or a non-ALLOW verdict exits 1, a passing body exits 0 silently. This is the mode the CI "Check pull request body language" step and the git-guard pre-create hook call.',
    },
  },
  run: async (ctx) => {
    const prBodyFile = ctx.args.prBodyFile;
    if (typeof prBodyFile === 'string' && prBodyFile.length > 0) {
      if (ctx.args._.length > 0 || ctx.args.root !== undefined) {
        console.error(
          'language-policy: --pr-body-file validates only the pull request body; positional files and --root belong to the file-walk mode and are rejected here so a caller cannot assume both ran',
        );
        process.exitCode = 2;
        return;
      }
      runPrBodyMode(prBodyFile);
      return;
    }
    const files = ctx.args._.map(String);
    const root = ctx.args.root;
    let isExempt: (relPath: string) => boolean;
    try {
      // Config đọc theo root walk khi có --root, còn lại theo cwd của tiến
      // trình — nơi devtools và hook lint luôn chạy từ workspace root.
      isExempt = createExemptionMatcher(
        loadIgnorePatterns(root ?? process.cwd()),
      );
    } catch (error) {
      console.error(`language-policy: ${String(error)}`);
      process.exitCode = 2;
      return;
    }
    let paths = files;
    if (files.length === 0) {
      if (!root) {
        console.error(
          'language-policy: no input files and no --root directory',
        );
        process.exitCode = 2;
        return;
      }
      try {
        paths = await listTrackedFiles(root);
      } catch (error) {
        console.error(
          `language-policy: cannot list files under ${root}: ${String(error)}`,
        );
        process.exitCode = 2;
        return;
      }
    }
    const findings: ReportedFinding[] = [];
    const unreadable: string[] = [];
    // Đường dẫn từ bước --root walk tính theo root, không theo cwd của tiến trình.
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
      findings.push(...collectCommentFindings(path, content, language));
      findings.push(...collectProseFindings(path, content, language));
    }
    for (const finding of findings) {
      console.log(formatReportedFinding(finding));
    }
    if (findings.length > 0) console.log(formatCaveat());
    if (unreadable.length > 0) {
      console.error(`language-policy: cannot read: ${unreadable.join(', ')}`);
      process.exitCode = 2;
      return;
    }
    process.exitCode = findings.length > 0 ? 1 : 0;
  },
});

export default app;
