import type { KnowledgeArtifact } from './artifact.ts';
import { analyzeImpact, buildGraph, validateGraphSemantics } from './graph.ts';
import { describe, expect, it } from 'vitest';

function artifact(
  id: string,
  kind: KnowledgeArtifact['kind'],
  options: {
    context?: string;
    relations?: KnowledgeArtifact['relations'];
    paths?: readonly string[];
    status?: KnowledgeArtifact['status'];
    supersededBy?: string;
    assumption?: KnowledgeArtifact['assumption'];
    classification?: KnowledgeArtifact['classification'];
  } = {},
): KnowledgeArtifact {
  return {
    id,
    kind,
    title: id,
    context: options.context ?? 'identity',
    status: options.status ?? 'approved',
    summary: `${id} summary`,
    relations: options.relations ?? [],
    sourceMappings: (options.paths ?? []).map((path, index) => ({
      role: `role-${index}`,
      path,
      symbol: 'Symbol',
    })),
    ...(options.assumption === undefined
      ? {}
      : { assumption: options.assumption }),
    ...(options.classification === undefined
      ? {}
      : { classification: options.classification }),
    ...(options.supersededBy === undefined
      ? {}
      : { supersededBy: options.supersededBy }),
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

  it('does not demand reverification of a superseded verification', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate', {
        paths: ['contexts/identity/business/src/otp-challenge.ts'],
      }),
      artifact('identity:verification:otp-challenge-spec', 'verification', {
        status: 'superseded',
        supersededBy: 'identity:verification:otp-challenge-spec-v2',
        relations: [
          { type: 'verifies', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
    ]);
    const report = analyzeImpact(graph, [
      'contexts/identity/business/src/otp-challenge.ts',
    ]);

    expect(report.mustReverify).toEqual([]);
    expect(report.outcomes['identity:verification:otp-challenge-spec']).toBe(
      'affected',
    );
  });

  it('fails closed on unknown paths instead of reporting no impact', () => {
    const report = analyzeImpact(scenario(), ['contexts/identity/unknown.ts']);

    expect(report.affected).toEqual([]);
    expect(report.unknown).toEqual(['contexts/identity/unknown.ts']);
  });

  it('annotates affected artifacts with the tier of their realizing subdomain', () => {
    const graph = buildGraph([
      artifact('ecoma:subdomain:gpu', 'subdomain', {
        context: 'ecoma',
        classification: {
          tier: 'core',
          evidence: 'differentiation evidence',
          classifiedAt: '2026-12-11',
        },
      }),
      artifact(
        'compute-supply:bounded-context:compute-supply',
        'bounded-context',
        {
          context: 'compute-supply',
          relations: [{ type: 'implements', target: 'ecoma:subdomain:gpu' }],
          paths: ['apps/api/src/compute-supply/module.ts'],
        },
      ),
      artifact('compute-supply:invariant:conservation', 'invariant', {
        context: 'compute-supply',
        relations: [
          {
            type: 'documents',
            target: 'compute-supply:bounded-context:compute-supply',
          },
        ],
      }),
    ]);

    const report = analyzeImpact(graph, [
      'apps/api/src/compute-supply/module.ts',
    ]);

    expect(report.tiers).toEqual({
      'compute-supply:bounded-context:compute-supply': 'core',
      'compute-supply:invariant:conservation': 'core',
    });
  });

  it('annotates a changed subdomain with its own tier and omits contexts without one', () => {
    const graph = buildGraph([
      artifact('ecoma:subdomain:gpu', 'subdomain', {
        context: 'ecoma',
        classification: {
          tier: 'supporting',
          evidence: 'volatility evidence',
          classifiedAt: '2026-12-11',
        },
        paths: ['docs/gpu-classification.md'],
      }),
      artifact('identity:invariant:single-use', 'invariant', {
        paths: ['contexts/identity/business/src/otp-challenge.ts'],
      }),
    ]);

    const report = analyzeImpact(graph, [
      'docs/gpu-classification.md',
      'contexts/identity/business/src/otp-challenge.ts',
    ]);

    expect(report.tiers).toEqual({ 'ecoma:subdomain:gpu': 'supporting' });
  });

  it('prefers the core tier when a context implements subdomains of several tiers', () => {
    const graph = buildGraph([
      artifact('ecoma:subdomain:gpu', 'subdomain', {
        context: 'ecoma',
        classification: {
          tier: 'core',
          evidence: 'differentiation evidence',
          classifiedAt: '2026-12-11',
        },
      }),
      artifact('ecoma:subdomain:archive', 'subdomain', {
        context: 'ecoma',
        classification: {
          tier: 'generic',
          evidence: 'substitutability evidence',
          classifiedAt: '2026-12-11',
        },
      }),
      artifact(
        'compute-supply:bounded-context:compute-supply',
        'bounded-context',
        {
          context: 'compute-supply',
          relations: [
            { type: 'implements', target: 'ecoma:subdomain:gpu' },
            { type: 'implements', target: 'ecoma:subdomain:archive' },
          ],
        },
      ),
      artifact('compute-supply:aggregate:ledger', 'aggregate', {
        context: 'compute-supply',
        paths: ['contexts/compute-supply/business/src/ledger.ts'],
      }),
    ]);

    const report = analyzeImpact(graph, [
      'contexts/compute-supply/business/src/ledger.ts',
    ]);

    expect(report.tiers).toEqual({
      'compute-supply:aggregate:ledger': 'core',
    });
  });
});

describe('validateGraphSemantics', () => {
  it('restricts verifies to verification artifacts', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate', {
        relations: [
          { type: 'verifies', target: 'identity:invariant:single-use' },
        ],
      }),
      artifact('identity:invariant:single-use', 'invariant'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'identity:aggregate:otp-challenge',
        path: 'relations',
        message:
          'Only verification artifacts may use "verifies" ("identity:aggregate:otp-challenge" is aggregate).',
      },
    ]);
  });

  it('restricts upstream-of to bounded context pairs', () => {
    const graph = buildGraph([
      artifact('identity:bounded-context:access', 'bounded-context', {
        relations: [
          {
            type: 'upstream-of',
            target: 'identity:aggregate:otp-challenge',
          },
        ],
      }),
      artifact('identity:aggregate:otp-challenge', 'aggregate'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'identity:bounded-context:access',
        path: 'relations',
        message:
          '"upstream-of" must connect two bounded contexts ("identity:bounded-context:access" -> "identity:aggregate:otp-challenge").',
      },
    ]);
  });

  it('restricts reshapes to pivotal events pointing at bounded contexts', () => {
    const graph = buildGraph([
      artifact('ecoma:pivotal-event:gpu-supply-added', 'pivotal-event', {
        context: 'ecoma',
        relations: [
          { type: 'reshapes', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
      artifact('identity:aggregate:otp-challenge', 'aggregate'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'ecoma:pivotal-event:gpu-supply-added',
        path: 'relations',
        message:
          '"reshapes" must run from a pivotal event to a bounded context ("ecoma:pivotal-event:gpu-supply-added" is pivotal-event, "identity:aggregate:otp-challenge" is aggregate).',
      },
    ]);
  });

  it('accepts pivotal events reshaping bounded contexts', () => {
    const graph = buildGraph([
      artifact('ecoma:pivotal-event:gpu-supply-added', 'pivotal-event', {
        context: 'ecoma',
        relations: [
          {
            type: 'reshapes',
            target: 'compute-supply:bounded-context:compute-supply',
          },
        ],
      }),
      artifact(
        'compute-supply:bounded-context:compute-supply',
        'bounded-context',
      ),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([]);
  });

  it('restricts composes to services pointing at bounded contexts', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          { type: 'composes', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
      artifact('identity:aggregate:otp-challenge', 'aggregate'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'ecoma:service:platform-api',
        path: 'relations',
        message:
          '"composes" must run from a service to a bounded context ("ecoma:service:platform-api" is service, "identity:aggregate:otp-challenge" is aggregate).',
      },
    ]);
  });

  it('accepts services composing bounded contexts', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          {
            type: 'composes',
            target: 'balance-management:bounded-context:balance-management',
          },
        ],
      }),
      artifact(
        'balance-management:bounded-context:balance-management',
        'bounded-context',
      ),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([]);
  });

  it('restricts reaches to services pointing at services', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          { type: 'reaches', target: 'identity:bounded-context:identity' },
        ],
      }),
      artifact('identity:bounded-context:identity', 'bounded-context'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'ecoma:service:platform-api',
        path: 'relations',
        message:
          '"reaches" must run from a service to a service ("ecoma:service:platform-api" is service, "identity:bounded-context:identity" is bounded-context).',
      },
    ]);
  });

  it('requires reaches relations to declare their transport', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [{ type: 'reaches', target: 'ecoma:service:worker-api' }],
      }),
      artifact('ecoma:service:worker-api', 'service', { context: 'ecoma' }),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'ecoma:service:platform-api',
        path: 'relations',
        message:
          '"reaches" must declare its transport in "via" ("ecoma:service:platform-api" -> "ecoma:service:worker-api").',
      },
    ]);
  });

  it('accepts services reaching services over declared transports', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          { type: 'reaches', target: 'ecoma:service:worker-api', via: 'http' },
          {
            type: 'reaches',
            target: 'ecoma:service:ledger-api',
            via: 'service-binding',
          },
        ],
      }),
      artifact('ecoma:service:worker-api', 'service', { context: 'ecoma' }),
      artifact('ecoma:service:ledger-api', 'service', { context: 'ecoma' }),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([]);
  });

  it('restricts via to reaches relations', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          {
            type: 'composes',
            target: 'identity:bounded-context:identity',
            via: 'http',
          },
        ],
      }),
      artifact('identity:bounded-context:identity', 'bounded-context'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'ecoma:service:platform-api',
        path: 'relations',
        message:
          '"via" records the transport of a "reaches" relation and belongs on no other relation type ("ecoma:service:platform-api" -> "identity:bounded-context:identity").',
      },
    ]);
  });

  it('restricts requires to services pointing at infrastructure', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          { type: 'requires', target: 'identity:bounded-context:identity' },
        ],
      }),
      artifact('identity:bounded-context:identity', 'bounded-context'),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([
      {
        artifactId: 'ecoma:service:platform-api',
        path: 'relations',
        message:
          '"requires" must run from a service to an infrastructure artifact ("ecoma:service:platform-api" is service, "identity:bounded-context:identity" is bounded-context).',
      },
    ]);
  });

  it('accepts services requiring infrastructure artifacts', () => {
    const graph = buildGraph([
      artifact('ecoma:service:platform-api', 'service', {
        context: 'ecoma',
        relations: [
          {
            type: 'requires',
            target: 'ecoma:infrastructure:postgresql',
          },
        ],
      }),
      artifact('ecoma:infrastructure:postgresql', 'infrastructure', {
        context: 'ecoma',
      }),
    ]);

    expect(validateGraphSemantics(graph)).toEqual([]);
  });

  it('requires replaces edges to stay inside one kind and to be unique', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-v1', 'aggregate', {
        relations: [
          { type: 'replaces', target: 'identity:invariant:otp-v0' },
          { type: 'replaces', target: 'identity:aggregate:otp-v2' },
        ],
      }),
      artifact('identity:aggregate:otp-v2', 'aggregate'),
      artifact('identity:invariant:otp-v0', 'invariant'),
    ]);
    const messages = validateGraphSemantics(graph).map(
      (finding) => finding.message,
    );

    expect(messages).toContain(
      '"replaces" must connect artifacts of the same kind ("identity:aggregate:otp-v1" is aggregate, "identity:invariant:otp-v0" is invariant).',
    );
    expect(messages).toContain(
      '"identity:aggregate:otp-v1" replaces more than one artifact.',
    );
  });

  it('detects cycles in supersession chains', () => {
    const graph = buildGraph([
      artifact('identity:aggregate:otp-v1', 'aggregate', {
        relations: [{ type: 'replaces', target: 'identity:aggregate:otp-v2' }],
      }),
      artifact('identity:aggregate:otp-v2', 'aggregate', {
        relations: [{ type: 'replaces', target: 'identity:aggregate:otp-v1' }],
      }),
    ]);

    expect(
      validateGraphSemantics(graph).map((finding) => finding.message),
    ).toEqual([
      'Supersession chain contains a cycle at "identity:aggregate:otp-v1".',
    ]);
  });

  it('requires supersededBy to point back through a replaces edge', () => {
    const withoutBackEdge = buildGraph([
      artifact('identity:aggregate:otp-v1', 'aggregate', {
        status: 'superseded',
        supersededBy: 'identity:aggregate:otp-v2',
      }),
      artifact('identity:aggregate:otp-v2', 'aggregate'),
    ]);
    expect(
      validateGraphSemantics(withoutBackEdge).map((finding) => finding.message),
    ).toEqual([
      '"identity:aggregate:otp-v2" must replace "identity:aggregate:otp-v1" to be named in supersededBy.',
    ]);

    const missingTarget = buildGraph([
      artifact('identity:aggregate:otp-v1', 'aggregate', {
        status: 'superseded',
        supersededBy: 'identity:aggregate:otp-v9',
      }),
    ]);
    expect(
      validateGraphSemantics(missingTarget).map((finding) => finding.message),
    ).toEqual([
      'supersededBy target "identity:aggregate:otp-v9" does not exist.',
    ]);

    const consistent = buildGraph([
      artifact('identity:aggregate:otp-v1', 'aggregate', {
        status: 'superseded',
        supersededBy: 'identity:aggregate:otp-v2',
      }),
      artifact('identity:aggregate:otp-v2', 'aggregate', {
        relations: [{ type: 'replaces', target: 'identity:aggregate:otp-v1' }],
      }),
    ]);
    expect(validateGraphSemantics(consistent)).toEqual([]);
  });

  it('flags live relations pointing at superseded artifacts', () => {
    const stale = buildGraph([
      artifact('identity:use-case:uc27', 'use-case', {
        relations: [{ type: 'handles', target: 'identity:command:verify-otp' }],
      }),
      artifact('identity:command:verify-otp', 'command', {
        status: 'superseded',
        supersededBy: 'identity:command:verify-otp-v2',
      }),
      artifact('identity:command:verify-otp-v2', 'command', {
        relations: [
          { type: 'replaces', target: 'identity:command:verify-otp' },
        ],
      }),
    ]);
    expect(validateGraphSemantics(stale)).toEqual([
      {
        artifactId: 'identity:use-case:uc27',
        path: 'relations',
        message:
          '"handles" from "identity:use-case:uc27" points at superseded artifact "identity:command:verify-otp" — retarget the successor named by its supersededBy.',
      },
    ]);

    const successor = buildGraph([
      artifact('identity:command:verify-otp', 'command', {
        status: 'superseded',
        supersededBy: 'identity:command:verify-otp-v2',
      }),
      artifact('identity:command:verify-otp-v2', 'command', {
        relations: [
          { type: 'replaces', target: 'identity:command:verify-otp' },
        ],
      }),
    ]);
    expect(validateGraphSemantics(successor)).toEqual([]);

    const deadSource = buildGraph([
      artifact('identity:use-case:uc27', 'use-case', {
        status: 'superseded',
        supersededBy: 'identity:use-case:uc27-v2',
        relations: [{ type: 'handles', target: 'identity:command:verify-otp' }],
      }),
      artifact('identity:use-case:uc27-v2', 'use-case', {
        relations: [{ type: 'replaces', target: 'identity:use-case:uc27' }],
      }),
      artifact('identity:command:verify-otp', 'command', {
        status: 'superseded',
        supersededBy: 'identity:command:verify-otp-v2',
      }),
      artifact('identity:command:verify-otp-v2', 'command', {
        relations: [
          { type: 'replaces', target: 'identity:command:verify-otp' },
        ],
      }),
    ]);
    expect(validateGraphSemantics(deadSource)).toEqual([]);
  });

  it('restricts names edges to terms naming model concepts', () => {
    const valid = buildGraph([
      artifact('identity:term:otp-challenge', 'term', {
        relations: [
          { type: 'names', target: 'identity:aggregate:otp-challenge' },
        ],
      }),
      artifact('identity:aggregate:otp-challenge', 'aggregate'),
    ]);
    expect(validateGraphSemantics(valid)).toEqual([]);

    const nonTerm = buildGraph([
      artifact('identity:aggregate:otp-challenge', 'aggregate', {
        relations: [{ type: 'names', target: 'identity:invariant:single-use' }],
      }),
      artifact('identity:invariant:single-use', 'invariant'),
    ]);
    expect(
      validateGraphSemantics(nonTerm).map((finding) => finding.message),
    ).toEqual([
      'Only term artifacts may use "names" ("identity:aggregate:otp-challenge" is aggregate).',
    ]);

    const nonModelTarget = buildGraph([
      artifact('identity:term:otp-challenge', 'term', {
        relations: [{ type: 'names', target: 'identity:verification:otp' }],
      }),
      artifact('identity:verification:otp', 'verification'),
    ]);
    expect(
      validateGraphSemantics(nonModelTarget).map((finding) => finding.message),
    ).toEqual([
      '"names" must target a model concept, not a verification ("identity:term:otp-challenge" -> "identity:verification:otp").',
    ]);
  });

  it('restricts language alignment edges to cross-context term pairs', () => {
    const sameContext = buildGraph([
      artifact('identity:term:usage', 'term', {
        relations: [
          { type: 'aligns-with', target: 'identity:term:consumption' },
        ],
      }),
      artifact('identity:term:consumption', 'term'),
    ]);
    expect(validateGraphSemantics(sameContext)).toEqual([
      {
        artifactId: 'identity:term:usage',
        path: 'relations',
        message:
          '"aligns-with" records cross-context language alignment; both terms must come from different contexts ("identity:term:usage" -> "identity:term:consumption").',
      },
    ]);

    const crossContext = buildGraph([
      artifact('balance:term:usage', 'term', { context: 'balance' }),
      artifact('identity:term:usage', 'term', {
        relations: [{ type: 'aligns-with', target: 'balance:term:usage' }],
      }),
    ]);
    expect(validateGraphSemantics(crossContext)).toEqual([]);

    const nonTerm = buildGraph([
      artifact('identity:term:usage', 'term', {
        relations: [
          { type: 'distinct-from', target: 'identity:aggregate:usage' },
        ],
      }),
      artifact('identity:aggregate:usage', 'aggregate'),
    ]);
    expect(
      validateGraphSemantics(nonTerm).map((finding) => finding.message),
    ).toEqual([
      '"distinct-from" must connect two term artifacts ("identity:term:usage" -> "identity:aggregate:usage").',
    ]);
  });

  it('requires an assumption resolution target to exist', () => {
    const missing = buildGraph([
      artifact('identity:assumption:sms-demand', 'assumption', {
        assumption: {
          claim: 'Consumers want SMS as a second verification channel.',
          owner: 'john',
          resolvingCheckpoint: 'first consumer interviews',
          resolvedBy: 'identity:term:missing',
        },
      }),
    ]);
    expect(validateGraphSemantics(missing)).toEqual([
      {
        artifactId: 'identity:assumption:sms-demand',
        path: 'assumption.resolvedBy',
        message: 'resolvedBy target "identity:term:missing" does not exist.',
      },
    ]);

    const resolved = buildGraph([
      artifact('identity:assumption:sms-demand', 'assumption', {
        assumption: {
          claim: 'Consumers want SMS as a second verification channel.',
          owner: 'john',
          resolvingCheckpoint: 'first consumer interviews',
          resolvedBy: 'identity:term:sms-channel',
        },
      }),
      artifact('identity:term:sms-channel', 'term'),
    ]);
    expect(validateGraphSemantics(resolved)).toEqual([]);
  });
});
