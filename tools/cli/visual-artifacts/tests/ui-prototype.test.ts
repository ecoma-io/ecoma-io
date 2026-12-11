import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  uiPrototypeArtifactType,
  type ProtoSpec,
  type UiPrototypePayload,
} from '../src/domain/types/ui-prototype';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const FIXTURE = uiPrototypeArtifactType.fixtures[0] as UiPrototypePayload;
const REFERENCE_CHECK = uiPrototypeArtifactType.contentChecks?.[0];

function livePayload(): UiPrototypePayload {
  const tree: ProtoSpec = {
    component: 'EcomaDialog',
    children: [
      { component: 'EcomaButton', props: { variant: 'default' } },
      { component: 'EcomaInput', props: { size: 'default' } },
    ],
  };
  return {
    title: 'Live prototype fixture',
    mode: 'live',
    startScreen: 'open',
    screens: [
      { id: 'open', title: 'Open dialog', render: { kind: 'live', tree } },
    ],
    transitions: [{ from: 'open', on: 'close', to: 'open' }],
  };
}

describe('ui-prototype component reference check', () => {
  it('accepts the static fixture against the real primitives', async () => {
    const findings = await REFERENCE_CHECK?.check(FIXTURE, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings).toEqual([]);
  }, 60000);

  it('accepts live trees against the real primitives', async () => {
    const findings = await REFERENCE_CHECK?.check(livePayload(), {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings).toEqual([]);
  }, 60000);

  it('reports an unknown component inside a live tree', async () => {
    const value = livePayload();
    const screens = [
      {
        id: 'open',
        title: 'Open dialog',
        render: {
          kind: 'live' as const,
          tree: { component: 'EcomaMissing' },
        },
      },
    ];
    const findings = await REFERENCE_CHECK?.check(
      { ...value, screens },
      { workspaceRoot: WORKSPACE_ROOT },
    );
    expect(findings?.map((finding) => finding.code)).toEqual([
      'VA-UI-COMPONENT-UNKNOWN',
    ]);
  }, 60000);
});
