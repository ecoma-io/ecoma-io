import type { Finding } from './types';
import type { EvidenceProbe } from './evidence';
import { checkEvidenceRefs } from './evidence';
import type { ReportPayload } from './types/report';

export type { EvidenceKind, EvidenceProbe, EvidenceRef } from './evidence';
export {
  checkEvidence,
  checkEvidenceAt,
  checkEvidenceRefs,
  evidenceFindingPath,
  evidenceRecordPath,
  isSafeEvidencePath,
} from './evidence';

export function checkReportEvidence(
  payload: ReportPayload,
  probe: EvidenceProbe,
): Finding[] {
  return checkEvidenceRefs(payload.findings, probe);
}
