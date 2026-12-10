import type { SchemaObject } from 'ajv/dist/types';

import { checkComponentReferences } from '../component-compiler';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import {
  COMPONENT_NAME_PATTERN,
  DESIGN_NODE_SCHEMA,
  ID_PATTERN,
  SCALAR_VALUE_SCHEMA,
  type DesignNode,
} from './feature-design';
import type { ArtifactTypeEntry, ContentCheck } from '../types';

export type UiPrototypeMode = 'static' | 'live';

export interface ProtoSpec {
  readonly component: string;
  readonly props?: Record<string, string | number | boolean>;
  readonly slots?: Record<string, string>;
  readonly children?: readonly ProtoSpec[];
}

export type ProtoRender =
  | { readonly kind: 'static'; readonly nodes: readonly DesignNode[] }
  | { readonly kind: 'live'; readonly tree: ProtoSpec };

export interface ProtoScreen {
  readonly id: string;
  readonly title: string;
  readonly render: ProtoRender;
}

export interface ProtoTransition {
  readonly from: string;
  readonly on: string;
  readonly to: string;
}

export interface UiPrototypePayload {
  readonly title: string;
  readonly lang?: string;
  readonly mode: UiPrototypeMode;
  readonly startScreen: string;
  readonly screens: readonly ProtoScreen[];
  readonly transitions?: readonly ProtoTransition[];
}

const PROPS_SCHEMA: SchemaObject = {
  type: 'object',
  additionalProperties: SCALAR_VALUE_SCHEMA,
};

const SLOTS_SCHEMA: SchemaObject = {
  type: 'object',
  additionalProperties: { type: 'string', maxLength: 4000 },
};

const PROTO_SPEC_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    component: {
      type: 'string',
      pattern: COMPONENT_NAME_PATTERN,
      maxLength: 80,
    },
    props: PROPS_SCHEMA,
    slots: SLOTS_SCHEMA,
    children: { type: 'array', items: { $ref: '#/$defs/protoSpec' } },
  },
  required: ['component'],
  additionalProperties: false,
};

const RENDER_SCHEMA: SchemaObject = {
  type: 'object',
  oneOf: [
    {
      properties: {
        kind: { const: 'static' },
        nodes: { type: 'array', minItems: 1, items: DESIGN_NODE_SCHEMA },
      },
      required: ['kind', 'nodes'],
      additionalProperties: false,
    },
    {
      properties: {
        kind: { const: 'live' },
        tree: { $ref: '#/$defs/protoSpec' },
      },
      required: ['kind', 'tree'],
      additionalProperties: false,
    },
  ],
};

const SCREEN_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    render: RENDER_SCHEMA,
  },
  required: ['id', 'title', 'render'],
  additionalProperties: false,
};

const TRANSITION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    from: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
    on: { type: 'string', minLength: 1, maxLength: 120 },
    to: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
  },
  required: ['from', 'on', 'to'],
  additionalProperties: false,
};

export const UI_PROTOTYPE_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $defs: { protoSpec: PROTO_SPEC_SCHEMA },
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    lang: {
      type: 'string',
      pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$',
      maxLength: 35,
    },
    mode: { type: 'string', enum: ['static', 'live'] },
    startScreen: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
    screens: { type: 'array', minItems: 1, items: SCREEN_SCHEMA },
    transitions: { type: 'array', items: TRANSITION_SCHEMA },
  },
  required: ['title', 'mode', 'startScreen', 'screens'],
  additionalProperties: false,
};

const validateUiPrototypePayload = ajv.compile<UiPrototypePayload>(
  UI_PROTOTYPE_PAYLOAD_SCHEMA,
);

function validateScreenReferences(payload: UiPrototypePayload): void {
  const screenIds = new Set<string>();
  for (const [index, screen] of payload.screens.entries()) {
    if (screenIds.has(screen.id)) {
      throw new ArtifactError(
        `screens/${index}/id screen id "${screen.id}" appears more than once`,
      );
    }
    screenIds.add(screen.id);
    const expected = payload.mode === 'live' ? 'live' : 'static';
    if (screen.render.kind !== expected) {
      throw new ArtifactError(
        `screens/${index}/render mode "${payload.mode}" requires render.kind "${expected}"`,
      );
    }
  }
  if (!screenIds.has(payload.startScreen)) {
    throw new ArtifactError(
      `startScreen references screen "${payload.startScreen}" which does not exist`,
    );
  }
  for (const [index, transition] of (payload.transitions ?? []).entries()) {
    if (!screenIds.has(transition.from)) {
      throw new ArtifactError(
        `transitions/${index}/from references screen "${transition.from}" which does not exist`,
      );
    }
    if (!screenIds.has(transition.to)) {
      throw new ArtifactError(
        `transitions/${index}/to references screen "${transition.to}" which does not exist`,
      );
    }
  }
}

export function parseUiPrototypePayload(value: unknown): UiPrototypePayload {
  if (!validateUiPrototypePayload(value)) {
    throw new ArtifactError(
      `ui-prototype payload does not match its schema: ${formatAjvErrors(validateUiPrototypePayload.errors)}`,
    );
  }
  validateScreenReferences(value);
  return value;
}

export function protoSpecReferences(
  tree: ProtoSpec,
): { component: string; props?: Record<string, unknown> }[] {
  const references: {
    component: string;
    props?: Record<string, unknown>;
  }[] = [{ component: tree.component, props: tree.props }];
  for (const child of tree.children ?? []) {
    references.push(...protoSpecReferences(child));
  }
  return references;
}

function prototypeReferences(payload: UiPrototypePayload): {
  path: string;
  component: string;
  props?: Record<string, unknown>;
}[] {
  const references: {
    path: string;
    component: string;
    props?: Record<string, unknown>;
  }[] = [];
  for (const [screenIndex, screen] of payload.screens.entries()) {
    const base = `screens/${screenIndex}/render`;
    if (screen.render.kind === 'static') {
      for (const [nodeIndex, node] of screen.render.nodes.entries()) {
        references.push({
          path: `${base}/nodes/${nodeIndex}`,
          component: node.component,
          props: node.props,
        });
        for (const [stateIndex, state] of (node.states ?? []).entries()) {
          references.push({
            path: `${base}/nodes/${nodeIndex}/states/${stateIndex}`,
            component: node.component,
            props: state.props,
          });
        }
      }
    } else {
      for (const [specIndex, reference] of protoSpecReferences(
        screen.render.tree,
      ).entries()) {
        references.push({
          path: `${base}/tree/${specIndex}`,
          component: reference.component,
          props: reference.props,
        });
      }
    }
  }
  return references;
}

const componentReferenceCheck: ContentCheck = {
  id: 'ui-prototype-component-references',
  check: (payload, context) =>
    checkComponentReferences(
      context.workspaceRoot,
      prototypeReferences(payload as UiPrototypePayload),
    ),
};

function uiPrototypeFixture(): UiPrototypePayload {
  return {
    title: 'Invite flow prototype fixture',
    lang: 'en',
    mode: 'static',
    startScreen: 'invite',
    screens: [
      {
        id: 'invite',
        title: 'Invite a teammate',
        render: {
          kind: 'static',
          nodes: [
            {
              component: 'EcomaInput',
              props: { size: 'default' },
              label: 'Teammate email',
            },
            {
              component: 'EcomaButton',
              props: { variant: 'default', size: 'default' },
              slots: { default: 'Send invite' },
            },
          ],
        },
      },
      {
        id: 'done',
        title: 'Invite queued',
        render: {
          kind: 'static',
          nodes: [
            {
              component: 'EcomaBadge',
              props: { variant: 'secondary' },
              slots: { default: 'Queued' },
            },
          ],
        },
      },
    ],
    transitions: [{ from: 'invite', on: 'send', to: 'done' }],
  };
}

export const uiPrototypeArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'ui-prototype',
  payloadSchema: UI_PROTOTYPE_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  contentChecks: [componentReferenceCheck],
  fixtures: [uiPrototypeFixture()],
});
