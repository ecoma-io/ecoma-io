import { describe, expect, it } from 'vitest';

import type { ClaimRecord } from '../claims';
import { ArtifactError } from '../errors';
import type { SourceRecord } from '../evidence';
import type {
  Experiment,
  FollowUp,
  InvestigationReportPayload,
  InvestigationSection,
  Observation,
  TimelineEntry,
} from './investigation-report';
import {
  investigationReportArtifactType,
  parseInvestigationReportPayload,
} from './investigation-report';

function fixturePayload(): InvestigationReportPayload {
  return structuredClone(
    investigationReportArtifactType.fixtures[0],
  ) as InvestigationReportPayload;
}

function claim(overrides: Partial<ClaimRecord> = {}): ClaimRecord {
  return {
    id: 'rename-window',
    kind: 'hypothesis',
    statement: 'An interruption between the renames leaves a sidecar alone.',
    confidence: 'high',
    status: 'confirmed',
    evidence: [
      { kind: 'file', ref: 'src/domain/sidecar.ts' },
      { kind: 'command', ref: 'pnpm test' },
    ],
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

function timelineEntry(overrides: Partial<TimelineEntry> = {}): TimelineEntry {
  return {
    at: '2026-12-10T09:00:00.000Z',
    phase: 'detection',
    title: 'Validation fails on a published preview',
    detail: 'The validator reported a mismatching digest.',
    ...overrides,
  };
}

function observation(overrides: Partial<Observation> = {}): Observation {
  return {
    id: 'rename-order',
    summary: 'The sidecar is renamed before the output.',
    evidence: [{ kind: 'file', ref: 'src/domain/sidecar.ts' }],
    ...overrides,
  };
}

function experiment(overrides: Partial<Experiment> = {}): Experiment {
  return {
    id: 'inject-rename-failure',
    hypothesisId: 'rename-window',
    question: 'Does renaming the output first keep the pair consistent?',
    method: 'Failure injection around the rename step.',
    outcome: 'confirmed',
    evidence: [{ kind: 'command', ref: 'pnpm test' }],
    ...overrides,
  };
}

function followUp(overrides: Partial<FollowUp> = {}): FollowUp {
  return {
    id: 'publish-order-test',
    action: 'Keep a regression test asserting the rename order.',
    status: 'done',
    ...overrides,
  };
}

function section(
  overrides: Partial<InvestigationSection> = {},
): InvestigationSection {
  return {
    id: 'method',
    title: 'Method',
    paragraphs: ['Paragraph.'],
    ...overrides,
  };
}

function investigationReport(
  overrides: Partial<InvestigationReportPayload> = {},
): InvestigationReportPayload {
  return {
    title: 'Sidecar mismatch in artifact publication',
    summary: 'An interrupted build published a mismatching sidecar.',
    problem: { impact: 'Consumers read a sidecar that did not match.' },
    timeline: [timelineEntry()],
    observations: [observation()],
    experiments: [experiment()],
    sources: [source()],
    claims: [claim()],
    rootCause: {
      claimId: 'rename-window',
      narrative: 'The renames are ordered so an interruption splits the pair.',
    },
    resolution: {
      summary: 'The output is renamed before the sidecar.',
      status: 'resolved',
      evidence: [{ kind: 'file', ref: 'src/domain/sidecar.ts' }],
    },
    followUps: [followUp()],
    limitations: ['The failure injection ran locally.'],
    sections: [section()],
    ...overrides,
  };
}

function rejectsWithSchemaError(value: unknown, pattern: RegExp): void {
  expect(() => parseInvestigationReportPayload(value)).toThrow(
    new RegExp(
      `investigation-report payload does not match its schema[^]*${pattern.source}`,
      'u',
    ),
  );
}

describe('investigation report payload schema', () => {
  it('accepts the shipped fixture payload', () => {
    expect(() =>
      parseInvestigationReportPayload(fixturePayload()),
    ).not.toThrow();
  });

  it('rejects payloads missing required top-level fields', () => {
    rejectsWithSchemaError(
      investigationReport({ rootCause: undefined }),
      /must have required property 'rootCause'/u,
    );
  });

  it('rejects problem statements without impact and unknown fields', () => {
    rejectsWithSchemaError(
      investigationReport({ problem: {} as never }),
      /problem/u,
    );
    rejectsWithSchemaError(
      investigationReport({
        problem: { impact: 'Broken output.', fix: 'nope' } as never,
      }),
      /additional propert/u,
    );
  });

  it('rejects timeline entries that omit required fields or carry unknown values', () => {
    rejectsWithSchemaError(
      investigationReport({
        timeline: [timelineEntry({ phase: undefined as never })],
      }),
      /timeline\/0/u,
    );
    rejectsWithSchemaError(
      investigationReport({
        timeline: [timelineEntry({ phase: 'chaos' as never })],
      }),
      /phase/u,
    );
    rejectsWithSchemaError(investigationReport({ timeline: [] }), /timeline/u);
  });

  it('rejects observations without summary or evidence', () => {
    rejectsWithSchemaError(
      investigationReport({ observations: [observation({ evidence: [] })] }),
      /observations\/0\/evidence/u,
    );
  });

  it('rejects experiments with unknown outcomes', () => {
    rejectsWithSchemaError(
      investigationReport({
        experiments: [experiment({ outcome: 'vibed' as never })],
      }),
      /outcome/u,
    );
  });

  it('rejects root causes without claimId or narrative', () => {
    rejectsWithSchemaError(
      investigationReport({
        rootCause: { claimId: 'rename-window' } as never,
      }),
      /narrative/u,
    );
  });

  it('rejects resolutions without status and evidence', () => {
    const base = investigationReport();
    rejectsWithSchemaError(
      investigationReport({
        resolution: { ...base.resolution, status: 'ignored' as never },
      }),
      /resolution/u,
    );
    rejectsWithSchemaError(
      investigationReport({
        resolution: { ...base.resolution, evidence: [] },
      }),
      /resolution\/evidence/u,
    );
  });

  it('rejects follow-ups with unknown statuses', () => {
    rejectsWithSchemaError(
      investigationReport({
        followUps: [followUp({ status: 'forgotten' as never })],
      }),
      /followUps\/0\/status/u,
    );
    rejectsWithSchemaError(
      investigationReport({ followUps: [] }),
      /followUps/u,
    );
  });

  it('rejects empty limitations and sections with no paragraphs', () => {
    rejectsWithSchemaError(
      investigationReport({ limitations: [] }),
      /limitations/u,
    );
    rejectsWithSchemaError(
      investigationReport({ sections: [section({ paragraphs: [] })] }),
      /paragraphs/u,
    );
  });
});

describe('investigation report artifact type registration data', () => {
  it('declares payload schema version 1 with content checks', () => {
    expect(investigationReportArtifactType.typeId).toBe('investigation-report');
    expect(investigationReportArtifactType.payloadSchemaVersion).toBe(1);
    expect(
      investigationReportArtifactType.contentChecks?.map((check) => check.id),
    ).toEqual([
      'claim-graph',
      'claim-evidence-resolution',
      'source-registry',
      'citation-reachability',
      'experiment-integrity',
      'root-cause',
      'timeline-order',
    ]);
  });

  it('ships a fixture payload that passes its own schema', () => {
    expect(() =>
      parseInvestigationReportPayload(
        investigationReportArtifactType.fixtures[0],
      ),
    ).not.toThrow();
  });

  it('rejects schema violations through the parser', () => {
    const payload = investigationReport({
      claims: [claim({ status: 'rumoured' as never })],
    });
    expect(() => parseInvestigationReportPayload(payload)).toThrow(
      ArtifactError,
    );
  });
});
