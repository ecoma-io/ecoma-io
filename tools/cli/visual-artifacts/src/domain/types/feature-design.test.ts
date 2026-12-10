import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  featureDesignArtifactType,
  featureDesignReferences,
  parseFeatureDesignPayload,
  type DesignScreen,
  type FeatureDesignPayload,
} from './feature-design';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');
const FIXTURE = featureDesignArtifactType.fixtures[0] as FeatureDesignPayload;
const REFERENCE_CHECK = featureDesignArtifactType.contentChecks?.[0];

function payloadWith(
  overrides: Partial<FeatureDesignPayload>,
): FeatureDesignPayload {
  return { ...FIXTURE, ...overrides };
}

function screensWith(overrides: Partial<DesignScreen>): FeatureDesignPayload {
  const screens = [...FIXTURE.screens];
  const first = screens[0] as DesignScreen;
  screens[0] = { ...first, ...overrides };
  return payloadWith({ screens });
}

describe('feature-design payload schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(parseFeatureDesignPayload(FIXTURE)).toEqual(FIXTURE);
  });

  it('rejects an empty screen list', () => {
    expect(() =>
      parseFeatureDesignPayload(payloadWith({ screens: [] })),
    ).toThrow(/fewer than 1/u);
  });

  it('rejects a node component name outside PascalCase', () => {
    const value = screensWith({
      nodes: [{ component: 'ecoma-input' }],
    });
    expect(() => parseFeatureDesignPayload(value)).toThrow(/pattern/u);
  });

  it('rejects a duplicate screen id', () => {
    const first = FIXTURE.screens[0] as DesignScreen;
    const second = FIXTURE.screens[1] as DesignScreen;
    expect(() =>
      parseFeatureDesignPayload(
        payloadWith({ screens: [first, { ...second, id: first.id }] }),
      ),
    ).toThrow(/appears more than once/u);
  });

  it('rejects a transition pointing at an unknown screen', () => {
    const value = screensWith({
      transitions: [{ on: 'sent', to: 'missing-screen' }],
    });
    expect(() => parseFeatureDesignPayload(value)).toThrow(
      /references screen "missing-screen" which does not exist/u,
    );
  });

  it('rejects a duplicate annotation id inside one screen', () => {
    const value = screensWith({
      nodes: [
        {
          component: 'EcomaInput',
          annotations: [
            { id: 'shared', text: 'first' },
            { id: 'shared', text: 'second' },
          ],
        },
      ],
    });
    expect(() => parseFeatureDesignPayload(value)).toThrow(/annotation id/u);
  });
});

describe('feature-design reference collection', () => {
  it('flattens node and state references with json paths', () => {
    const references = featureDesignReferences(FIXTURE);
    expect(references.map((reference) => reference.path)).toEqual([
      'screens/0/nodes/0',
      'screens/0/nodes/0/states/0',
      'screens/0/nodes/1',
      'screens/1/nodes/0',
    ]);
    expect(references[0]).toMatchObject({
      component: 'EcomaInput',
      props: { size: 'default' },
    });
  });
});

describe('feature-design component reference check', () => {
  it('compiles the referenced primitives and accepts declared props', async () => {
    const findings = await REFERENCE_CHECK?.check(FIXTURE, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings).toEqual([]);
  }, 60000);

  it('reports a component that is not declared under libs/ui', async () => {
    const value = screensWith({ nodes: [{ component: 'EcomaMissing' }] });
    const findings = await REFERENCE_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      'VA-UI-COMPONENT-UNKNOWN',
    ]);
  }, 60000);

  it('reports a prop the component does not declare', async () => {
    const value = screensWith({
      nodes: [{ component: 'EcomaButton', props: { variantness: 'lg' } }],
    });
    const findings = await REFERENCE_CHECK?.check(value, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings?.map((finding) => finding.code)).toEqual([
      'VA-UI-COMPONENT-PROP-UNKNOWN',
    ]);
  }, 60000);
});
