import type { Finding as EnglishFinding } from '../../../../libs/foundation/quality/english-validator/index';
import type { Finding as ViEnFinding } from '../../../../libs/foundation/quality/vi-en-validator/index';

/** Nhãn ngôn ngữ nguồn mà finding được trích xuất từ đó. */
export type SourceLanguage =
  | 'ts'
  | 'vue'
  | 'go'
  | 'rust'
  | 'yaml'
  | 'toml'
  | 'jsonc'
  | 'env'
  | 'dockerfile'
  | 'markdown';

/** Một finding đã qua lọc verdict, định vị trong file gốc. */
export interface ReportedFinding {
  path: string;
  line: number;
  column: number;
  language: SourceLanguage;
  verdict: 'BLOCK';
  finding: EnglishFinding | ViEnFinding;
}

// Định dạng dòng bám theo rule english-headings của ESLint: verdict, token
// vi phạm trong ngoặc kép kèm ngôn ngữ nghi vấn, rồi phần khuyên của
// validator. Lời cảnh báo ASCII-Vietnamese in một lần sau danh sách finding.
export function formatReportedFinding(f: ReportedFinding): string {
  const finding = f.finding;
  const token =
    finding.token === undefined
      ? ''
      : finding.language === undefined
        ? ` "${finding.token}"`
        : ` "${finding.token}" (${finding.language})`;
  return `${f.path}:${f.line}:${f.column}: ${f.verdict}${token} — ${finding.detail}`;
}

export function formatCaveat(): string {
  return 'Note: ASCII Vietnamese outside the wordlist and genuinely ambiguous phrasing are not detectable. See the english-validator and vi-en-validator wordlist policies.';
}
