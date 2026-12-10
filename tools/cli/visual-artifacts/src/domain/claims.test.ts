import { describe, expect, it } from 'vitest';

import { ajv } from './schemas';
import type { ClaimRecord } from './claims';
import {
  CLAIM_RECORD_SCHEMA,
  CLAIM_STATUS_BY_KIND,
  checkClaimGraph,
  checkClaimProvenance,
} from './claims';

const validate = ajv.compile<ClaimRecord>(CLAIM_RECORD_SCHEMA);

function claim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return {
    id: 'rename-window',
    kind: 'hypothesis',
    statement: 'An interruption between the renames loses the pair.',
    confidence: 'high',
    status: 'open',
    evidence: [{ kind: 'file', ref: 'src/domain/sidecar.ts' }],
    ...overrides,
  };
}

function valid(record: ClaimRecord): boolean {
  return validate(record);
}

function invalidMessage(record: ClaimRecord): string {
  expect(valid(record)).toBe(false);
  return ajv.errorsText(validate.errors);
}

describe('claim record schema field constraints', () => {
  it('accepts a complete claim of every kind', () => {
    const statuses = Object.entries(CLAIM_STATUS_BY_KIND) as [
      ClaimRecord['kind'],
      readonly ClaimRecord['status'][],
    ][];
    for (const [kind, statusesOfKind] of statuses) {
      const extra = kind === 'assumption' ? { basis: 'Mirrors system B.' } : {};
      expect(valid(claim({ kind, status: statusesOfKind[0], ...extra }))).toBe(
        true,
      );
    }
  });

  it('rejects claim ids that are not kebab-case or too long', () => {
    expect(valid(claim({ id: 'Rename Window' }))).toBe(false);
    expect(valid(claim({ id: 'a'.repeat(65) }))).toBe(false);
  });

  it('rejects empty or oversized statements', () => {
    expect(valid(claim({ statement: '' }))).toBe(false);
    expect(valid(claim({ statement: 'x'.repeat(2001) }))).toBe(false);
  });

  it('rejects unknown confidence values', () => {
    expect(valid(claim({ confidence: 'certain' as never }))).toBe(false);
  });

  it('rejects unknown statuses', () => {
    expect(valid(claim({ status: 'moot' as never }))).toBe(false);
  });

  it('rejects an empty evidence list and oversized evidence lists', () => {
    expect(valid(claim({ evidence: [] }))).toBe(false);
    const evidence = Array.from({ length: 31 }, () => ({
      kind: 'url' as const,
      ref: 'https://example.test',
    }));
    expect(valid(claim({ evidence }))).toBe(false);
  });

  it('rejects evidence entries with unknown fields', () => {
    expect(
      valid(
        claim({
          evidence: [
            { kind: 'url', ref: 'https://example.test' },
            { kind: 'file', ref: 'a.ts', proof: 'no' } as never,
          ],
        }),
      ),
    ).toBe(false);
  });

  it('rejects evidence refs that are empty or oversized', () => {
    expect(valid(claim({ evidence: [{ kind: 'url', ref: '' }] }))).toBe(false);
    expect(
      valid(claim({ evidence: [{ kind: 'url', ref: 'x'.repeat(501) }] })),
    ).toBe(false);
  });

  it('rejects non-positive evidence line numbers', () => {
    expect(
      valid(claim({ evidence: [{ kind: 'file', ref: 'a.ts', line: 0 }] })),
    ).toBe(false);
  });

  it('rejects evidence source ids that are not kebab-case or too long', () => {
    expect(
      valid(
        claim({
          evidence: [{ kind: 'file', ref: 'a.ts', sourceId: 'Bad Id' }],
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        claim({
          evidence: [{ kind: 'file', ref: 'a.ts', sourceId: 'b'.repeat(65) }],
        }),
      ),
    ).toBe(false);
  });

  it('rejects oversized evidence quotes and details', () => {
    expect(
      valid(
        claim({
          evidence: [
            { kind: 'url', ref: 'https://e.test', quote: 'q'.repeat(501) },
          ],
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        claim({
          evidence: [
            { kind: 'url', ref: 'https://e.test', detail: 'd'.repeat(1001) },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('rejects links with unknown relations or oversized notes', () => {
    expect(
      valid(
        claim({ links: [{ rel: 'believes' as never, target: 'other-claim' }] }),
      ),
    ).toBe(false);
    expect(
      valid(
        claim({
          links: [
            { rel: 'supports', target: 'other-claim', note: 'n'.repeat(501) },
          ],
        }),
      ),
    ).toBe(false);
  });

  it('rejects link targets that are not kebab-case', () => {
    expect(
      valid(claim({ links: [{ rel: 'supports', target: 'Other' }] })),
    ).toBe(false);
  });

  it('rejects oversized falsifier lists and entries', () => {
    expect(
      valid(claim({ falsifiers: Array.from({ length: 21 }, () => 'f') })),
    ).toBe(false);
    expect(valid(claim({ falsifiers: ['x'.repeat(501)] }))).toBe(false);
  });

  it('rejects oversized bases', () => {
    expect(valid(claim({ basis: 'b'.repeat(2001) }))).toBe(false);
  });

  it('rejects unknown properties and missing required fields', () => {
    expect(valid({ ...claim(), extra: true } as never)).toBe(false);
    expect(valid({ ...claim(), statement: undefined } as never)).toBe(false);
  });
});

describe('claim status rules per kind', () => {
  it.each([
    ['fact', 'verified', true],
    ['fact', 'declared', false],
    ['assumption', 'declared', true],
    ['assumption', 'open', false],
    ['hypothesis', 'contradicted', true],
    ['hypothesis', 'adopted', false],
    ['decision', 'superseded', true],
    ['decision', 'proposed', false],
    ['recommendation', 'deferred', true],
    ['recommendation', 'verified', false],
  ] as const)('kind %s allows status %s: %s', (kind, status, allowed) => {
    const extra = kind === 'assumption' ? { basis: 'Mirrors system B.' } : {};
    expect(valid(claim({ kind, status, ...extra }))).toBe(allowed);
  });
});

describe('claim conditional schema rules', () => {
  it('requires a basis for assumptions', () => {
    expect(
      valid(
        claim({
          kind: 'assumption',
          status: 'declared',
          basis: 'System A mirrors B.',
        }),
      ),
    ).toBe(true);
    const message = invalidMessage(
      claim({ kind: 'assumption', status: 'declared' }),
    );
    expect(message).toContain("must have required property 'basis'");
  });

  it('requires probe-able evidence for verified facts', () => {
    expect(
      valid(
        claim({
          kind: 'fact',
          status: 'verified',
          evidence: [{ kind: 'url', ref: 'https://example.test/page' }],
        }),
      ),
    ).toBe(false);
    expect(
      valid(
        claim({
          kind: 'fact',
          status: 'verified',
          evidence: [
            { kind: 'url', ref: 'https://example.test/page' },
            { kind: 'commit', ref: '5a3836e' },
          ],
        }),
      ),
    ).toBe(true);
  });

  it('does not apply the verified-fact rule to reported facts', () => {
    expect(
      valid(
        claim({
          kind: 'fact',
          status: 'reported',
          evidence: [{ kind: 'url', ref: 'https://example.test/page' }],
        }),
      ),
    ).toBe(true);
  });
});

function peer(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return claim({
    id: 'other-claim',
    kind: 'fact',
    status: 'reported',
    statement: 'The other claim.',
    evidence: [{ kind: 'commit', ref: '5a3836e' }],
    ...overrides,
  });
}

describe('claim graph checks', () => {
  it('flags duplicate claim ids', () => {
    const findings = checkClaimGraph([
      claim(),
      claim({ statement: 'Duplicated id.' }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-ID-DUPLICATE',
      severity: 'error',
      path: 'claims/1',
    });
  });

  it('flags self links', () => {
    const findings = checkClaimGraph([
      claim({ links: [{ rel: 'supports', target: 'rename-window' }] }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-LINK-SELF',
      path: 'claims/0/links/0',
    });
  });

  it('flags links to unknown claims', () => {
    const findings = checkClaimGraph([
      claim({ links: [{ rel: 'supports', target: 'ghost-claim' }] }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-LINK-UNKNOWN',
    });
  });

  it('flags duplicate links between the same pair', () => {
    const findings = checkClaimGraph([
      claim({
        links: [
          { rel: 'refines', target: 'other-claim' },
          { rel: 'refines', target: 'other-claim' },
        ],
      }),
      peer(),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-LINK-DUPLICATE',
      path: 'claims/0/links/1',
    });
  });

  it('restricts alternative_to links to hypothesis pairs', () => {
    const findings = checkClaimGraph([
      claim({
        kind: 'fact',
        status: 'verified',
        links: [{ rel: 'alternative_to', target: 'other-claim' }],
      }),
      peer(),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-LINK-REL-TARGET',
    });
  });

  it('requires a superseded_by link for superseded decisions', () => {
    const findings = checkClaimGraph([
      claim({
        kind: 'decision',
        status: 'superseded',
        links: [{ rel: 'explains', target: 'other-claim' }],
      }),
      peer(),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-KIND-RULE',
      path: 'claims/0',
    });
    expect(findings[0]?.message).toContain('superseded_by');
  });

  it('accepts superseded decisions that declare their successor', () => {
    const findings = checkClaimGraph([
      claim({
        kind: 'decision',
        status: 'superseded',
        links: [{ rel: 'superseded_by', target: 'other-claim' }],
      }),
      peer({ kind: 'decision', status: 'adopted' }),
    ]);
    expect(findings).toEqual([]);
  });

  it('requires at least two evidence entries for confirmed and rejected hypotheses', () => {
    const confirmed = checkClaimGraph([
      claim({
        status: 'confirmed',
        links: [{ rel: 'explains', target: 'other-claim' }],
      }),
      peer(),
    ]);
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]?.code).toBe('VA-RESEARCH-CLAIM-KIND-RULE');
    const rejected = checkClaimGraph([
      claim({
        status: 'rejected',
        evidence: [
          { kind: 'file', ref: 'src/domain/sidecar.ts' },
          { kind: 'commit', ref: '5a3836e' },
        ],
        links: [{ rel: 'explains', target: 'other-claim' }],
      }),
      peer(),
    ]);
    expect(rejected).toEqual([]);
  });

  it('requires a contradicts link for disputed facts', () => {
    const findings = checkClaimGraph([
      claim({ kind: 'fact', status: 'disputed' }),
      peer(),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain('contradicts');
  });

  it('flags cycles in depends_on links', () => {
    const findings = checkClaimGraph([
      claim({
        id: 'claim-a',
        links: [{ rel: 'depends_on', target: 'claim-b' }],
      }),
      claim({
        id: 'claim-b',
        links: [{ rel: 'depends_on', target: 'claim-a' }],
      }),
    ]);
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-LINK-CYCLE',
      severity: 'error',
    });
    expect(findings[0]?.message).toContain('claim-a -> claim-b -> claim-a');
  });

  it('does not treat plain support links as cycles', () => {
    const findings = checkClaimGraph([
      claim({ links: [{ rel: 'supports', target: 'other-claim' }] }),
      peer({ links: [{ rel: 'supports', target: 'rename-window' }] }),
    ]);
    expect(findings).toEqual([]);
  });
});

describe('claim provenance check', () => {
  it('requires a registered source or probe-able evidence per claim', () => {
    const anchored = checkClaimProvenance([
      claim({ evidence: [{ kind: 'file', ref: 'src/a.ts' }] }),
    ]);
    expect(anchored).toEqual([]);
    const unanchored = checkClaimProvenance([
      claim({
        evidence: [
          { kind: 'url', ref: 'https://example.test/page' },
          { kind: 'command', ref: 'pnpm test' },
          { kind: 'observation', ref: 'Console showed retries.' },
        ],
      }),
    ]);
    expect(unanchored).toHaveLength(1);
    expect(unanchored[0]).toMatchObject({
      code: 'VA-RESEARCH-CLAIM-UNANCHORED',
      severity: 'error',
    });
  });
});
