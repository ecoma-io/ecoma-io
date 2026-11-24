import type { Finding } from '../../../../../../libs/foundation/quality/english-validator/index';

// Chỉ những finding có token mới có token+ngôn ngữ để trích dẫn trong message
// (BLOCK của validator luôn có token, filter này là loại trừ phòng vệ).
export function describeFindings(findings: Finding[]): string {
  return findings
    .filter(
      (finding): finding is Finding & { token: string } =>
        finding.token !== undefined,
    )
    .map((finding) =>
      finding.language === undefined
        ? `"${finding.token}"`
        : `"${finding.token}" (${finding.language})`,
    )
    .join(', ');
}
