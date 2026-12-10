import type { KnowledgeArtifact } from './artifact.ts';
import { analyzeImpact, buildGraph } from './graph.ts';
import { describe, expect, it } from 'vitest';

function artifact(
  id: string,
  kind: KnowledgeArtifact['kind'],
  options: {
    context?: string;
    relations?: KnowledgeArtifact['relations'];
    paths?: readonly string[];
  } = {},
): KnowledgeArtifact {
  return {
    id,
    kind,
    title: id,
    context: options.context ?? 'identity',
    status: 'approved',
    summary: `${id} summary`,
    relations: options.relations ?? [],
    sourceMappings: (options.paths ?? []).map((path, index) => ({
      role: `role-${index}`,
      path,
      symbol: 'Symbol',
    })),
    provenance: {
      origin: 'authored',
      author: 'john',
      createdAt: '2026-12-10',
      approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
    },
  };
}

describe('buildGraph', () => {
  it('connects resolved relations and reports unresolved targets', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate', {
        relations: [
          { type: 'contains', target: 'identity:invariant:single-use' },
          { type: 'references', target: 'identity:value-object:missing' },
        ],
      }),
      artifact('identity:invariant:single-use', 'invariant'),
    ]);

    expect(graph.edges).toEqual([
      {
        from: 'identity:aggregate:otp-challenge',
        to: 'identity:invariant:single-use',
        type: 'contains',
      },
    ]);
    expect(graph.unresolved).toEqual([
      {
        from: 'identity:aggregate:otp-challenge',
        target: 'identity:value-object:missing',
        type: 'references',
      },
    ]);
  });

  it('reports duplicate ids', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate'),
      artifact('identity:aggregate:otp-challenge', 'aggregate'),
    ]);

    expect(graph.duplicateIds).toEqual(['identity:aggregate:otp-challenge']);
    expect(graph.artifacts.size).toBe(1);
  });
});

describe('analyzeImpact', () => {
  function scenario() {
    return buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate', {
        paths: ['contexts/identity/business/src/otp-challenge.ts'],
      }),
      artifact('identity:invariant:single-use', 'invariant', {
        relations: [
          { type: 'documents', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
      artifact('identity:command:verify-otp', 'command', {
        relations: [
          { type: 'depends-on', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
      artifact('identity:value-object:email', 'value-object', {
        paths: ['contexts/identity/business/src/email.ts'],
      }),
      artifact('billing:aggregate:invoice', 'aggregate', {
        context: 'billing',
        paths: ['contexts/billing/business/src/invoice.ts'],
      }),
    ]);
  }

  it('propagates impact backwards through relations to invariants', () => {
    const report = analyzeImpact(scenario(), [
      'contexts/identity/business/src/otp-challenge.ts',
    ]);

    expect(report.changed).toEqual([
      'contexts/identity/business/src/otp-challenge.ts',
    ]);
    expect(report.affected).toEqual([
      'identity:aggregate:otp-challenge',
      'identity:command:verify-otp',
      'identity:invariant:single-use',
    ]);
    expect(report.mustReview).toEqual(['identity:invariant:single-use']);
    expect(report.unknown).toEqual([]);
    expect(report.outcomes).toEqual({
      'identity:aggregate:otp-challenge': 'must-update',
      'identity:command:verify-otp': 'affected',
      'identity:invariant:single-use': 'must-review',
      'identity:value-object:email': 'unreviewed',
      'billing:aggregate:invoice': 'unaffected',
    });
  });

  it('lists same-context artifacts outside the closure as unreviewed', () => {
    const report = analyzeImpact(scenario(), [
      'contexts/identity/business/src/otp-challenge.ts',
    ]);

    expect(report.notPropagated).toEqual(['identity:value-object:email']);
    expect(report.unaffected).toEqual(['billing:aggregate:invoice']);
  });

  it('flags reachable verification artifacts for reverification', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate', {
        paths: ['contexts/identity/business/src/otp-challenge.ts'],
      }),
      artifact('identity:verification:otp-challenge-spec', 'verification', {
        relations: [
          { type: 'verifies', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
    ]);
    const report = analyzeImpact(graph, [
      'contexts/identity/business/src/otp-challenge.ts',
    ]);

    expect(report.mustReverify).toEqual([
      'identity:verification:otp-challenge-spec',
    ]);
    expect(report.outcomes['identity:verification:otp-challenge-spec']).toBe(
      'must-reverify',
    );
  });

  it('fails closed on unknown paths instead of reporting no impact', () => {
    const report = analyzeImpact(scenario(), ['contexts/identity/unknown.ts']);

    expect(report.affected).toEqual([]);
    expect(report.unknown).toEqual(['contexts/identity/unknown.ts']);
  });
});
