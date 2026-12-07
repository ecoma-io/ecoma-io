import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONFIG_FILENAME = 'language-policy.json';

// Mặc định dành cho các false positive phổ quát trên mọi workspace: dữ liệu
// wordlist là đầu vào kiểm định, test/story/declaration không phải runtime
// string, snapshot/fixture là dữ liệu kiểm thử, locale là nội dung sản phẩm.
const DEFAULT_IGNORE_PATTERNS = [
  '**/english-validator/src/words/**',
  '**/*.{test,spec}.*',
  '**/*_test.go',
  '**/*_test.rs',
  '**/*.stories.*',
  '**/*.d.ts',
  '**/.snapshots/**',
  '**/.fixtures/**',
  '**/{locales,i18n}/**',
  '**/{test,tests}/**',
];

export function loadIgnorePatterns(rootDir: string): string[] {
  let raw: string;
  try {
    raw = readFileSync(join(rootDir, CONFIG_FILENAME), 'utf-8');
  } catch {
    return [];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(
      `${CONFIG_FILENAME} at ${rootDir} is not valid JSON: ${String(error)}`,
      { cause: error },
    );
  }
  const ignore = (parsed as { ignore?: unknown }).ignore;
  if (ignore === undefined) return [];
  if (
    !Array.isArray(ignore) ||
    ignore.some((entry) => typeof entry !== 'string')
  ) {
    throw new Error(
      `${CONFIG_FILENAME} field "ignore" must be an array of glob strings`,
    );
  }
  return ignore.filter((entry): entry is string => typeof entry === 'string');
}

function expandBraces(pattern: string): string[] {
  const match = /\{([^{}]+)\}/.exec(pattern);
  const body = match?.[1];
  if (!match || body === undefined) return [pattern];
  return body
    .split(',')
    .flatMap((alt) =>
      expandBraces(
        pattern.slice(0, match.index) +
          alt +
          pattern.slice(match.index + match[0].length),
      ),
    );
}

// Ngữ nghĩa `**` kiểu Minimatch, phản chiếu từ Go router (route.globRegex):
// `**/` ở đầu hoặc giữa khớp không hoặc nhiều thư mục, `*` chỉ nằm trong một
// segment.
function globToRegExp(pattern: string): RegExp {
  const segments = pattern.split('/');
  let source = '^';
  let prevStar = false;
  segments.forEach((segment, i) => {
    if (segment === '**') {
      if (i === 0) {
        source += '(?:[^/]*/)*';
      } else if (i === segments.length - 1) {
        if (!prevStar) source += '/';
        source += '.+';
      } else {
        source += '(?:/[^/]+)*/';
      }
      prevStar = true;
      return;
    }
    if (i > 0 && !prevStar) source += '/';
    source += segment.replaceAll('*', '[^/]*').replaceAll('?', '[^/]');
    prevStar = false;
  });
  return new RegExp(source + '$');
}

export function createExemptionMatcher(
  ignorePatterns: string[],
): (relPath: string) => boolean {
  const regexps = [
    ...new Set(
      [...DEFAULT_IGNORE_PATTERNS, ...ignorePatterns].flatMap(expandBraces),
    ),
  ].map(globToRegExp);
  return (relPath: string) => regexps.some((re) => re.test(relPath));
}
