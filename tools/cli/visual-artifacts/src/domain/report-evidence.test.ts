import { describe, expect, it } from 'vitest';

import type { EvidenceProbe } from './report-evidence';
import {
  checkEvidence,
  checkReportEvidence,
  isSafeEvidencePath,
} from './report-evidence';
import type { EvidenceRef, ReportFinding, ReportPayload } from './types/report';

function probe(overrides: Partial<EvidenceProbe> = {}): EvidenceProbe {
  return {
    fileExists: () => true,
    lineCount: () => 100,
    commitExists: () => true,
    declaresSymbol: () => undefined,
    ...overrides,
  };
}

function findingWith(id: string, evidence: EvidenceRef[]): ReportFinding {
  return {
    id,
    title: 'Finding',
    severity: 'high',
    status: 'open',
    confidence: 'high',
    summary: 'Summary',
    evidence,
  };
}

describe('evidence path safety', () => {
  it('accepts relative paths inside the workspace', () => {
    expect(isSafeEvidencePath('tools/cli/file.ts')).toBe(true);
  });

  it.each([
    ['absolute posix', '/etc/passwd'],
    ['parent traversal', '../secret.txt'],
    ['embedded traversal', 'src/../../secret.txt'],
    ['current directory segment', './src/file.ts'],
    ['empty segment', 'src//file.ts'],
    ['windows drive', 'C:/secrets.txt'],
    ['empty string', ''],
  ])('rejects %s', (_label, path) => {
    expect(isSafeEvidencePath(path)).toBe(false);
  });
});

describe('report evidence check', () => {
  it('reports a missing file as an error at the finding path', () => {
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'file', ref: 'src/a.ts', path: 'src/a.ts' },
      probe({ fileExists: () => false }),
    );
    expect(findings).toEqual([
      {
        code: 'VA-REPORT-EVIDENCE-FILE-MISSING',
        severity: 'error',
        path: 'findings/f-one/evidence/0',
        message:
          'evidence file "src/a.ts" does not exist under the workspace root',
      },
    ]);
  });

  it('reports a line beyond the end of the file', () => {
    const findings = checkEvidence(
      'findings',
      'f-one',
      1,
      { kind: 'file', ref: 'src/a.ts', path: 'src/a.ts', line: 42 },
      probe({ lineCount: () => 41 }),
    );
    expect(findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE',
    ]);
  });

  it('downgrades an unreadable file to a warning', () => {
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'file', ref: 'src/a.ts', path: 'src/a.ts', line: 1 },
      probe({ lineCount: () => undefined }),
    );
    expect(findings).toEqual([
      {
        code: 'VA-REPORT-EVIDENCE-UNREADABLE',
        severity: 'warning',
        path: 'findings/f-one/evidence/0',
        message: 'evidence file "src/a.ts" could not be read to verify line 1',
      },
    ]);
  });

  it('does not probe a path that escapes the workspace', () => {
    let probed = false;
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'file', ref: '../secret.ts', path: '../secret.ts' },
      probe({
        fileExists: () => {
          probed = true;
          return true;
        },
      }),
    );
    expect(probed).toBe(false);
    expect(findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-PATH-UNSAFE',
    ]);
  });

  it('reports an unknown commit as an error', () => {
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'commit', ref: '0123456' },
      probe({ commitExists: () => false }),
    );
    expect(findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-COMMIT-UNKNOWN',
    ]);
  });

  it('warns when git cannot verify a commit', () => {
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'commit', ref: '0123456' },
      probe({ commitExists: () => 'unknown' }),
    );
    expect(findings.map((finding) => finding.severity)).toEqual(['warning']);
  });

  it('reports a missing artifact reference as an error', () => {
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'artifact', ref: 'out/map.html' },
      probe({ fileExists: () => false }),
    );
    expect(findings.map((finding) => finding.code)).toEqual([
      'VA-REPORT-EVIDENCE-ARTIFACT-MISSING',
    ]);
  });

  it('leaves url, command and observation evidence unresolved', () => {
    let touched = false;
    const findings = checkEvidence(
      'findings',
      'f-one',
      0,
      { kind: 'url', ref: 'https://example.com' },
      probe({
        fileExists: () => {
          touched = true;
          return true;
        },
        commitExists: () => {
          touched = true;
          return true;
        },
      }),
    );
    expect(findings).toEqual([]);
    expect(touched).toBe(false);
  });

  it('collects findings across findings and evidence entries', () => {
    const payload: ReportPayload = {
      title: 'Review',
      summary: 'Summary',
      findings: [
        findingWith('f-one', [
          { kind: 'file', ref: 'src/a.ts', path: 'src/a.ts', line: 1 },
          { kind: 'commit', ref: '0123456' },
        ]),
        findingWith('f-two', [
          { kind: 'file', ref: 'src/b.ts', path: 'src/b.ts' },
        ]),
      ],
    };
    const findings = checkReportEvidence(
      payload,
      probe({
        fileExists: (path) => path !== 'src/b.ts',
        commitExists: () => false,
      }),
    );
    expect(findings.map((finding) => finding.path)).toEqual([
      'findings/f-one/evidence/1',
      'findings/f-two/evidence/0',
    ]);
  });
});
