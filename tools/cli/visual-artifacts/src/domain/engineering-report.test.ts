import { describe, expect, it } from 'vitest';

import { ajv } from './schemas';
import {
  ENG_COMMIT_UNKNOWN,
  ENG_COMMIT_UNVERIFIED,
  ENG_FINDING_ID_DUPLICATE,
  ENG_REFERENCE_ID_INVALID,
  ENG_RESOLUTION_MISSING,
  ENG_STATUS_RATIONALE_MISSING,
  ENG_VERIFICATION_EVIDENCE_MISSING,
} from './codes';
import {
  checkEngCommit,
  checkEngFindingCommits,
  checkEngFindingSemantics,
  ENG_REFERENCE_PATTERNS,
  ENG_DISPOSITION_STATUSES,
  engFindingSchema,
  engPayloadSchema,
  ENGINEERING_REPORT_KERNEL_VERSION,
  type EngConfidence,
  type EngFinding,
  type EngReference,
  type EngSeverity,
  type EngStatus,
} from './engineering-report';
import type { EvidenceProbe } from './evidence';

function probe(commitState: 'present' | 'unknown' | 'absent'): EvidenceProbe {
  return {
    fileExists: () => true,
    lineCount: () => 10,
    commitExists: () =>
      commitState === 'present'
        ? true
        : commitState === 'unknown'
          ? 'unknown'
          : false,
    declaresSymbol: () => undefined,
  };
}

function finding(overrides: Partial<EngFinding> = {}): EngFinding {
  return {
    id: 'sample-finding',
    title: 'Sample finding',
    category: 'config',
    severity: 'medium',
    status: 'open',
    confidence: 'high',
    summary: 'A sample finding used by the kernel conformance tests.',
    evidence: [
      { kind: 'file', ref: 'package.json', path: 'package.json', line: 1 },
    ],
    ...overrides,
  };
}

function codesOf(findings: { code: string }[]): string[] {
  return findings.map((entry) => entry.code);
}

describe('engineering report kernel version', () => {
  it('pins the kernel version at 1', () => {
    expect(ENGINEERING_REPORT_KERNEL_VERSION).toBe(1);
  });
});

describe('reference id patterns', () => {
  const cases: readonly {
    readonly system: EngReference['system'];
    readonly id: string;
    readonly valid: boolean;
  }[] = [
    { system: 'cwe', id: 'CWE-79', valid: true },
    { system: 'cwe', id: 'CWE79', valid: false },
    { system: 'owasp-top10', id: 'A03:2021', valid: true },
    { system: 'owasp-top10', id: 'A3:2021', valid: false },
    { system: 'asvs', id: 'v5.0.0-1.2.1', valid: true },
    { system: 'asvs', id: 'v5.0-1.2.1', valid: false },
    { system: 'cve', id: 'CVE-2021-44228', valid: true },
    { system: 'cve', id: 'CVE-21-1', valid: false },
    { system: 'ghsa', id: 'GHSA-abcd-ef12-hi34', valid: true },
    { system: 'ghsa', id: 'GHSA-abc', valid: false },
    { system: 'url', id: 'https://example.com/advisory', valid: true },
    { system: 'url', id: 'ftp://example.com/advisory', valid: false },
    { system: 'rule-id', id: 'no-commented-code', valid: true },
    { system: 'rule-id', id: 'has space', valid: false },
    { system: 'spdx', id: 'MIT', valid: true },
    { system: 'spdx', id: 'Apache-2.0', valid: true },
  ];
  for (const entry of cases) {
    it(`${entry.valid ? 'accepts' : 'rejects'} ${entry.system} id "${entry.id}"`, () => {
      expect(ENG_REFERENCE_PATTERNS[entry.system].test(entry.id)).toBe(
        entry.valid,
      );
    });
  }
});

describe('finding semantics gate', () => {
  it('flags duplicate finding ids at the repeated id path', () => {
    const result = checkEngFindingSemantics([finding(), finding()]);
    expect(codesOf(result)).toEqual([ENG_FINDING_ID_DUPLICATE]);
    expect(result[0]?.path).toBe('findings/sample-finding');
  });

  it('requires a resolution for resolved findings', () => {
    const result = checkEngFindingSemantics([finding({ status: 'resolved' })]);
    expect(codesOf(result)).toEqual([ENG_RESOLUTION_MISSING]);
    expect(
      codesOf(
        checkEngFindingSemantics([
          finding({ status: 'resolved', resolution: 'Fixed.' }),
        ]),
      ),
    ).toEqual([]);
  });

  it('requires a disposition rationale for accepted, false-positive and not-applicable statuses', () => {
    for (const status of ENG_DISPOSITION_STATUSES) {
      const result = checkEngFindingSemantics([finding({ status })]);
      expect(codesOf(result)).toEqual([ENG_STATUS_RATIONALE_MISSING]);
      expect(result[0]?.message).toContain(status);
      expect(
        codesOf(
          checkEngFindingSemantics([
            finding({ status, disposition_rationale: 'Accepted with reason.' }),
          ]),
        ),
      ).toEqual([]);
    }
  });

  it('does not require a rationale for open, confirmed, disputed or resolved findings', () => {
    expect(
      codesOf(
        checkEngFindingSemantics([
          finding({ status: 'open' }),
          finding({ id: 'second-finding', status: 'confirmed' }),
          finding({ id: 'third-finding', status: 'disputed' }),
          finding({
            id: 'fourth-finding',
            status: 'resolved',
            resolution: 'Fixed.',
          }),
        ]),
      ),
    ).toEqual([]);
  });

  it('requires verification evidence for reproduced verification states', () => {
    const missing = checkEngFindingSemantics([
      finding({ verification: { state: 'reproduced' } }),
    ]);
    expect(codesOf(missing)).toEqual([ENG_VERIFICATION_EVIDENCE_MISSING]);
    expect(missing[0]?.path).toBe('findings/sample-finding/verification');
    expect(
      codesOf(
        checkEngFindingSemantics([
          finding({
            verification: {
              state: 'reproduced',
              method: 'unit test',
              evidence: [{ kind: 'command', ref: 'pnpm exec vitest run' }],
            },
          }),
        ]),
      ),
    ).toEqual([]);
  });

  it('flags malformed reference identifiers with the reference path', () => {
    const references: EngReference[] = [
      { system: 'cwe', id: 'CWE79' },
      { system: 'ghsa', id: 'GHSA-abc' },
    ];
    const result = checkEngFindingSemantics([finding({ references })]);
    expect(codesOf(result)).toEqual([
      ENG_REFERENCE_ID_INVALID,
      ENG_REFERENCE_ID_INVALID,
    ]);
    expect(result[0]?.path).toBe('findings/sample-finding/references/0');
    expect(result[1]?.path).toBe('findings/sample-finding/references/1');
  });
});

describe('commit gating', () => {
  it('errors on commits that are absent from the repository', () => {
    const result = checkEngCommit('deadbee', 'subject/commit', probe('absent'));
    expect(codesOf(result)).toEqual([ENG_COMMIT_UNKNOWN]);
    expect(result[0]?.severity).toBe('error');
  });

  it('warns when git availability prevents verification', () => {
    const result = checkEngCommit(
      'deadbee',
      'subject/commit',
      probe('unknown'),
    );
    expect(codesOf(result)).toEqual([ENG_COMMIT_UNVERIFIED]);
    expect(result[0]?.severity).toBe('warning');
  });

  it('passes for a commit that exists', () => {
    expect(
      codesOf(checkEngCommit('deadbee', 'subject/commit', probe('present'))),
    ).toEqual([]);
  });

  it('gates introduced_in through the same commit check', () => {
    const result = checkEngFindingCommits(
      [finding({ introduced_in: 'deadbee' })],
      probe('absent'),
    );
    expect(codesOf(result)).toEqual([ENG_COMMIT_UNKNOWN]);
    expect(result[0]?.path).toBe('findings/sample-finding/introduced_in');
    expect(
      codesOf(checkEngFindingCommits([finding()], probe('absent'))),
    ).toEqual([]);
  });

  it('resolves verification evidence against the workspace through the same evidence gate', () => {
    const result = checkEngFindingCommits(
      [
        finding({
          verification: {
            state: 'reproduced',
            evidence: [{ kind: 'commit', ref: 'deadbee' }],
          },
        }),
      ],
      probe('absent'),
    );
    expect(codesOf(result)).toEqual(['VA-REPORT-EVIDENCE-COMMIT-UNKNOWN']);
    expect(result[0]?.path).toBe(
      'findings/sample-finding/verification/evidence/0',
    );
  });
});

describe('finding schema', () => {
  const schema = engFindingSchema(['config', 'testing']);

  it('accepts a minimal kernel finding', () => {
    expect(ajv.validate(schema, finding())).toBe(true);
  });

  it('rejects unknown properties', () => {
    const hostile = { ...finding(), extra: 'nope' };
    expect(ajv.validate(schema, hostile)).toBe(false);
  });

  it('rejects findings without evidence', () => {
    const { evidence, ...withoutEvidence } = finding();
    expect(evidence).toBeDefined();
    expect(ajv.validate(schema, withoutEvidence)).toBe(false);
  });

  it('rejects severities, statuses and confidences outside the closed vocabularies', () => {
    expect(
      ajv.validate(
        schema,
        finding({ severity: 'blocker' as unknown as EngSeverity }),
      ),
    ).toBe(false);
    expect(
      ajv.validate(
        schema,
        finding({ status: 'wontfix' as unknown as EngStatus }),
      ),
    ).toBe(false);
    expect(
      ajv.validate(
        schema,
        finding({ confidence: 'certain' as unknown as EngConfidence }),
      ),
    ).toBe(false);
  });

  it('rejects finding ids that are not kebab-case', () => {
    expect(ajv.validate(schema, finding({ id: 'Sample Finding' }))).toBe(false);
  });
});

describe('payload schema factory', () => {
  const schema = engPayloadSchema(
    'sample',
    { type: 'array', items: engFindingSchema(['config']) },
    { inventory: { type: 'object' } },
    ['inventory'],
  );

  it('requires the kind literal, envelope fields, kind extras and findings', () => {
    const payload = {
      kind: 'sample',
      title: 'Sample report',
      summary: 'Sample summary.',
      subject: { commit: 'deadbee' },
      inventory: {},
      findings: [],
    };
    expect(ajv.validate(schema, payload)).toBe(true);
    const { inventory, ...withoutInventory } = payload;
    expect(inventory).toBeDefined();
    expect(ajv.validate(schema, withoutInventory)).toBe(false);
    const { kind, ...withoutKind } = payload;
    expect(kind).toBeDefined();
    expect(ajv.validate(schema, withoutKind)).toBe(false);
  });

  it('rejects a payload with the wrong kind literal', () => {
    const payload = {
      kind: 'other',
      title: 'Sample report',
      summary: 'Sample summary.',
      subject: { commit: 'deadbee' },
      inventory: {},
      findings: [],
    };
    expect(ajv.validate(schema, payload)).toBe(false);
  });

  it('rejects unknown payload properties', () => {
    const payload = {
      kind: 'sample',
      title: 'Sample report',
      summary: 'Sample summary.',
      subject: { commit: 'deadbee' },
      inventory: {},
      findings: [],
      created_at: '2026-12-10T00:00:00Z',
    };
    expect(ajv.validate(schema, payload)).toBe(false);
  });
});
