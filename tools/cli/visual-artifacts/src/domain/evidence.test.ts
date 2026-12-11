import { describe, expect, it } from 'vitest';

import type { EvidenceProbe, EvidenceRef, SourceRecord } from './evidence';
import {
  checkEvidence,
  checkEvidenceGroups,
  checkSourceRegistry,
  collectFileEvidencePaths,
  collectReferencedSourceIds,
  EVIDENCE_SCHEMA_V2,
  SOURCE_CLASSIFICATION_BY_KIND,
} from './evidence';
import { ajv } from './schemas';

function probe(overrides: Partial<EvidenceProbe> = {}): EvidenceProbe {
  return {
    fileExists: (path: string) =>
      path === 'src/domain/sidecar.ts' || path === '.fixtures/capture.md',
    lineCount: (path: string) =>
      path === 'src/domain/sidecar.ts' ? 300 : undefined,
    commitExists: (ref: string) =>
      ref === '5a3836e' ? true : ref === '0000000' ? false : 'unknown',
    declaresSymbol: () => undefined,
    ...overrides,
  };
}

function evidence(overrides: Partial<EvidenceRef> = {}): EvidenceRef {
  return {
    kind: 'file',
    ref: 'src/domain/sidecar.ts',
    path: 'src/domain/sidecar.ts',
    line: 136,
    ...overrides,
  };
}

function source(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: 'publish-module',
    kind: 'file',
    ref: 'src/domain/sidecar.ts',
    title: 'Publication module',
    classification: 'primary',
    ...overrides,
  };
}

describe('checkEvidence file evidence', () => {
  it('accepts a file reference that resolves inside the workspace', () => {
    expect(checkEvidence('claims', 'c-one', 0, evidence(), probe())).toEqual(
      [],
    );
  });

  it('flags a file reference outside the workspace', () => {
    const findings = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({ path: '../outside.ts' }),
      probe(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-PATH-UNSAFE',
      severity: 'error',
      path: 'claims/c-one/evidence/0',
    });
  });

  it('flags a missing file', () => {
    const findings = checkEvidence(
      'claims',
      'c-one',
      2,
      evidence({ path: 'src/domain/absent.ts' }),
      probe(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-FILE-MISSING',
      severity: 'error',
      path: 'claims/c-one/evidence/2',
    });
  });

  it('flags a line past the end of the file', () => {
    const findings = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({ line: 301 }),
      probe(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE',
      severity: 'error',
    });
    expect(findings[0]?.message).toContain('(300 lines)');
  });

  it('warns when the file cannot be read to verify a line', () => {
    const findings = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({
        path: 'src/domain/unknown.ts',
        ref: 'src/domain/unknown.ts',
        line: 12,
      }),
      probe({
        fileExists: (path: string) => path === 'src/domain/unknown.ts',
        lineCount: () => undefined,
      }),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-UNREADABLE',
      severity: 'warning',
    });
  });
});

describe('checkEvidence symbol evidence', () => {
  it('accepts a symbol that the cited file declares', () => {
    expect(
      checkEvidence(
        'claims',
        'c-one',
        0,
        evidence({ symbol: 'buildSidecar' }),
        probe({
          declaresSymbol: (path: string, symbol: string) =>
            path === 'src/domain/sidecar.ts' && symbol === 'buildSidecar',
        }),
      ),
    ).toEqual([]);
  });

  it('errors when the cited file does not declare the symbol', () => {
    const findings = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({ symbol: 'ghostSymbol' }),
      probe({ declaresSymbol: () => false }),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-SYMBOL-UNKNOWN',
      severity: 'error',
      path: 'claims/c-one/evidence/0',
    });
  });

  it('warns when the cited file cannot be read or parsed for the symbol', () => {
    const findings = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({ symbol: 'ghostSymbol' }),
      probe({ declaresSymbol: () => undefined }),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-SYMBOL-UNVERIFIED',
      severity: 'warning',
    });
  });

  it('checks the symbol only after the line range passes', () => {
    const inRange = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({ line: 1, symbol: 'ghostSymbol' }),
      probe({ declaresSymbol: () => false }),
    );
    expect(inRange.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-SYMBOL-UNKNOWN',
    ]);
    const outOfRange = checkEvidence(
      'claims',
      'c-one',
      0,
      evidence({ line: 301, symbol: 'ghostSymbol' }),
      probe({ declaresSymbol: () => false }),
    );
    expect(outOfRange.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE',
    ]);
  });
});

describe('evidence schema symbol field', () => {
  it('accepts a symbol on file evidence', () => {
    expect(
      ajv.validate(EVIDENCE_SCHEMA_V2, {
        kind: 'file',
        ref: 'src/domain/sidecar.ts',
        path: 'src/domain/sidecar.ts',
        symbol: 'buildSidecar',
      }),
    ).toBe(true);
  });

  it('rejects a symbol on evidence kinds other than file', () => {
    expect(
      ajv.validate(EVIDENCE_SCHEMA_V2, {
        kind: 'commit',
        ref: '5a3836e',
        symbol: 'buildSidecar',
      }),
    ).toBe(false);
  });

  it('rejects symbols that are not dotted identifiers within the length cap', () => {
    expect(
      ajv.validate(EVIDENCE_SCHEMA_V2, {
        kind: 'file',
        ref: 'a.ts',
        symbol: '1abc',
      }),
    ).toBe(false);
    expect(
      ajv.validate(EVIDENCE_SCHEMA_V2, {
        kind: 'file',
        ref: 'a.ts',
        symbol: `a${'b'.repeat(200)}`,
      }),
    ).toBe(false);
    expect(
      ajv.validate(EVIDENCE_SCHEMA_V2, {
        kind: 'file',
        ref: 'a.ts',
        symbol: `${'a'.repeat(198)}.b`,
      }),
    ).toBe(true);
  });
});

describe('checkEvidence artifact and commit evidence', () => {
  it('flags an artifact outside the workspace and a missing artifact', () => {
    const unsafe = checkEvidence(
      'experiments',
      'exp',
      0,
      { kind: 'artifact', ref: '../leak.txt' },
      probe(),
    );
    expect(unsafe[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-PATH-UNSAFE',
      path: 'experiments/exp/evidence/0',
    });
    const missing = checkEvidence(
      'experiments',
      'exp',
      1,
      { kind: 'artifact', ref: 'dist/missing.txt' },
      probe(),
    );
    expect(missing[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-ARTIFACT-MISSING',
      severity: 'error',
    });
  });

  it('flags unknown commits and warns when git is unavailable', () => {
    const unknown = checkEvidence(
      'claims',
      'c-one',
      0,
      { kind: 'commit', ref: '0000000' },
      probe(),
    );
    expect(unknown[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-COMMIT-UNKNOWN',
      severity: 'error',
    });
    const unverifiable = checkEvidence(
      'claims',
      'c-one',
      1,
      { kind: 'commit', ref: 'ffffff' },
      probe({ commitExists: () => 'unknown' }),
    );
    expect(unverifiable[0]).toMatchObject({
      code: 'VA-REPORT-EVIDENCE-COMMIT-UNVERIFIED',
      severity: 'warning',
    });
    expect(
      checkEvidence(
        'claims',
        'c',
        0,
        { kind: 'commit', ref: '5a3836e' },
        probe(),
      ),
    ).toEqual([]);
  });
});

describe('checkEvidence non-probed kinds', () => {
  it.each(['url', 'command', 'observation'] as const)(
    'does not probe %s evidence',
    (kind) => {
      expect(
        checkEvidence(
          'claims',
          'c-one',
          0,
          { kind, ref: 'any string content' },
          probe({
            fileExists: () => false,
            commitExists: () => false,
          }),
        ),
      ).toEqual([]);
    },
  );
});

describe('checkEvidenceGroups and source id collection', () => {
  it('walks groups with their container label and id', () => {
    const findings = checkEvidenceGroups(
      [
        {
          containerLabel: 'observations',
          entityId: 'first-signal',
          evidence: [evidence({ path: 'src/missing.ts' })],
        },
        {
          containerLabel: 'claims',
          entityId: 'c-two',
          evidence: [evidence(), { kind: 'commit', ref: '0000000' }],
        },
      ],
      probe(),
    );
    expect(findings.map((finding) => finding.path)).toEqual([
      'observations/first-signal/evidence/0',
      'claims/c-two/evidence/1',
    ]);
  });

  it('collects source ids referenced by evidence', () => {
    const referenced = collectReferencedSourceIds([
      {
        containerLabel: 'claims',
        entityId: 'a',
        evidence: [evidence({ sourceId: 'publish-module' })],
      },
      {
        containerLabel: 'claims',
        entityId: 'b',
        evidence: [{ kind: 'url', ref: 'https://e.test', sourceId: 'meter' }],
      },
    ]);
    expect([...referenced].sort()).toEqual(['meter', 'publish-module']);
  });
});

describe('collectFileEvidencePaths', () => {
  it('collects workspace files cited by file and artifact evidence, deduplicated and sorted', () => {
    const payload = {
      findings: [
        {
          id: 'f-one',
          evidence: [
            evidence(),
            { kind: 'artifact', ref: 'dist/bundle.js' },
            { kind: 'commit', ref: '5a3836e' },
            { kind: 'url', ref: 'https://e.test' },
          ],
        },
        {
          id: 'f-two',
          evidence: [
            { kind: 'file', ref: 'unverified-fallback.ts' },
            { kind: 'file', ref: 'a.ts', path: 'src/domain/sidecar.ts' },
          ],
        },
      ],
      sources: [
        {
          id: 'snap',
          classification: 'external',
          provenance: { captureNote: '.fixtures/capture.md' },
        },
      ],
    };
    expect(collectFileEvidencePaths(payload)).toEqual([
      '.fixtures/capture.md',
      'dist/bundle.js',
      'src/domain/sidecar.ts',
      'unverified-fallback.ts',
    ]);
  });

  it('ignores objects whose kind does not name workspace-file evidence', () => {
    const payload = {
      nodes: [
        { id: 'a', kind: 'lib', ref: 'looks-like-a-ref' },
        { id: 'b', kind: 'aggregate', ref: 'also-not' },
        { kind: 'file' },
      ],
      edges: [{ from: 'a', to: 'b', kind: 'static', ref: 'edge-ref' }],
    };
    expect(collectFileEvidencePaths(payload)).toEqual([]);
  });

  it('drops evidence paths that do not stay inside the workspace', () => {
    const payload = {
      claims: [
        { evidence: [{ kind: 'file', ref: '/absolutely/outside' }] },
        { evidence: [{ kind: 'file', ref: 'ok.ts', path: '../escape.ts' }] },
        {
          sources: [{ provenance: { captureNote: 'C:\\temp\\capture.md' } }],
        },
      ],
    };
    expect(collectFileEvidencePaths(payload)).toEqual([]);
  });
});

describe('checkSourceRegistry', () => {
  it('enforces the classification implied by the source kind', () => {
    const findings = checkSourceRegistry(
      [
        source({
          kind: 'url',
          ref: 'https://e.test',
          classification: 'primary',
          provenance: { contentSha256: 'a'.repeat(64) },
        }),
        source({
          id: 'suite',
          kind: 'command',
          ref: 'pnpm test',
          classification: 'derived',
        }),
      ],
      new Set(['publish-module', 'suite']),
      probe(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-SOURCE-CLASS-MISMATCH',
      severity: 'error',
      path: 'sources/0/classification',
    });
    expect(findings[0]?.message).toContain('external');
  });

  it('warns about registered sources that no evidence cites', () => {
    const findings = checkSourceRegistry([source()], new Set(), probe());
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-SOURCE-UNUSED',
      severity: 'warning',
      path: 'sources/0',
    });
  });

  it('warns when url sources ship without a captured digest', () => {
    const findings = checkSourceRegistry(
      [
        source({
          kind: 'url',
          ref: 'https://e.test/page',
          classification: 'external',
        }),
      ],
      new Set(['publish-module']),
      probe(),
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      code: 'VA-RESEARCH-SOURCE-UNPROVENANCED',
      severity: 'warning',
      path: 'sources/0/provenance',
    });
  });

  it('requires capture notes to be safe workspace paths', () => {
    const unsafe = checkSourceRegistry(
      [source({ provenance: { captureNote: '/etc/shadow' } })],
      new Set(['publish-module']),
      probe(),
    );
    expect(unsafe[0]).toMatchObject({
      code: 'VA-RESEARCH-SOURCE-CAPTURE-UNSAFE',
      severity: 'error',
      path: 'sources/0/provenance/captureNote',
    });
    const missing = checkSourceRegistry(
      [source({ provenance: { captureNote: '.fixtures/absent.md' } })],
      new Set(['publish-module']),
      probe(),
    );
    expect(missing[0]).toMatchObject({
      code: 'VA-RESEARCH-SOURCE-CAPTURE-MISSING',
      severity: 'error',
    });
    expect(
      checkSourceRegistry(
        [source({ provenance: { captureNote: '.fixtures/capture.md' } })],
        new Set(['publish-module']),
        probe(),
      ),
    ).toEqual([]);
  });

  it('accepts well-formed primary and external sources with no findings', () => {
    const findings = checkSourceRegistry(
      [
        source({ provenance: { retrievedAt: '2026-12-10' } }),
        source({
          id: 'meter',
          kind: 'url',
          ref: 'https://e.test/meter',
          title: 'Meter',
          classification: SOURCE_CLASSIFICATION_BY_KIND.url,
          provenance: { contentSha256: 'a'.repeat(64) },
        }),
      ],
      new Set(['publish-module', 'meter']),
      probe(),
    );
    expect(findings).toEqual([]);
  });
});
