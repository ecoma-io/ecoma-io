import { semanticIdKinds } from '@workspace/business-primitives';
import {
  artifactKinds,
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

describe('artifactKinds', () => {
  it('reuses the single semantic id kind list owned by domain-model', () => {
    expect(artifactKinds).toBe(semanticIdKinds);
    expect(artifactKinds).toContain('verification');
    expect(artifactKinds).toContain('bounded-context');
  });
});

describe('validateArtifactSemantics', () => {
  it('accepts a coherent artifact', () => {
    expect(validateArtifactSemantics(artifact())).toEqual([]);
  });

  it('accepts relations carrying their own provenance', () => {
    expect(
      validateArtifactSemantics(
        artifact({
          relations: [
            {
              type: 'contains',
              target: 'identity:invariant:otp-single-use',
              provenance: {
                origin: 'generated',
                author: 'knowledge-cli',
                recordedAt: '2026-12-10',
              },
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('requires invariant artifacts to declare an invariant spec', () => {
    const missing = artifact({
      id: 'identity:invariant:otp-single-use',
      kind: 'invariant',
    });
    expect(messages(missing)).toContain(
      'Invariant artifacts must declare an invariant spec.',
    );
    const declared = artifact({
      id: 'identity:invariant:otp-single-use',
      kind: 'invariant',
      invariant: {
        statement: 'A consumed challenge can never verify again.',
        scope: 'one otp challenge',
        guarantee: 'transactional',
      },
    });
    expect(messages(declared)).not.toContain(
      'Invariant artifacts must declare an invariant spec.',
    );
  });

  it('requires detection only for eventually consistent invariants', () => {
    expect(
      messages(
        artifact({
          invariant: {
            statement: 'Duplicate enrollments converge away.',
            scope: 'one enrollment family',
            guarantee: 'eventual',
          },
        }),
      ),
    ).toContain(
      'An eventually consistent invariant must declare how violations are detected.',
    );
    expect(
      messages(
        artifact({
          invariant: {
            statement: 'A consumed challenge can never verify again.',
            scope: 'one otp challenge',
            guarantee: 'transactional',
            detection: 'daily audit',
          },
        }),
      ),
    ).toContain(
      'A transactionally enforced invariant must not declare violation detection.',
    );
  });

  it('restricts the invariant spec to invariant artifacts', () => {
    expect(
      messages(
        artifact({
          kind: 'aggregate',
          invariant: {
            statement: 'Misplaced spec.',
            scope: 'one otp challenge',
            guarantee: 'transactional',
          },
        }),
      ),
    ).toContain('Only invariant artifacts may declare an invariant spec.');
  });

  it('requires subdomain artifacts to declare a classification', () => {
    expect(
      messages(
        artifact({
          id: 'identity:subdomain:access',
          kind: 'subdomain',
        }),
      ),
    ).toContain('Subdomain artifacts must declare a classification.');
    expect(
      messages(
        artifact({
          id: 'identity:subdomain:access',
          kind: 'subdomain',
          classification: {
            tier: 'generic',
            evidence: 'OIDC providers substitute this without strategic loss.',
            classifiedAt: '2026-12-10',
          },
        }),
      ),
    ).not.toContain('Subdomain artifacts must declare a classification.');
    expect(
      messages(
        artifact({
          classification: {
            tier: 'core',
            evidence: 'Misplaced classification.',
            classifiedAt: '2026-12-10',
          },
        }),
      ),
    ).toContain('Only subdomain artifacts may declare a classification.');
  });

  it('rejects lifecycle transitions that use undeclared states', () => {
    expect(
      messages(
        artifact({
          lifecycle: {
            states: ['pending', 'verified'],
            transitions: [{ from: 'pending', to: 'consumed' }],
          },
        }),
      ),
    ).toContain(
      'Lifecycle transition "pending" -> "consumed" uses an undeclared state.',
    );
    expect(
      messages(artifact({ lifecycle: { states: ['pending', 'verified'] } })),
    ).not.toContain('undeclared state');
    expect(
      messages(
        artifact({
          kind: 'entity',
          lifecycle: { states: ['draft', 'live'] },
        }),
      ),
    ).toContain('Only aggregate artifacts may declare a lifecycle.');
  });

  it('requires context relationship artifacts to declare a relationship spec', () => {
    expect(
      messages(
        artifact({
          id: 'identity:context-relationship:identity-upstream-of-catalog',
          kind: 'context-relationship',
          context: 'identity',
        }),
      ),
    ).toContain(
      'Context relationship artifacts must declare a relationship spec.',
    );
    expect(
      messages(
        artifact({
          id: 'identity:context-relationship:identity-upstream-of-catalog',
          kind: 'context-relationship',
          context: 'identity',
          relationship: {
            pattern: 'open-host-service',
            contractOwner: 'upstream',
          },
        }),
      ),
    ).not.toContain(
      'Context relationship artifacts must declare a relationship spec.',
    );
    expect(
      messages(
        artifact({
          relationship: { pattern: 'separate-ways' },
        }),
      ),
    ).toContain(
      'Only context relationship artifacts may declare a relationship spec.',
    );
  });

  it('keeps supersededBy consistent with the superseded status', () => {
    expect(messages(artifact({ status: 'superseded' }))).toContain(
      'Superseded artifacts must name their replacing artifact.',
    );
    expect(
      messages(artifact({ supersededBy: 'identity:aggregate:otp-v2' })),
    ).toContain('Only superseded artifacts may name a replacing artifact.');
    expect(
      messages(
        artifact({
          status: 'superseded',
          supersededBy: 'identity:aggregate:otp-challenge',
        }),
      ),
    ).toContain(
      'supersededBy must be the semantic id of a different artifact.',
    );
    expect(
      messages(
        artifact({
          status: 'superseded',
          supersededBy: 'identity:aggregate:otp-v2',
        }),
      ),
    ).not.toContain('Superseded artifacts must name their replacing artifact.');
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
