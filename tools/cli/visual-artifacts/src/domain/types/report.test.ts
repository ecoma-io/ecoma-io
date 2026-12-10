import { describe, expect, it } from 'vitest';

import { ArtifactError } from '../errors';
import type { EvidenceRef, ReportFinding, ReportPayload } from './report';
import {
  parseReportPayload,
  REPORT_AUTHORING_REF,
  REPORT_PAYLOAD_SCHEMA,
  reportArtifactType,
} from './report';

function evidence(overrides: Partial<EvidenceRef> = {}): EvidenceRef {
  return {
    kind: 'file',
    ref: 'src/domain/sidecar.ts',
    path: 'src/domain/sidecar.ts',
    line: 136,
    ...overrides,
  };
}

function finding(overrides: Partial<ReportFinding> = {}): ReportFinding {
  return {
    id: 'atomic-publication',
    title: 'Publication keeps the pair consistent',
    severity: 'high',
    status: 'confirmed',
    confidence: 'high',
    summary: 'The sidecar is renamed last.',
    impact: 'An interrupted build leaves a visible mismatch.',
    evidence: [evidence()],
    tags: ['integrity'],
    ...overrides,
  };
}

function report(overrides: Partial<ReportPayload> = {}): ReportPayload {
  return {
    title: 'Dependency hardening review',
    summary: 'Two findings in the publication path.',
    scope: 'visual-artifacts',
    findings: [finding()],
    sections: [
      {
        id: 'method',
        title: 'Method',
        paragraphs: ['Findings were reproduced from the built artifact.'],
      },
    ],
    ...overrides,
  };
}

describe('report payload schema', () => {
  it('accepts a complete report payload', () => {
    expect(parseReportPayload(report())).toEqual(report());
  });

  it('rejects a report without findings', () => {
    expect(() => parseReportPayload(report({ findings: [] }))).toThrow(
      /findings/u,
    );
  });

  it('rejects an unknown evidence kind', () => {
    const payload = report({
      findings: [
        finding({ evidence: [evidence({ kind: 'memory' as never })] }),
      ],
    });
    expect(() => parseReportPayload(payload)).toThrow(/evidence\/0\/kind/u);
  });

  it('rejects an unknown top-level property', () => {
    const payload = { ...report(), generated_at: '2026-12-10T00:00:00.000Z' };
    expect(() => parseReportPayload(payload)).toThrow(/additional properties/u);
  });

  it('declares a closed object schema', () => {
    expect(REPORT_PAYLOAD_SCHEMA.additionalProperties).toBe(false);
  });
});

describe('report artifact type registration data', () => {
  it('declares payload schema version 1 and the report authoring ref', () => {
    expect(reportArtifactType.typeId).toBe('report');
    expect(reportArtifactType.payloadSchemaVersion).toBe(1);
    expect(reportArtifactType.authoringRef).toBe(REPORT_AUTHORING_REF);
  });

  it('ships a fixtures payload that passes its own schema', () => {
    expect(() =>
      parseReportPayload(reportArtifactType.fixtures[0]),
    ).not.toThrow();
  });
});

describe('report semantic references', () => {
  it('rejects duplicate finding ids', () => {
    const payload = report({
      findings: [finding(), finding({ title: 'Duplicate identifier' })],
    });
    expect(() => parseReportPayload(payload)).toThrow(
      /finding id "atomic-publication" is used more than once/u,
    );
  });

  it('rejects a file evidence entry without a path', () => {
    const payload = report({
      findings: [finding({ evidence: [evidence({ path: undefined })] })],
    });
    expect(() => parseReportPayload(payload)).toThrow(
      /kind "file" requires a "path"/u,
    );
  });

  it('rejects a commit evidence entry that is not a hex sha', () => {
    const payload = report({
      findings: [finding({ evidence: [{ kind: 'commit', ref: 'HEAD' }] })],
    });
    expect(() => parseReportPayload(payload)).toThrow(
      /kind "commit" requires a hex commit sha/u,
    );
  });

  it('rejects a url evidence entry that is not http', () => {
    const payload = report({
      findings: [
        finding({ evidence: [{ kind: 'url', ref: 'ftp://example.com' }] }),
      ],
    });
    expect(() => parseReportPayload(payload)).toThrow(
      /kind "url" requires an http\(s\) URL/u,
    );
  });

  it('requires a resolution for a resolved finding', () => {
    const payload = report({
      findings: [finding({ status: 'resolved' })],
    });
    expect(() => parseReportPayload(payload)).toThrow(
      /status "resolved" requires a "resolution"/u,
    );
  });

  it('accepts a resolved finding that states its resolution', () => {
    const payload = report({
      findings: [
        finding({
          status: 'resolved',
          resolution: 'The sidecar is renamed after the output.',
        }),
      ],
    });
    expect(() => parseReportPayload(payload)).not.toThrow(ArtifactError);
  });

  it('rejects duplicate section ids', () => {
    const section = {
      id: 'method',
      title: 'Method',
      paragraphs: ['Findings were reproduced.'],
    };
    const payload = report({
      sections: [section, { ...section, title: 'Duplicate section' }],
    });
    expect(() => parseReportPayload(payload)).toThrow(
      /section id "method" is used more than once/u,
    );
  });
});
