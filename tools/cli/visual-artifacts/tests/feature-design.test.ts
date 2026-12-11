import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  featureDesignArtifactType,
  type DesignScreen,
  type FeatureDesignPayload,
} from '../src/domain/types/feature-design';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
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
