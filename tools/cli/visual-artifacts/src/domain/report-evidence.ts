import type { Finding } from './types';
import {
  checkEvidenceGroups,
  type EvidenceGroup,
  type EvidenceProbe,
} from './evidence';
import type { ReportPayload } from './types/report';

export type { EvidenceKind, EvidenceProbe, EvidenceRef } from './evidence';
export { checkEvidence, checkEvidenceAt, isSafeEvidencePath } from './evidence';

export function checkReportEvidence(
  payload: ReportPayload,
  probe: EvidenceProbe,
): Finding[] {
  const groups: EvidenceGroup[] = payload.findings.map((finding) => ({
    containerLabel: 'findings',
    entityId: finding.id,
    evidence: finding.evidence,
  }));
  return checkEvidenceGroups(groups, probe);
}
