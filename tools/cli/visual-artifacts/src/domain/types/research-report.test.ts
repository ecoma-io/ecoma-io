import { describe, expect, it } from 'vitest';

import type { ClaimRecord } from '../claims';
import { ArtifactError } from '../errors';
import type { SourceRecord } from '../evidence';
import type {
  ResearchQuestion,
  ResearchReportPayload,
  ResearchReportSection,
} from './research-report';
import {
  parseResearchReportPayload,
  researchReportArtifactType,
} from './research-report';

function fixturePayload(): ResearchReportPayload {
  return structuredClone(
    researchReportArtifactType.fixtures[0],
  ) as ResearchReportPayload;
}

function question(overrides: Partial<ResearchQuestion> = {}): ResearchQuestion {
  return {
    id: 'deterministic-verification',
    question:
      'Which citation verification strategy keeps artifact builds deterministic?',
    status: 'answered',
    answeredBy: ['probe-scope'],
    ...overrides,
  };
}

function claim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return {
    id: 'probe-scope',
    kind: 'fact',
    statement: 'The evidence probe verifies files, line counts and commits.',
    confidence: 'high',
    status: 'verified',
    evidence: [{ kind: 'file', ref: 'src/domain/evidence-probe-fs.ts' }],
    ...overrides,
  };
}

function source(overrides: Partial<SourceRecord> = {}): SourceRecord {
  return {
    id: 'probe-implementation',
    kind: 'file',
    ref: 'src/domain/evidence-probe-fs.ts',
    classification: 'primary',
    ...overrides,
  };
}

function section(
  overrides: Partial<ResearchReportSection> = {},
): ResearchReportSection {
  return {
    id: 'method',
    title: 'Method',
    paragraphs: ['Paragraph.'],
    ...overrides,
  };
}

function researchReport(
  overrides: Partial<ResearchReportPayload> = {},
): ResearchReportPayload {
  return {
    title: 'Citation verification for research artifacts',
    summary: 'Offline provenance digests are the deterministic default.',
    researchQuestions: [question()],
    methodology: [{ id: 'landscape', title: 'Survey evidence tooling' }],
    sources: [source()],
    claims: [claim()],
    limitations: ['The survey covered three products.'],
    sections: [section()],
    ...overrides,
  };
}

function rejectsWithSchemaError(value: unknown, pattern: RegExp): void {
  expect(() => parseResearchReportPayload(value)).toThrow(
    new RegExp(
      `research-report payload does not match its schema[^]*${pattern.source}`,
      'u',
    ),
  );
}

describe('research report payload schema', () => {
  it('accepts the shipped fixture payload', () => {
    expect(() => parseResearchReportPayload(fixturePayload())).not.toThrow();
  });

  it('rejects payloads missing required top-level fields', () => {
    rejectsWithSchemaError(
      researchReport({ limitations: undefined }),
      /must have required property 'limitations'/u,
    );
  });

  it('rejects unknown top-level properties', () => {
    rejectsWithSchemaError(
      { ...researchReport(), citations: [] },
      /additional propert/u,
    );
  });

  it('rejects malformed language tags', () => {
    rejectsWithSchemaError(researchReport({ lang: 'under_score' }), /lang/u);
  });

  it('rejects empty or oversized questions and unknown statuses', () => {
    rejectsWithSchemaError(
      researchReport({ researchQuestions: [question({ question: '' })] }),
      /question/u,
    );
    rejectsWithSchemaError(
      researchReport({
        researchQuestions: [question({ status: 'rumoured' as never })],
      }),
      /status/u,
    );
    rejectsWithSchemaError(
      researchReport({
        researchQuestions: [question({ question: 'q'.repeat(501) })],
      }),
      /question/u,
    );
  });

  it('rejects question ids and answeredBy entries that are not kebab-case', () => {
    rejectsWithSchemaError(
      researchReport({
        researchQuestions: [question({ answeredBy: ['Not A Claim'] })],
      }),
      /answeredBy/u,
    );
    rejectsWithSchemaError(
      researchReport({
        researchQuestions: [
          question({ answeredBy: ['probe-scope', 'probe-scope'] }),
        ],
      }),
      /answeredBy/u,
    );
  });

  it('rejects methodology steps without id or title', () => {
    rejectsWithSchemaError(
      researchReport({ methodology: [{ title: 'Survey tooling' } as never] }),
      /methodology/u,
    );
  });

  it('requires at least one source and one claim and one limitation', () => {
    rejectsWithSchemaError(researchReport({ sources: [] }), /sources/u);
    rejectsWithSchemaError(researchReport({ claims: [] }), /claims/u);
    rejectsWithSchemaError(researchReport({ limitations: [] }), /limitations/u);
  });

  it('rejects source records with unknown kinds or digests that are not sha256 hex', () => {
    rejectsWithSchemaError(
      researchReport({ sources: [source({ kind: 'hearsay' as never })] }),
      /sources\/0\/kind/u,
    );
    rejectsWithSchemaError(
      researchReport({
        sources: [source({ provenance: { contentSha256: 'deadbeef' } })],
      }),
      /contentSha256/u,
    );
  });

  it('rejects claims with unknown evidence kinds at payload level', () => {
    rejectsWithSchemaError(
      researchReport({
        claims: [
          claim({ evidence: [{ kind: 'gut-feeling' as never, ref: 'x' }] }),
        ],
      }),
      /evidence\/0\/kind/u,
    );
  });

  it('rejects oversized limitation entries', () => {
    rejectsWithSchemaError(
      researchReport({ limitations: ['x'.repeat(2001)] }),
      /limitations/u,
    );
  });

  it('rejects sections with empty paragraph lists', () => {
    rejectsWithSchemaError(
      researchReport({ sections: [section({ paragraphs: [] })] }),
      /paragraphs/u,
    );
  });
});

describe('research report artifact type registration data', () => {
  it('declares payload schema version 1 with content checks', () => {
    expect(researchReportArtifactType.typeId).toBe('research-report');
    expect(researchReportArtifactType.payloadSchemaVersion).toBe(1);
    expect(
      researchReportArtifactType.contentChecks?.map((check) => check.id),
    ).toEqual([
      'claim-graph',
      'claim-questions',
      'claim-evidence-resolution',
      'source-registry',
      'citation-reachability',
    ]);
  });

  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseResearchReportPayload(researchReportArtifactType.fixtures[0]),
    ).not.toThrow();
  });

  it('rejects a payload whose claim id violates the schema', () => {
    const payload = researchReport({ claims: [claim({ id: 'Not-A-Claim' })] });
    expect(() => parseResearchReportPayload(payload)).toThrow(ArtifactError);
  });
});
