import { describe, expect, it } from 'vitest';

import type { ClaimRecord } from './claims';
import type { EvidenceProbe, SourceRecord } from './evidence';
import {
  checkClaimEvidenceResolution,
  checkClaimSourceRegistry,
  checkExperiments,
  checkResearchQuestions,
  checkRootCause,
  checkTimelineOrder,
  checkUrlReachability,
  createUrlProbe,
  isVerifyUrlsEnabled,
  type ExperimentRef,
  type ResearchQuestionRef,
  type UrlProbe,
  VERIFY_URLS_ENV,
} from './claim-evidence';

function claim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return {
    id: 'rename-window',
    kind: 'hypothesis',
    statement: 'An interruption between the renames loses the pair.',
    confidence: 'high',
    status: 'confirmed',
    evidence: [
      {
        kind: 'file',
        ref: 'src/domain/sidecar.ts',
        path: 'src/domain/sidecar.ts',
        line: 136,
      },
    ],
    ...overrides,
  };
}

function probe(overrides: Partial<EvidenceProbe> = {}): EvidenceProbe {
  return {
    fileExists: (path: string) => path === 'src/domain/sidecar.ts',
    lineCount: (path: string) =>
      path === 'src/domain/sidecar.ts' ? 300 : undefined,
    commitExists: (ref: string) => ref === '5a3836e',
    declaresSymbol: () => undefined,
    ...overrides,
  };
}

function source(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: 'publish-module',
    kind: 'file',
    ref: 'src/domain/sidecar.ts',
    classification: 'primary',
    ...overrides,
  };
}

describe('checkClaimEvidenceResolution', () => {
  it('resolves claim evidence under claims/<id>/evidence/<index>', () => {
    const findings = checkClaimEvidenceResolution(
      [
        claim({
          evidence: [
            { kind: 'file', ref: 'src/missing.ts', path: 'src/missing.ts' },
          ],
        }),
      ],
      probe(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-FILE-MISSING',
      path: 'claims/rename-window/evidence/0',
    });
  });

  it('resolves extra named groups such as experiments', () => {
    const findings = checkClaimEvidenceResolution([claim()], probe(), [
      {
        containerLabel: 'experiments',
        entityId: 'inject-rename-failure',
        evidence: [{ kind: 'commit', ref: '0000000' }],
      },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      path: 'experiments/inject-rename-failure/evidence/0',
    });
  });

  it('accepts fully resolved payloads', () => {
    expect(checkClaimEvidenceResolution([claim()], probe())).toEqual([]);
  });
});

describe('checkClaimSourceRegistry', () => {
  it('treats evidence source ids as citations', () => {
    const cited = checkClaimSourceRegistry(
      [source()],
      [
        claim({
          evidence: [
            {
              kind: 'file',
              ref: 'src/domain/sidecar.ts',
              path: 'src/domain/sidecar.ts',
              line: 136,
              sourceId: 'publish-module',
            },
          ],
        }),
      ],
      probe(),
    );
    expect(cited).toEqual([]);
    const uncited = checkClaimSourceRegistry([source()], [claim()], probe());
    expect(uncited).toHaveLength(1);
    expect(uncited[0]).toMatchObject({
      code: 'VA-RESEARCH-SOURCE-UNUSED',
      severity: 'warning',
    });
  });

  it('counts citations carried by extra groups', () => {
    const findings = checkClaimSourceRegistry(
      [
        source({
          id: 'publication-suite',
          kind: 'command',
          ref: 'pnpm test',
          classification: 'derived',
        }),
      ],
      [claim()],
      probe(),
      [
        {
          containerLabel: 'experiments',
          entityId: 'exp',
          evidence: [
            {
              kind: 'command',
              ref: 'pnpm test',
              sourceId: 'publication-suite',
            },
          ],
        },
      ],
    );
    expect(findings).toEqual([]);
  });
});

describe('checkResearchQuestions', () => {
  it('requires answeredBy for answered questions', () => {
    const findings = checkResearchQuestions(
      [{ id: 'one', status: 'answered' } satisfies ResearchQuestionRef],
      [claim({ kind: 'fact', status: 'verified' })],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-QUESTION-UNANSWERED',
      severity: 'error',
      path: 'researchQuestions/0',
    });
  });

  it('flags unknown and wrong-kind answeredBy targets', () => {
    const findings = checkResearchQuestions(
      [
        {
          id: 'one',
          status: 'answered',
          answeredBy: ['ghost', 'rename-window'],
        },
      ],
      [claim({ kind: 'hypothesis' })],
    );
    expect(findings).toHaveLength(2);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-QUESTION-TARGET-UNKNOWN',
      path: 'researchQuestions/0/answeredBy/0',
    });
    expect(findings[1]).toMatchObject({
      code: 'VA-RESEARCH-QUESTION-TARGET-KIND',
      path: 'researchQuestions/0/answeredBy/1',
    });
    expect(findings[1]?.message).toContain('facts or recommendations');
  });

  it('accepts questions answered by facts and recommendations', () => {
    const findings = checkResearchQuestions(
      [
        { id: 'one', status: 'partial' },
        {
          id: 'two',
          status: 'answered',
          answeredBy: ['final-verdict'],
        },
      ],
      [
        claim({ kind: 'hypothesis' }),
        claim({
          id: 'final-verdict',
          kind: 'recommendation',
          status: 'proposed',
        }),
      ],
    );
    expect(findings).toEqual([]);
  });
});

describe('checkExperiments', () => {
  it('flags experiments targeting unknown claims', () => {
    const findings = checkExperiments(
      [
        {
          id: 'exp',
          hypothesisId: 'ghost',
          outcome: 'confirmed',
          evidence: [{ kind: 'command', ref: 'pnpm test' }],
        } satisfies ExperimentRef,
      ],
      [claim()],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-INV-EXPERIMENT-HYPOTHESIS-UNKNOWN',
      severity: 'error',
      path: 'experiments/0',
    });
  });

  it('flags experiments targeting non-hypothesis claims', () => {
    const findings = checkExperiments(
      [
        {
          id: 'exp',
          hypothesisId: 'plain-fact',
          outcome: 'confirmed',
          evidence: [{ kind: 'command', ref: 'pnpm test' }],
        },
      ],
      [claim({ id: 'plain-fact', kind: 'fact', status: 'verified' })],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe('VA-RESEARCH-CLAIM-KIND-RULE');
    expect(findings[0]?.message).toContain('must target a hypothesis');
  });

  it('matches experiment outcomes with hypothesis status', () => {
    const mismatched = checkExperiments(
      [
        {
          id: 'exp',
          hypothesisId: 'rename-window',
          outcome: 'refuted',
          evidence: [{ kind: 'command', ref: 'pnpm test' }],
        },
      ],
      [claim({ status: 'confirmed' })],
    );
    expect(mismatched).toHaveLength(1);
    expect(mismatched[0]).toMatchObject({
      code: 'VA-INV-EXPERIMENT-OUTCOME-MISMATCH',
      severity: 'error',
      path: 'experiments/0',
    });
    const consistent = checkExperiments(
      [
        {
          id: 'exp',
          hypothesisId: 'rename-window',
          outcome: 'confirmed',
          evidence: [
            {
              kind: 'file',
              ref: 'src/domain/sidecar.ts',
              path: 'src/domain/sidecar.ts',
              line: 1,
            },
          ],
        },
      ],
      [claim({ status: 'confirmed' })],
    );
    expect(consistent).toEqual([]);
  });

  it('requires probe-able or command evidence for experiments', () => {
    const findings = checkExperiments(
      [
        {
          id: 'exp',
          hypothesisId: 'rename-window',
          outcome: 'inconclusive',
          evidence: [{ kind: 'url', ref: 'https://example.test/report' }],
        },
      ],
      [claim({ status: 'open' })],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-INV-EXPERIMENT-UNPROBED',
      severity: 'error',
      path: 'experiments/0/evidence',
    });
  });
});

describe('checkRootCause', () => {
  it('accepts an absent root cause', () => {
    expect(checkRootCause(undefined, [claim()])).toEqual([]);
  });

  it('requires a confirmed hypothesis as the root cause', () => {
    const unknown = checkRootCause({ claimId: 'ghost' }, [claim()]);
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toMatchObject({
      code: 'VA-INV-ROOTCAUSE-NOT-CONFIRMED',
      severity: 'error',
      path: 'rootCause',
    });
    const unconfirmed = checkRootCause({ claimId: 'rename-window' }, [
      claim({ status: 'open' }),
    ]);
    expect(unconfirmed).toHaveLength(1);
    expect(unconfirmed[0]?.message).toContain('must be confirmed first');
  });

  it('flags contributing factors that are not known hypotheses', () => {
    const findings = checkRootCause(
      { claimId: 'rename-window', contributingFactors: ['ghost-factor'] },
      [claim()],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-INV-ROOTCAUSE-FACTOR-UNKNOWN',
      severity: 'error',
      path: 'rootCause/contributingFactors/0',
    });
  });

  it('accepts a confirmed root cause with hypothesis factors', () => {
    expect(
      checkRootCause(
        { claimId: 'rename-window', contributingFactors: ['other-window'] },
        [claim(), claim({ id: 'other-window', status: 'open' })],
      ),
    ).toEqual([]);
  });
});

describe('checkTimelineOrder', () => {
  it('warns when an entry predates its predecessor', () => {
    const findings = checkTimelineOrder([
      { at: '2026-12-10T10:00:00.000Z' },
      { at: '2026-12-10T09:00:00.000Z' },
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-INV-TIMELINE-ORDER',
      severity: 'warning',
      path: 'timeline/1',
    });
  });

  it('accepts ordered timelines and non-timestamp labels', () => {
    expect(
      checkTimelineOrder([
        { at: '2026-12-10T09:00:00.000Z' },
        { at: '2026-12-10T10:00:00.000Z' },
        { at: 'step three' },
        { at: 'step four' },
      ]),
    ).toEqual([]);
  });
});

describe('checkUrlReachability', () => {
  const urlSource = source({
    id: 'meter',
    kind: 'url',
    ref: 'https://example.test/meter',
    classification: 'external',
  });

  it('does nothing while the gate is closed', async () => {
    const findings = await checkUrlReachability([urlSource], {
      gate: () => false,
      probe: unreachableProbe(),
    });
    expect(findings).toEqual([]);
  });

  it('warns when a gated probe cannot reach a url source', async () => {
    const findings = await checkUrlReachability([urlSource], {
      gate: () => true,
      probe: unreachableProbe(),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-URL-UNREACHABLE',
      severity: 'warning',
      path: 'sources/meter',
    });
    expect(findings[0]?.message).toContain('HEAD');
  });

  it('stays silent when every url source answers', async () => {
    const findings = await checkUrlReachability([urlSource], {
      gate: () => true,
      probe: { probe: async () => 'reachable' },
    });
    expect(findings).toEqual([]);
  });

  it('probes only the first limit urls and reports the skipped rest', async () => {
    const urls = Array.from({ length: 3 }, (_, index) =>
      source({
        id: `url-${index}`,
        kind: 'url',
        ref: `https://example.test/${index}`,
        classification: 'external',
      }),
    );
    let probed = 0;
    const findings = await checkUrlReachability(urls, {
      gate: () => true,
      probe: {
        probe: async () => {
          probed += 1;
          return 'unreachable';
        },
      },
      limit: 2,
    });
    expect(probed).toBe(2);
    expect(findings).toHaveLength(3);
    expect(
      findings.find(
        (finding) => finding.code === 'VA-RESEARCH-URL-PROBE-SKIPPED',
      ),
    ).toMatchObject({
      severity: 'warning',
      path: 'sources',
    });
  });
});

function unreachableProbe(): UrlProbe {
  return { probe: async () => 'unreachable' };
}

describe('verify-urls gate', () => {
  const previous = process.env[VERIFY_URLS_ENV];

  function restore(): void {
    if (previous === undefined) {
      delete process.env.VA_VERIFY_URLS;
    } else {
      process.env[VERIFY_URLS_ENV] = previous;
    }
  }

  it('is disabled unless the environment opt-in is set', () => {
    delete process.env.VA_VERIFY_URLS;
    try {
      expect(isVerifyUrlsEnabled()).toBe(false);
      process.env[VERIFY_URLS_ENV] = '1';
      expect(isVerifyUrlsEnabled()).toBe(true);
    } finally {
      restore();
    }
  });

  it('creates a probe with a timeout that returns unreachable on failure', async () => {
    const probeInstance = createUrlProbe(1);
    expect(await probeInstance.probe('notaurl')).toBe('unreachable');
  });
});
