import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  WALK_EVIDENCE_ARTIFACT,
  WALK_EVIDENCE_COMMAND,
  WALK_EVIDENCE_COMMIT,
  WALK_EVIDENCE_FILE,
  WALK_EVIDENCE_GH,
  WALK_EVIDENCE_HUNK,
  WALK_EVIDENCE_LINE,
  WALK_FOCUS_UNKNOWN,
  WALK_QUOTE_MISMATCH,
  WALK_UNKNOWN_FACT_REF,
  WALK_UNANCHORED_CLAIM,
} from '../codes';
import {
  checkWalkthroughEvidence,
  createWalkthroughProbe,
  parseInterpretationFile,
  parsePrWalkthroughPayload,
  prWalkthroughArtifactType,
  type PrWalkthroughPayload,
  type WalkthroughProbe,
} from './pr-walkthrough';

const BASE_OID = '1'.repeat(40);
const HEAD_OID = '2'.repeat(40);
const REGISTRY_PATH = 'tools/cli/visual-artifacts/src/domain/registry.ts';
const TYPES_PATH =
  'tools/cli/visual-artifacts/src/domain/types/pr-walkthrough.ts';

type DeepMutable<T> = T extends readonly (infer Row)[]
  ? DeepMutable<Row>[]
  : T extends object
    ? { -readonly [Key in keyof T]: DeepMutable<T[Key]> }
    : T;

function fixture(): DeepMutable<PrWalkthroughPayload> {
  const value = prWalkthroughArtifactType.fixtures[0];
  return structuredClone(value) as DeepMutable<PrWalkthroughPayload>;
}

function firstRow<Row>(rows: readonly Row[]): Row {
  const row = rows[0];
  if (row === undefined) {
    throw new Error('expected the fixture payload to have a first row');
  }
  return row;
}

function mustFindings(payload: DeepMutable<PrWalkthroughPayload>) {
  const findings = payload.interpretation.findings;
  if (findings === undefined) {
    throw new Error('expected the fixture payload to have findings');
  }
  return findings;
}

function mustNarrative(payload: DeepMutable<PrWalkthroughPayload>) {
  const narrative = payload.interpretation.narrative;
  if (narrative === undefined) {
    throw new Error('expected the fixture payload to have narrative rows');
  }
  return narrative;
}

function collectedGh(
  payload: DeepMutable<PrWalkthroughPayload>,
): DeepMutable<PrWalkthroughPayload> {
  const ghApi = { kind: 'verified', method: 'gh-api' } as const;
  payload.facts.gh = {
    collected: true,
    pr: { number: 7, state: 'open', is_draft: false },
    reviews: { rows: [], provenance: ghApi },
    comments: { rows: [], provenance: ghApi },
    checks: {
      rows: [{ id: 'ci/unit', name: 'ci/unit', bucket: 'pass' }],
      provenance: ghApi,
    },
  };
  return payload;
}

function stubProbe(
  overrides: Partial<WalkthroughProbe> = {},
): WalkthroughProbe {
  return {
    commitExists: () => true,
    fileExistsAtRevision: () => true,
    fileExists: () => true,
    fileSha256: () => 'a'.repeat(64),
    ...overrides,
  };
}

function codesOf(findings: { code: string }[]): string[] {
  return findings.map((finding) => finding.code);
}

describe('pr-walkthrough payload parsing', () => {
  it('accepts the registered fixture payload', () => {
    const payload = fixture();
    expect(parsePrWalkthroughPayload(payload).title).toBe(
      'Walkthrough: artifact registry validation',
    );
  });

  it('rejects a payload without the budget block', () => {
    const payload = fixture();
    delete (payload as { budget?: unknown }).budget;
    expect(() => parsePrWalkthroughPayload(payload)).toThrow(
      /does not match its schema/u,
    );
  });

  it('rejects a finding severity outside the enum', () => {
    const payload = fixture();
    firstRow(mustFindings(payload).rows).severity = 'huge' as 'critical';
    expect(() => parsePrWalkthroughPayload(payload)).toThrow(
      /does not match its schema/u,
    );
  });

  it('rejects an executive summary shorter than 40 characters', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.text = 'too short';
    expect(() => parsePrWalkthroughPayload(payload)).toThrow(
      /does not match its schema/u,
    );
  });

  it('rejects an unexpected top-level property', () => {
    const payload = fixture() as Record<string, unknown>;
    payload.surprise = true;
    expect(() => parsePrWalkthroughPayload(payload)).toThrow(
      /does not match its schema/u,
    );
  });

  it('accepts sha-256 commit oids across payload blocks', () => {
    const payload = fixture();
    const oid = 'a'.repeat(64);
    const commit = firstRow(payload.facts.commits.rows);
    commit.oid = oid;
    commit.id = `c:${oid}`;
    payload.interpretation.executive_summary.fact_refs = [`c:${oid}`];
    const narrative = firstRow(mustNarrative(payload).rows);
    narrative.commit_oids = [oid];
    narrative.evidence = [{ kind: 'commit', oid }];
    expect(parsePrWalkthroughPayload(payload).facts.commits.rows[0]?.oid).toBe(
      oid,
    );
  });

  it('rejects a commit oid that is neither sha-1 nor sha-256 length', () => {
    const payload = fixture();
    firstRow(payload.facts.commits.rows).oid = 'a'.repeat(50);
    expect(() => parsePrWalkthroughPayload(payload)).toThrow(
      /does not match its schema/u,
    );
  });

  it('rejects adapter-origin command evidence', () => {
    const payload = fixture();
    const adapterCommand = {
      kind: 'command',
      name: 'pnpm exec nx test visual-artifacts-cli',
      exit_code: 0,
      origin: 'adapter',
    };
    payload.interpretation.executive_summary.evidence = [
      adapterCommand,
    ] as typeof payload.interpretation.executive_summary.evidence;
    expect(() => parsePrWalkthroughPayload(payload)).toThrow(
      /does not match its schema/u,
    );
  });
});

describe('pr-walkthrough interpretation file parsing', () => {
  function minimalFile(): Record<string, unknown> {
    return {
      interpretation_schema_version: 1,
      executive_summary: {
        text: 'A small registry change that registers one new artifact type.',
      },
    };
  }

  it('accepts a minimal interpretation file', () => {
    expect(
      parseInterpretationFile(minimalFile()).interpretation_schema_version,
    ).toBe(1);
  });

  it('rejects an unsupported interpretation schema version', () => {
    expect(() =>
      parseInterpretationFile({
        ...minimalFile(),
        interpretation_schema_version: 2,
      }),
    ).toThrow(/interpretation file does not match its schema/u);
  });

  it('rejects a focus request list with duplicate paths', () => {
    expect(() =>
      parseInterpretationFile({
        ...minimalFile(),
        focus_requests: [{ path: REGISTRY_PATH }, { path: REGISTRY_PATH }],
      }),
    ).toThrow(/is listed more than once/u);
  });

  it('rejects walkthrough steps that are not numbered consecutively', () => {
    expect(() =>
      parseInterpretationFile({
        ...minimalFile(),
        walkthrough: [
          { step: 1, title: 'Open the range', text: 'The range starts here.' },
          { step: 3, title: 'Skipped step', text: 'Step two never happened.' },
        ],
      }),
    ).toThrow(/numbered consecutively/u);
  });

  it('rejects duplicate finding ids inside one interpretation file', () => {
    expect(() =>
      parseInterpretationFile({
        ...minimalFile(),
        findings: [
          {
            id: 'F-001',
            title: 'Duplicate finding identifier',
            detail: 'Both rows claim the same finding id F-001.',
            severity: 'minor',
            confidence: 'medium',
            status: 'open',
            evidence: [
              { kind: 'observation', note: 'duplicate rows in one review.' },
            ],
          },
          {
            id: 'F-001',
            title: 'Duplicate finding identifier',
            detail: 'Both rows claim the same finding id F-001.',
            severity: 'minor',
            confidence: 'medium',
            status: 'open',
            evidence: [
              { kind: 'observation', note: 'duplicate rows in one review.' },
            ],
          },
        ],
      }),
    ).toThrow(/is used more than once/u);
  });

  it('rejects file evidence whose line range is inverted', () => {
    expect(() =>
      parseInterpretationFile({
        ...minimalFile(),
        findings: [
          {
            id: 'F-001',
            title: 'Inverted line range',
            detail: 'The cited range ends before it starts.',
            severity: 'minor',
            confidence: 'medium',
            status: 'open',
            evidence: [
              {
                kind: 'file',
                path: REGISTRY_PATH,
                revision: 'head',
                oid: HEAD_OID,
                line_start: 20,
                line_end: 4,
              },
            ],
          },
        ],
      }),
    ).toThrow(/is before line_start/u);
  });
});

describe('walkthrough evidence checks', () => {
  it('passes the fixture against a probe that confirms every reference', () => {
    expect(checkWalkthroughEvidence(fixture(), stubProbe())).toEqual([]);
  });

  it('errors when commit evidence is absent from the repository', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      { kind: 'commit', oid: HEAD_OID },
    ];
    const findings = checkWalkthroughEvidence(
      payload,
      stubProbe({ commitExists: () => false }),
    );
    expect(codesOf(findings)).toEqual([
      WALK_EVIDENCE_COMMIT,
      WALK_EVIDENCE_COMMIT,
    ]);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.path).toBe(
      'interpretation/executive_summary/evidence/0',
    );
  });

  it('warns when git is unavailable to verify commit evidence', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      { kind: 'commit', oid: HEAD_OID },
    ];
    const findings = checkWalkthroughEvidence(
      payload,
      stubProbe({ commitExists: () => 'unknown' }),
    );
    expect(codesOf(findings)).toEqual([
      WALK_EVIDENCE_COMMIT,
      WALK_EVIDENCE_COMMIT,
    ]);
    expect(findings[0]?.severity).toBe('warning');
  });

  it('errors when commit evidence resolves in the repository but sits outside the range', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      { kind: 'commit', oid: '9'.repeat(40) },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toContain(WALK_EVIDENCE_COMMIT);
    expect(findings[0]?.message).toContain('not part of the walkthrough range');
  });

  it('errors when gh review evidence is cited without collected gh facts', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      { kind: 'gh', resource: 'review', id: 'PRR_kwDOFAB' },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(findings).toHaveLength(1);
    expect(findings[0]?.code).toBe(WALK_EVIDENCE_GH);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('gh facts were not collected');
  });

  it('errors when file evidence diverges from the pinned revision oid', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'file',
        path: REGISTRY_PATH,
        revision: 'head',
        oid: '3'.repeat(40),
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_FILE]);
    expect(findings[0]?.message).toContain('does not match the resolved head');
  });

  it('errors when file evidence cites a file missing at the revision', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'file',
        path: TYPES_PATH,
        revision: 'base',
        oid: BASE_OID,
      },
    ];
    const findings = checkWalkthroughEvidence(
      payload,
      stubProbe({ fileExistsAtRevision: () => false }),
    );
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_FILE]);
    expect(findings[0]?.message).toContain('does not exist at revision base');
  });

  it('errors when the cited line range misses every hunk on the cited side', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'file',
        path: REGISTRY_PATH,
        revision: 'head',
        oid: HEAD_OID,
        line_start: 100,
        line_end: 120,
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_LINE]);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('does not intersect');
  });

  it('warns when a line range cites a file without embedded hunks', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'file',
        path: TYPES_PATH,
        revision: 'head',
        oid: HEAD_OID,
        line_start: 1,
        line_end: 2,
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_LINE]);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.message).toContain('has no embedded hunks');
  });

  it('errors when file evidence cites a single line outside every embedded hunk', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'file',
        path: REGISTRY_PATH,
        revision: 'head',
        oid: HEAD_OID,
        line_start: 9,
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_LINE]);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('does not intersect');
  });

  it('probes a single cited line against the embedded hunks', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'file',
        path: REGISTRY_PATH,
        revision: 'head',
        oid: HEAD_OID,
        line_start: 2,
      },
    ];
    expect(checkWalkthroughEvidence(payload, stubProbe())).toEqual([]);
  });

  it('warns when command evidence does not match any recorded verification command', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'command',
        name: 'pnpm exec nx test visual-artifacts-cli',
        exit_code: 0,
        origin: 'agent',
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_COMMAND]);
    expect(findings[0]?.severity).toBe('warning');
    expect(findings[0]?.message).toContain(
      'does not match any command recorded',
    );
  });

  it('accepts command evidence recorded in the verification commands', () => {
    const payload = fixture();
    payload.interpretation.verification = {
      provenance: { kind: 'authored', method: 'agent-reasoning' },
      commands: [
        {
          name: 'pnpm exec nx test visual-artifacts-cli',
          exit_code: 0,
        },
      ],
    };
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'command',
        name: 'pnpm exec nx test visual-artifacts-cli',
        exit_code: 0,
        origin: 'agent',
      },
    ];
    expect(checkWalkthroughEvidence(payload, stubProbe())).toEqual([]);
  });

  it('warns when command evidence digest differs from the recorded verification command', () => {
    const payload = fixture();
    payload.interpretation.verification = {
      provenance: { kind: 'authored', method: 'agent-reasoning' },
      commands: [
        {
          name: 'pnpm exec nx test visual-artifacts-cli',
          exit_code: 0,
          output_sha256: 'b'.repeat(64),
        },
      ],
    };
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'command',
        name: 'pnpm exec nx test visual-artifacts-cli',
        exit_code: 0,
        output_sha256: 'a'.repeat(64),
        origin: 'agent',
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_COMMAND]);
  });

  it('errors when diff hunk evidence cites an absent hunk index', () => {
    const payload = fixture();
    firstRow(mustFindings(payload).rows).evidence = [
      { kind: 'diff_hunk', path: REGISTRY_PATH, hunk_index: 5 },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_HUNK]);
    expect(findings[0]?.message).toContain('only 1 hunks are embedded');
  });

  it('errors when diff hunk evidence cites a path without embedded hunks', () => {
    const payload = fixture();
    firstRow(mustFindings(payload).rows).evidence = [
      { kind: 'diff_hunk', path: TYPES_PATH, hunk_index: 0 },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_HUNK]);
    expect(findings[0]?.message).toContain('has no embedded hunks');
  });

  it('errors when a narrative quote is not a verbatim substring of the cited commit text', () => {
    const payload = fixture();
    firstRow(mustNarrative(payload).rows).quote =
      'This sentence appears nowhere in the commit message.';
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_QUOTE_MISMATCH]);
    expect(findings[0]?.path).toBe('interpretation/narrative/0/quote');
  });

  it('errors when a narrative cites a commit outside the collected facts', () => {
    const payload = fixture();
    firstRow(mustNarrative(payload).rows).commit_oids = ['9'.repeat(40)];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([
      WALK_UNKNOWN_FACT_REF,
      WALK_QUOTE_MISMATCH,
    ]);
    expect(findings[0]?.path).toBe('interpretation/narrative/0/commit_oids/0');
  });

  it('rejects a quote stitched from two commits but accepts one from a single commit', () => {
    const payload = fixture();
    const row = firstRow(mustNarrative(payload).rows);
    const otherOid = '4'.repeat(40);
    payload.facts.commits.rows.push({
      id: `c:${otherOid}`,
      oid: otherOid,
      author_name: 'Grace Hopper',
      authored_at: '2026-12-10T08:00:00+00:00',
      subject: 'chore(visual-artifacts-cli): tidy the fixture',
      body_excerpt: 'Adjusts fixture metadata for the registry.',
    });
    row.commit_oids = [HEAD_OID, otherOid];
    row.quote =
      'feat(visual-artifacts-cli): add pr-walkthrough type\nAdjusts fixture metadata';
    expect(codesOf(checkWalkthroughEvidence(payload, stubProbe()))).toContain(
      WALK_QUOTE_MISMATCH,
    );
    row.quote =
      'Registers the pr-walkthrough artifact type and its git-pr collector.';
    expect(
      codesOf(checkWalkthroughEvidence(payload, stubProbe())),
    ).not.toContain(WALK_QUOTE_MISMATCH);
  });

  it('errors when a fact reference resolves to no collected fact', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.fact_refs = [
      `c:${'9'.repeat(40)}`,
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_UNKNOWN_FACT_REF]);
  });

  it('errors when a file intent names a path outside the change set', () => {
    const payload = fixture();
    payload.interpretation.file_intents = {
      rows: [
        {
          path: 'src/not-in-diff.ts',
          intent: 'This file was never part of the collected change set.',
        },
      ],
      provenance: { kind: 'authored', method: 'agent-reasoning' },
    };
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_FOCUS_UNKNOWN]);
    expect(findings[0]?.path).toBe('interpretation/file_intents/0/path');
  });

  it('errors when a walkthrough step cites a finding that does not exist', () => {
    const payload = fixture();
    payload.interpretation.walkthrough = {
      rows: [
        {
          step: 1,
          title: 'Check the registry import',
          text: 'The registry import line is the core of the change.',
          finding_ids: ['F-404'],
        },
      ],
      provenance: { kind: 'authored', method: 'agent-reasoning' },
    };
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_UNKNOWN_FACT_REF]);
    expect(findings[0]?.path).toBe(
      'interpretation/walkthrough/0/finding_ids/0',
    );
  });

  it('errors when a confirmed finding cites only observations', () => {
    const payload = fixture();
    const finding = firstRow(mustFindings(payload).rows);
    finding.status = 'confirmed';
    finding.evidence = [
      { kind: 'observation', note: 'the reviewer felt uneasy about this' },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_UNANCHORED_CLAIM]);
    expect(findings[0]?.severity).toBe('error');
    expect(findings[0]?.message).toContain('requires at least one');
  });

  it('errors when an addressed finding lacks head-pinned file evidence', () => {
    const payload = fixture();
    firstRow(mustFindings(payload).rows).status = 'addressed';
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_UNANCHORED_CLAIM]);
    expect(findings[0]?.message).toContain('pinned to the head revision');
  });

  it('warns when an open finding cites only observations', () => {
    const payload = fixture();
    firstRow(mustFindings(payload).rows).evidence = [
      { kind: 'observation', note: 'the reviewer felt uneasy about this' },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_UNANCHORED_CLAIM]);
    expect(findings[0]?.severity).toBe('warning');
  });

  it('warns when gh evidence exists but gh facts were not collected', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      { kind: 'gh', resource: 'pr', id: '7' },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_GH]);
    expect(findings[0]?.severity).toBe('warning');
  });

  it('resolves collected gh evidence and errors on unknown ids', () => {
    const payload = collectedGh(fixture());
    payload.interpretation.executive_summary.evidence = [
      { kind: 'gh', resource: 'pr', id: '7' },
      { kind: 'gh', resource: 'check', id: 'ci/unit' },
      { kind: 'gh', resource: 'check', id: 'ci/missing' },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(findings).toHaveLength(1);
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_GH]);
    expect(findings[0]?.path).toBe(
      'interpretation/executive_summary/evidence/2',
    );
  });

  it('resolves a check name through the k: fact reference namespace', () => {
    const payload = collectedGh(fixture());
    payload.interpretation.executive_summary.fact_refs = [
      'k:ci/unit',
      'k:ci/missing',
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(findings).toHaveLength(1);
    expect(codesOf(findings)).toEqual([WALK_UNKNOWN_FACT_REF]);
  });

  it('errors when artifact evidence is outside the workspace', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'artifact',
        path: '../outside.html',
        output_sha256: 'a'.repeat(64),
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_ARTIFACT]);
    expect(findings[0]?.message).toContain('must stay inside the workspace');
  });

  it('errors when artifact evidence exists but the digest diverges', () => {
    const payload = fixture();
    payload.interpretation.executive_summary.evidence = [
      {
        kind: 'artifact',
        path: 'dist/report.html',
        output_sha256: 'b'.repeat(64),
      },
    ];
    const findings = checkWalkthroughEvidence(payload, stubProbe());
    expect(codesOf(findings)).toEqual([WALK_EVIDENCE_ARTIFACT]);
    expect(findings[0]?.message).toContain('does not match the recorded');
  });
});

describe('walkthrough probe git subprocess', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('spawns git with the shared scrubbed env', () => {
    vi.stubEnv('GIT_DIR', '/elsewhere/.git');
    vi.stubEnv('GIT_INDEX_FILE', '/elsewhere/.git/index');
    const seen: NodeJS.ProcessEnv[] = [];
    const probe = createWalkthroughProbe('/virtual/workspace', {
      spawnGit: (command, args, options) => {
        seen.push(options.env);
        return { status: 0, error: undefined };
      },
    });
    probe.commitExists('deadbeef');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.GIT_DIR).toBeUndefined();
    expect(seen[0]?.GIT_INDEX_FILE).toBeUndefined();
  });
});
