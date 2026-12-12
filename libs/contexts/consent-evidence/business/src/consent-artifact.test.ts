import { describe, expect, it } from 'vitest';
import { ConsentArtifact } from './consent-artifact.ts';

const occurredAt = new Date('2026-12-12T10:00:00.000Z');
const appendedAt = new Date('2026-12-12T10:00:01.000Z');

function appendInput(
  overrides: Partial<Parameters<typeof ConsentArtifact.append>[0]> = {},
): Parameters<typeof ConsentArtifact.append>[0] {
  return {
    eventId: 'evt-1',
    sourceGrantId: 'grant-1',
    subjectId: 'subject-1',
    action: 'grant',
    policyVersion: '2026-06',
    purpose: 'marketing-email',
    surface: 'web-checkout',
    occurredAt,
    appendedAt,
    ...overrides,
  };
}

describe('ConsentArtifact.append', () => {
  it('mints the artifact id from the consent event and records a machine-readable receipt', () => {
    const result = ConsentArtifact.append(appendInput());

    expect(result).toMatchObject({
      ok: true,
      value: {
        id: 'consent-artifact:evt-1',
        sourceEventId: 'evt-1',
        sourceGrantId: 'grant-1',
        subjectId: 'subject-1',
        action: 'grant',
        policyVersion: '2026-06',
        purpose: 'marketing-email',
        surface: 'web-checkout',
      },
    });
    const artifact = result.ok ? result.value : undefined;
    expect(artifact?.version).toBe(1);
    const events = artifact?.peekDomainEvents() ?? [];
    expect(events).toHaveLength(1);
    expect(events[0]?.name).toBe(
      'consent-evidence:domain-event:consent-artifact-appended',
    );
    expect(events[0]?.payload).toEqual({
      artifactId: 'consent-artifact:evt-1',
      sourceGrantId: 'grant-1',
      subjectId: 'subject-1',
      action: 'grant',
      policyVersion: '2026-06',
      purpose: 'marketing-email',
      surface: 'web-checkout',
      occurredAt: '2026-12-12T10:00:00.000Z',
    });
    expect(events[0]?.eventId).toBe('evt-1');
  });

  it('accepts every consent action the evidence term defines', () => {
    for (const action of ['grant', 'withdraw', 're-consent'] as const) {
      const result = ConsentArtifact.append(appendInput({ action }));

      expect(result).toMatchObject({ ok: true, value: { action } });
    }
  });

  it('rejects an action outside the consent evidence vocabulary', () => {
    const result = ConsentArtifact.append(
      appendInput({ action: 'opt-out' as 'grant' }),
    );

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-action' },
    });
  });

  it('rejects an empty subject or source grant id', () => {
    expect(
      ConsentArtifact.append(appendInput({ subjectId: '  ' })),
    ).toMatchObject({ ok: false, error: { code: 'evidence.invalid-subject' } });
    expect(
      ConsentArtifact.append(appendInput({ sourceGrantId: ' ' })),
    ).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-source-grant' },
    });
  });

  it('rejects an empty consent event id', () => {
    expect(ConsentArtifact.append(appendInput({ eventId: ' ' }))).toMatchObject(
      { ok: false, error: { code: 'evidence.invalid-source-event' } },
    );
  });

  it('rejects blank policy version, purpose or surface', () => {
    expect(
      ConsentArtifact.append(appendInput({ policyVersion: ' ' })),
    ).toMatchObject({
      ok: false,
      error: { code: 'evidence.invalid-policy-version' },
    });
    expect(
      ConsentArtifact.append(appendInput({ purpose: '  ' })),
    ).toMatchObject({ ok: false, error: { code: 'evidence.invalid-purpose' } });
    expect(ConsentArtifact.append(appendInput({ surface: ' ' }))).toMatchObject(
      { ok: false, error: { code: 'evidence.invalid-surface' } },
    );
  });
});

function appendedArtifact(): ConsentArtifact {
  const result = ConsentArtifact.append(appendInput());
  if (!result.ok) {
    throw new Error('fixture append failed');
  }
  return result.value;
}

describe('ConsentArtifact immutability', () => {
  it('exposes no instance mutation method beyond the static append factory', () => {
    const artifact = appendedArtifact();

    const methods = new Set<string>();
    let prototype: object | null = Object.getPrototypeOf(artifact) as
      object | null;
    while (prototype && prototype !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(prototype)) {
        if (name !== 'constructor') {
          methods.add(name);
        }
      }
      prototype = Object.getPrototypeOf(prototype) as object | null;
    }
    expect([...methods]).toEqual(
      expect.arrayContaining([
        'toState',
        'peekDomainEvents',
        'pullDomainEvents',
      ]),
    );
    expect(methods).not.toContain('reconstitute');
    expect(methods).not.toContain('append');
  });

  it('reconstitutes the same evidence from persisted state', () => {
    const artifact = appendedArtifact();
    const state = artifact.toState();

    const restored = ConsentArtifact.reconstitute(state, artifact.version);

    expect(restored.toState()).toEqual(state);
    expect(restored.version).toBe(artifact.version);
  });
});
