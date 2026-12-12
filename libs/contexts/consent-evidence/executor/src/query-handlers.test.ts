import { describe, expect, it } from 'vitest';
import { ok } from '@workspace/business-primitives';
import {
  ConsentArtifact,
  type ConsentArtifactRepository,
  type ConsentArtifactState,
} from '@workspace/consent-evidence-business';
import type { SubjectAccessPort, SubjectKeyPort } from './ports.ts';
import {
  createConsentArtifactsBySubjectHandler,
  type QueryHandlerDeps,
} from './query-handlers.ts';

const occurredAt = new Date('2026-12-12T10:00:00.000Z');

function consentRepo(
  states: ConsentArtifactState[],
): ConsentArtifactRepository {
  const records = new Map<string, ConsentArtifactState>();
  for (const state of states) {
    records.set(`consent-artifact:${state.sourceEventId}`, state);
  }
  return {
    bySourceEvent: async (sourceEventId) => {
      const state = records.get(`consent-artifact:${sourceEventId}`);
      return state === undefined
        ? undefined
        : ConsentArtifact.reconstitute(state, 1);
    },
    bySubject: async (subjectId) =>
      [...records.values()]
        .filter((state) => state.subjectId === subjectId)
        .map((state) => ConsentArtifact.reconstitute(state, 1)),
    save: async () => ok(undefined),
    destroyBySubject: async () => ok(undefined),
  };
}

function access(cleared: boolean): SubjectAccessPort {
  return {
    canAccess: async () => cleared,
  };
}

function subjectKeys(shredded: ReadonlySet<string>): SubjectKeyPort {
  return {
    shred: async () => undefined,
    isShredded: async (subjectId) => shredded.has(subjectId),
  };
}

function state(
  overrides: Partial<ConsentArtifactState> = {},
): ConsentArtifactState {
  return {
    sourceEventId: 'grant-evt-1',
    sourceGrantId: 'grant-1',
    subjectId: 'subject-1',
    action: 'grant',
    policyVersion: '2026-06',
    purpose: 'marketing-email',
    surface: 'web-checkout',
    occurredAt: occurredAt.toISOString(),
    appendedAt: occurredAt.toISOString(),
    ...overrides,
  };
}

describe('consent-artifacts-by-subject handler', () => {
  function deps(
    repo: ConsentArtifactRepository,
    subjectAccess: SubjectAccessPort,
    keys: SubjectKeyPort,
  ): QueryHandlerDeps {
    return { consentArtifacts: repo, subjectAccess, subjectKeys: keys };
  }

  it('returns machine-readable receipts for a subject', async () => {
    const handler = createConsentArtifactsBySubjectHandler(
      deps(
        consentRepo([
          state(),
          state({ sourceEventId: 'withdraw-evt-1', action: 'withdraw' }),
        ]),
        access(true),
        subjectKeys(new Set()),
      ),
    );

    const result = await handler.handle({
      kind: 'query',
      name: 'consent-artifacts-by-subject',
      actorId: 'subject-1',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: true,
      value: {
        subjectId: 'subject-1',
        artifacts: [
          {
            artifactId: 'consent-artifact:grant-evt-1',
            action: 'grant',
            policyVersion: '2026-06',
            purpose: 'marketing-email',
            surface: 'web-checkout',
            occurredAt: '2026-12-12T10:00:00.000Z',
          },
          {
            artifactId: 'consent-artifact:withdraw-evt-1',
            action: 'withdraw',
          },
        ],
      },
    });
  });

  it('denies a reader without subject access', async () => {
    const handler = createConsentArtifactsBySubjectHandler(
      deps(consentRepo([state()]), access(false), subjectKeys(new Set())),
    );

    const result = await handler.handle({
      kind: 'query',
      name: 'consent-artifacts-by-subject',
      actorId: 'marketer-1',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'boundary.subject-access-denied' },
    });
  });

  it('returns an empty statement for a shredded subject', async () => {
    const handler = createConsentArtifactsBySubjectHandler(
      deps(
        consentRepo([state()]),
        access(true),
        subjectKeys(new Set(['subject-1'])),
      ),
    );

    const result = await handler.handle({
      kind: 'query',
      name: 'consent-artifacts-by-subject',
      actorId: 'compliance-1',
      subjectId: 'subject-1',
    });

    expect(result).toMatchObject({
      ok: true,
      value: { subjectId: 'subject-1', artifacts: [] },
    });
  });
});
