import type { Finding } from '../../../../libs/foundation/quality/english-validator/index';

/** Identifier of the source language a finding was extracted from. */
export type SourceLanguage = 'ts' | 'vue' | 'go' | 'rust';

/** One reportable BLOCK verdict, positioned in the original file. */
export interface ReportedFinding {
  path: string;
  line: number;
  column: number;
  language: SourceLanguage;
  finding: Finding;
}

// Wording mirrors the english-headings ESLint rule: verdict, quoted offending
// token with suspected language, then the validator's own advice. The
// ASCII-Vietnamese caveat is printed once after the finding list.
export function formatReportedFinding(f: ReportedFinding): string {
  const finding = f.finding;
  const token =
    finding.token === undefined
      ? ''
      : finding.language === undefined
        ? ` "${finding.token}"`
        : ` "${finding.token}" (${finding.language})`;
  return `${f.path}:${f.line}:${f.column}: BLOCK${token} — ${finding.detail}`;
}

export function formatCaveat(): string {
  return 'Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable. See the english-validator wordlist policy.';
}
