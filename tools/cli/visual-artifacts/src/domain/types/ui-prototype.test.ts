import { describe, expect, it } from 'vitest';

import {
  parseUiPrototypePayload,
  protoSpecReferences,
  uiPrototypeArtifactType,
  type ProtoSpec,
  type UiPrototypePayload,
} from './ui-prototype';

const FIXTURE = uiPrototypeArtifactType.fixtures[0] as UiPrototypePayload;

function payloadWith(
  overrides: Partial<UiPrototypePayload>,
): UiPrototypePayload {
  return { ...FIXTURE, ...overrides };
}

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

describe('ui-prototype payload schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(parseUiPrototypePayload(FIXTURE)).toEqual(FIXTURE);
  });

  it('accepts a live payload with a nested tree', () => {
    expect(parseUiPrototypePayload(livePayload())).toEqual(livePayload());
  });

  it('rejects a static screen inside a live prototype', () => {
    const value = payloadWith({ mode: 'live' });
    expect(() => parseUiPrototypePayload(value)).toThrow(
      /requires render.kind "live"/u,
    );
  });

  it('rejects a start screen that does not exist', () => {
    expect(() =>
      parseUiPrototypePayload(payloadWith({ startScreen: 'missing' })),
    ).toThrow(/startScreen references screen "missing"/u);
  });

  it('rejects a transition with an unknown target', () => {
    expect(() =>
      parseUiPrototypePayload(
        payloadWith({
          transitions: [{ from: 'invite', on: 'send', to: 'gone' }],
        }),
      ),
    ).toThrow(/transitions\/0\/to references screen "gone"/u);
  });

  it('rejects a live tree component name outside PascalCase', () => {
    const value = livePayload();
    const screens = [
      {
        id: 'open',
        title: 'Open dialog',
        render: { kind: 'live' as const, tree: { component: 'ecoma-dialog' } },
      },
    ];
    expect(() => parseUiPrototypePayload({ ...value, screens })).toThrow(
      /pattern/u,
    );
  });
});

describe('prototype spec reference collection', () => {
  it('walks the tree depth first including the root', () => {
    const references = protoSpecReferences({
      component: 'EcomaDialog',
      children: [
        { component: 'EcomaButton' },
        { component: 'EcomaInput', children: [{ component: 'EcomaBadge' }] },
      ],
    });
    expect(references.map((reference) => reference.component)).toEqual([
      'EcomaDialog',
      'EcomaButton',
      'EcomaInput',
      'EcomaBadge',
    ]);
  });
});
