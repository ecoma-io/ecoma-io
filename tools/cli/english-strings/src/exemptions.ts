const EXEMPTION_PATTERNS = [
  // Wordlist data of english-validator: Vietnamese/Latin vocabulary is the
  // validation input itself, every entry is a false positive here.
  '**/english-validator/src/words/**',
  '**/*.{test,spec}.*',
  '**/*_test.go',
  '**/*_test.rs',
  '**/*.stories.*',
  '**/*.d.ts',
  '**/.snapshots/**',
  '**/.fixtures/**',
  '**/{locales,i18n}/**',
];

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

// Minimatch-style `**` semantics mirrored from the Go router (route.globRegex):
// leading/middle `**/` matches zero or more directories, `*` stays within one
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

const EXEMPTION_REGEXPS: RegExp[] = [
  ...new Set(EXEMPTION_PATTERNS.flatMap(expandBraces)),
].map(globToRegExp);

/**
 * Whether a workspace-relative path (posix separators) is exempt from the
 * English-only runtime-strings policy.
 * @param relPath - File path relative to the workspace root, `/` separators.
 * @returns True when the file falls under an exemption pattern.
 */
export function isExempt(relPath: string): boolean {
  return EXEMPTION_REGEXPS.some((re) => re.test(relPath));
}
