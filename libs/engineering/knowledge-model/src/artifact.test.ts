import {
  validateArtifactSemantics,
  type KnowledgeArtifact,
} from './artifact.ts';
import { describe, expect, it } from 'vitest';

function artifact(
  overrides: Partial<KnowledgeArtifact> = {},
): KnowledgeArtifact {
  return {
    id: 'identity:aggregate:otp-challenge',
    kind: 'aggregate',
    title: 'OTP Challenge',
    context: 'identity',
    status: 'approved',
    summary: 'Single-use OTP challenge aggregate.',
    relations: [
      { type: 'contains', target: 'identity:invariant:otp-single-use' },
    ],
    sourceMappings: [
      {
        role: 'aggregate-root',
        path: 'contexts/identity/business/src/otp-challenge.ts',
        symbol: 'OtpChallenge',
      },
    ],
    provenance: {
      origin: 'authored',
      author: 'john',
      createdAt: '2026-12-10',
      approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
    },
    ...overrides,
  };
}

function messages(fixture: KnowledgeArtifact): string[] {
  return validateArtifactSemantics(fixture).map((finding) => finding.message);
}

describe('validateArtifactSemantics', () => {
  it('accepts a coherent artifact', () => {
    expect(validateArtifactSemantics(artifact())).toEqual([]);
  });

  it('rejects a non-semantic id', () => {
    expect(messages(artifact({ id: 'otp-challenge' }))).toEqual([
      'Artifact id "otp-challenge" is not a semantic id.',
    ]);
  });

  it('requires the kind to match the id', () => {
    expect(messages(artifact({ kind: 'aggregate' }))).not.toContain(
      'Artifact kind "aggregate" does not match id kind "value-object".',
    );
    expect(
      messages(artifact({ id: 'identity:value-object:otp-challenge' })),
    ).toContain(
      'Artifact kind "aggregate" does not match id kind "value-object".',
    );
  });

  it('requires the context to match the id', () => {
    expect(messages(artifact({ context: 'billing' }))).toContain(
      'Artifact context "billing" does not match id context "identity".',
    );
  });

  it('requires semantic relation targets', () => {
    expect(
      messages(artifact({ relations: [{ type: 'contains', target: 'nope' }] })),
    ).toContain('Every relation target must be a semantic id.');
  });

  it('rejects duplicate source mapping roles', () => {
    const mapping = {
      role: 'aggregate-root',
      path: 'contexts/identity/business/src/otp-challenge.ts',
      symbol: 'OtpChallenge',
    };
    expect(
      messages(artifact({ sourceMappings: [mapping, { ...mapping }] })),
    ).toContain('Source mapping roles must be unique inside one artifact.');
  });

  it('requires approved artifacts to carry approval', () => {
    expect(
      messages(
        artifact({
          provenance: {
            origin: 'authored',
            author: 'john',
            createdAt: '2026-12-10',
            approval: null,
          },
        }),
      ),
    ).toContain('Approved artifacts require an explicit approval record.');
  });

  it('requires verification artifacts to declare a spec', () => {
    expect(
      messages(
        artifact({
          id: 'identity:verification:otp-slice',
          kind: 'verification',
        }),
      ),
    ).toContain('Verification artifacts must declare a verification spec.');
  });

  it('rejects a verification spec on a non-verification artifact', () => {
    expect(
      messages(
        artifact({
          verification: {
            project: 'identity-slice-e2e',
            runner: 'vitest',
            config: 'e2e/identity-slice/vitest.config.mts',
            testNames: ['verifies once and rejects replay'],
          },
        }),
      ),
    ).toContain('Only verification artifacts may declare a verification spec.');
  });

  it('requires verification specs to name tests', () => {
    expect(
      messages(
        artifact({
          id: 'identity:verification:otp-slice',
          kind: 'verification',
          verification: {
            project: 'identity-slice-e2e',
            runner: 'vitest',
            config: 'e2e/identity-slice/vitest.config.mts',
            testNames: [],
          },
        }),
      ),
    ).toContain('A verification spec must name at least one test.');
  });
});
