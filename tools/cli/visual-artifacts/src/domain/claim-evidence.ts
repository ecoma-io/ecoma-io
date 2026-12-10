import {
  checkClaimGraph,
  checkClaimProvenance,
  type ClaimRecord,
  CLAIM_KIND_RULE,
} from './claims';
import {
  checkEvidenceGroups,
  checkSourceRegistry,
  collectReferencedSourceIds,
  type EvidenceGroup,
  type EvidenceProbe,
  type EvidenceRef,
  type SourceRecord,
} from './evidence';
import type { Finding } from './types';

export const RESEARCH_QUESTION_TARGET_UNKNOWN =
  'VA-RESEARCH-QUESTION-TARGET-UNKNOWN';
export const RESEARCH_QUESTION_TARGET_KIND = 'VA-RESEARCH-QUESTION-TARGET-KIND';
export const RESEARCH_QUESTION_UNANSWERED = 'VA-RESEARCH-QUESTION-UNANSWERED';
export const RESEARCH_URL_UNREACHABLE = 'VA-RESEARCH-URL-UNREACHABLE';
export const RESEARCH_URL_PROBE_SKIPPED = 'VA-RESEARCH-URL-PROBE-SKIPPED';
export const INV_EXPERIMENT_HYPOTHESIS_UNKNOWN =
  'VA-INV-EXPERIMENT-HYPOTHESIS-UNKNOWN';
export const INV_EXPERIMENT_OUTCOME_MISMATCH =
  'VA-INV-EXPERIMENT-OUTCOME-MISMATCH';
export const INV_EXPERIMENT_UNPROBED = 'VA-INV-EXPERIMENT-UNPROBED';
export const INV_ROOTCAUSE_NOT_CONFIRMED = 'VA-INV-ROOTCAUSE-NOT-CONFIRMED';
export const INV_ROOTCAUSE_FACTOR_UNKNOWN = 'VA-INV-ROOTCAUSE-FACTOR-UNKNOWN';
export const INV_TIMELINE_ORDER = 'VA-INV-TIMELINE-ORDER';

export const VERIFY_URLS_ENV = 'VA_VERIFY_URLS';
export const URL_PROBE_LIMIT = 20;
export const URL_PROBE_TIMEOUT_MS = 5000;

export function isVerifyUrlsEnabled(): boolean {
  return process.env[VERIFY_URLS_ENV] === '1';
}

export type UrlProbeResult = 'reachable' | 'unreachable';

export interface UrlProbe {
  probe(url: string): Promise<UrlProbeResult>;
}

export interface UrlSourceRef {
  readonly id: string;
  readonly kind: string;
  readonly ref: string;
}

export interface ResearchQuestionRef {
  readonly id: string;
  readonly status: string;
  readonly answeredBy?: readonly string[];
}

export interface ExperimentRef {
  readonly id: string;
  readonly hypothesisId: string;
  readonly outcome: string;
  readonly evidence: readonly EvidenceRef[];
}

export interface RootCauseRef {
  readonly claimId: string;
  readonly contributingFactors?: readonly string[];
}

export interface TimelineEntryRef {
  readonly at: string;
}

function finding(
  code: string,
  severity: Finding['severity'],
  path: string,
  message: string,
): Finding {
  return { code, severity, path, message };
}

export function checkClaimEvidenceResolution(
  claims: readonly ClaimRecord[],
  probe: EvidenceProbe,
  extraGroups: readonly EvidenceGroup[] = [],
): Finding[] {
  const claimGroups: EvidenceGroup[] = claims.map((claim) => ({
    containerLabel: 'claims',
    entityId: claim.id,
    evidence: claim.evidence,
  }));
  return checkEvidenceGroups([...claimGroups, ...extraGroups], probe);
}

export function checkClaimSourceRegistry(
  sources: readonly SourceRecord[],
  claims: readonly ClaimRecord[],
  probe: EvidenceProbe,
  extraGroups: readonly EvidenceGroup[] = [],
): Finding[] {
  const referenced = collectReferencedSourceIds([
    ...claims.map((claim) => ({
      containerLabel: 'claims',
      entityId: claim.id,
      evidence: claim.evidence,
    })),
    ...extraGroups,
  ]);
  return checkSourceRegistry(sources, referenced, probe);
}

export function runClaimGraphChecks(
  claims: readonly ClaimRecord[],
  options: { provenance?: boolean } = {},
): Finding[] {
  const findings = checkClaimGraph(claims);
  if (options.provenance !== false) {
    findings.push(...checkClaimProvenance(claims));
  }
  return findings;
}

export function checkResearchQuestions(
  questions: readonly ResearchQuestionRef[],
  claims: readonly ClaimRecord[],
): Finding[] {
  const findings: Finding[] = [];
  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  for (const [index, question] of questions.entries()) {
    const path = `researchQuestions/${index}`;
    const answeredBy = question.answeredBy ?? [];
    if (question.status === 'answered' && answeredBy.length === 0) {
      findings.push(
        finding(
          RESEARCH_QUESTION_UNANSWERED,
          'error',
          path,
          `research question "${question.id}" is answered but lists no claim ids in answeredBy`,
        ),
      );
    }
    for (const [claimIndex, target] of answeredBy.entries()) {
      const targetClaim = byId.get(target);
      if (targetClaim === undefined) {
        findings.push(
          finding(
            RESEARCH_QUESTION_TARGET_UNKNOWN,
            'error',
            `${path}/answeredBy/${claimIndex}`,
            `research question "${question.id}" references unknown claim "${target}"`,
          ),
        );
        continue;
      }
      if (
        targetClaim.kind !== 'fact' &&
        targetClaim.kind !== 'recommendation'
      ) {
        findings.push(
          finding(
            RESEARCH_QUESTION_TARGET_KIND,
            'error',
            `${path}/answeredBy/${claimIndex}`,
            `research question "${question.id}" can only be answered by facts or recommendations, not ${targetClaim.kind} "${target}"`,
          ),
        );
      }
    }
  }
  return findings;
}

const OUTCOME_TO_STATUS: Record<string, readonly string[]> = {
  confirmed: ['confirmed'],
  refuted: ['rejected', 'contradicted'],
  inconclusive: ['open', 'supported', 'contradicted', 'rejected', 'confirmed'],
};

const PROBEABLE_EXPERIMENT_KINDS: readonly string[] = [
  'file',
  'commit',
  'artifact',
  'command',
];

export function checkExperiments(
  experiments: readonly ExperimentRef[],
  claims: readonly ClaimRecord[],
): Finding[] {
  const findings: Finding[] = [];
  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  for (const [index, experiment] of experiments.entries()) {
    const path = `experiments/${index}`;
    const hypothesis = byId.get(experiment.hypothesisId);
    if (hypothesis === undefined) {
      findings.push(
        finding(
          INV_EXPERIMENT_HYPOTHESIS_UNKNOWN,
          'error',
          path,
          `experiment "${experiment.id}" targets unknown hypothesis "${experiment.hypothesisId}"`,
        ),
      );
      continue;
    }
    if (hypothesis.kind !== 'hypothesis') {
      findings.push(
        finding(
          CLAIM_KIND_RULE,
          'error',
          path,
          `experiment "${experiment.id}" must target a hypothesis, not ${hypothesis.kind} "${experiment.hypothesisId}"`,
        ),
      );
      continue;
    }
    const allowedStatuses = OUTCOME_TO_STATUS[experiment.outcome];
    if (allowedStatuses !== undefined) {
      if (!allowedStatuses.includes(hypothesis.status)) {
        findings.push(
          finding(
            INV_EXPERIMENT_OUTCOME_MISMATCH,
            'error',
            path,
            `experiment "${experiment.id}" outcome "${experiment.outcome}" contradicts hypothesis status "${hypothesis.status}"`,
          ),
        );
      }
    }
    const probed = experiment.evidence.some((entry) =>
      PROBEABLE_EXPERIMENT_KINDS.includes(entry.kind),
    );
    if (!probed) {
      findings.push(
        finding(
          INV_EXPERIMENT_UNPROBED,
          'error',
          `${path}/evidence`,
          `experiment "${experiment.id}" needs file, commit, artifact or command evidence`,
        ),
      );
    }
  }
  return findings;
}

export function checkRootCause(
  rootCause: RootCauseRef | undefined,
  claims: readonly ClaimRecord[],
): Finding[] {
  if (rootCause === undefined) {
    return [];
  }
  const findings: Finding[] = [];
  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  const root = byId.get(rootCause.claimId);
  if (root?.kind !== 'hypothesis') {
    findings.push(
      finding(
        INV_ROOTCAUSE_NOT_CONFIRMED,
        'error',
        'rootCause',
        `root cause references unknown or non-hypothesis claim "${rootCause.claimId}"`,
      ),
    );
  } else if (root.status !== 'confirmed') {
    findings.push(
      finding(
        INV_ROOTCAUSE_NOT_CONFIRMED,
        'error',
        'rootCause',
        `root cause hypothesis "${rootCause.claimId}" has status "${root.status}" and must be confirmed first`,
      ),
    );
  }
  for (const [index, factor] of (
    rootCause.contributingFactors ?? []
  ).entries()) {
    const factorClaim = byId.get(factor);
    if (factorClaim?.kind !== 'hypothesis') {
      findings.push(
        finding(
          INV_ROOTCAUSE_FACTOR_UNKNOWN,
          'error',
          `rootCause/contributingFactors/${index}`,
          `contributing factor "${factor}" is not a known hypothesis`,
        ),
      );
    }
  }
  return findings;
}

const ISO_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T/;

export function checkTimelineOrder(
  timeline: readonly TimelineEntryRef[],
): Finding[] {
  for (const [index, entry] of timeline.entries()) {
    const previous = timeline[index - 1];
    if (previous === undefined) {
      continue;
    }
    if (
      ISO_TIMESTAMP_PATTERN.test(previous.at) &&
      ISO_TIMESTAMP_PATTERN.test(entry.at) &&
      previous.at > entry.at
    ) {
      return [
        finding(
          INV_TIMELINE_ORDER,
          'warning',
          `timeline/${index}`,
          `timeline entry at "${entry.at}" is older than the previous entry "${previous.at}"`,
        ),
      ];
    }
  }
  return [];
}

export function createUrlProbe(timeoutMs = URL_PROBE_TIMEOUT_MS): UrlProbe {
  return {
    async probe(url: string): Promise<UrlProbeResult> {
      try {
        const response = await fetch(url, {
          method: 'HEAD',
          redirect: 'follow',
          signal: AbortSignal.timeout(timeoutMs),
        });
        return response.ok || response.status < 500
          ? 'reachable'
          : 'unreachable';
      } catch {
        return 'unreachable';
      }
    },
  };
}

export async function checkUrlReachability(
  sources: readonly UrlSourceRef[],
  options: {
    probe?: UrlProbe;
    gate?: () => boolean;
    limit?: number;
  } = {},
): Promise<Finding[]> {
  const gate = options.gate ?? isVerifyUrlsEnabled;
  if (!gate()) {
    return [];
  }
  const findings: Finding[] = [];
  const urlSources = sources.filter((source) => source.kind === 'url');
  const limit = options.limit ?? URL_PROBE_LIMIT;
  if (urlSources.length > limit) {
    findings.push(
      finding(
        RESEARCH_URL_PROBE_SKIPPED,
        'warning',
        'sources',
        `${urlSources.length - limit} url sources beyond the first ${limit} are not reachability-probed`,
      ),
    );
  }
  const probe = options.probe ?? createUrlProbe();
  for (const source of urlSources.slice(0, limit)) {
    const result = await probe.probe(source.ref);
    if (result === 'unreachable') {
      findings.push(
        finding(
          RESEARCH_URL_UNREACHABLE,
          'warning',
          `sources/${source.id}`,
          `url source "${source.id}" did not answer a HEAD request; verify manually before relying on it`,
        ),
      );
    }
  }
  return findings;
}
