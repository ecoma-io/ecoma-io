import type { SchemaObject } from 'ajv/dist/types';

import { checkComponentReferences } from '../component-compiler';
import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, ContentCheck } from '../types';

export interface DesignAnnotation {
  readonly id: string;
  readonly text: string;
  readonly target?: string;
}

export interface DesignState {
  readonly label: string;
  readonly props: Record<string, string | number | boolean>;
}

export interface DesignNode {
  readonly component: string;
  readonly props?: Record<string, string | number | boolean>;
  readonly slots?: Record<string, string>;
  readonly label?: string;
  readonly annotations?: readonly DesignAnnotation[];
  readonly states?: readonly DesignState[];
}

export interface DesignTransition {
  readonly on: string;
  readonly to: string;
}

export interface DesignScreen {
  readonly id: string;
  readonly title: string;
  readonly summary?: string;
  readonly nodes: readonly DesignNode[];
  readonly transitions?: readonly DesignTransition[];
}

export interface FeatureDesignPayload {
  readonly title: string;
  readonly lang?: string;
  readonly context?: string;
  readonly screens: readonly DesignScreen[];
}

export const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
export const COMPONENT_NAME_PATTERN = '^[A-Z][A-Za-z0-9]+$';

export const SCALAR_VALUE_SCHEMA: SchemaObject = {
  anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
};

const DESIGN_PROPS_SCHEMA: SchemaObject = {
  type: 'object',
  additionalProperties: SCALAR_VALUE_SCHEMA,
};

const ANNOTATION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
    text: { type: 'string', minLength: 1, maxLength: 600 },
    target: { type: 'string', minLength: 1, maxLength: 120 },
  },
  required: ['id', 'text'],
  additionalProperties: false,
};

const STATE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    label: { type: 'string', minLength: 1, maxLength: 120 },
    props: DESIGN_PROPS_SCHEMA,
  },
  required: ['label', 'props'],
  additionalProperties: false,
};

export const DESIGN_NODE_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    component: {
      type: 'string',
      pattern: COMPONENT_NAME_PATTERN,
      maxLength: 80,
    },
    props: DESIGN_PROPS_SCHEMA,
    slots: {
      type: 'object',
      additionalProperties: { type: 'string', maxLength: 4000 },
    },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    annotations: { type: 'array', items: ANNOTATION_SCHEMA },
    states: { type: 'array', items: STATE_SCHEMA },
  },
  required: ['component'],
  additionalProperties: false,
};

const TRANSITION_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    on: { type: 'string', minLength: 1, maxLength: 200 },
    to: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
  },
  required: ['on', 'to'],
  additionalProperties: false,
};

const SCREEN_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN, maxLength: 60 },
    title: { type: 'string', minLength: 1, maxLength: 200 },
    summary: { type: 'string', minLength: 1, maxLength: 2000 },
    nodes: { type: 'array', minItems: 1, items: DESIGN_NODE_SCHEMA },
    transitions: { type: 'array', items: TRANSITION_SCHEMA },
  },
  required: ['id', 'title', 'nodes'],
  additionalProperties: false,
};

export const FEATURE_DESIGN_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    lang: {
      type: 'string',
      pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$',
      maxLength: 35,
    },
    context: { type: 'string', minLength: 1, maxLength: 4000 },
    screens: { type: 'array', minItems: 1, items: SCREEN_SCHEMA },
  },
  required: ['title', 'screens'],
  additionalProperties: false,
};

const validateFeatureDesignPayload = ajv.compile<FeatureDesignPayload>(
  FEATURE_DESIGN_PAYLOAD_SCHEMA,
);

function validateScreenReferences(payload: FeatureDesignPayload): void {
  const screenIds = new Set<string>();
  for (const [index, screen] of payload.screens.entries()) {
    if (screenIds.has(screen.id)) {
      throw new ArtifactError(
        `screens/${index}/id screen id "${screen.id}" appears more than once`,
      );
    }
    screenIds.add(screen.id);
  }
  for (const [index, screen] of payload.screens.entries()) {
    for (const transition of screen.transitions ?? []) {
      if (!screenIds.has(transition.to)) {
        throw new ArtifactError(
          `screens/${index}/transitions references screen "${transition.to}" which does not exist`,
        );
      }
    }
    const annotationIds = new Set<string>();
    for (const node of screen.nodes) {
      for (const annotation of node.annotations ?? []) {
        if (annotationIds.has(annotation.id)) {
          throw new ArtifactError(
            `screens/${index} annotation id "${annotation.id}" appears more than once`,
          );
        }
        annotationIds.add(annotation.id);
      }
    }
  }
}

export function parseFeatureDesignPayload(
  value: unknown,
): FeatureDesignPayload {
  if (!validateFeatureDesignPayload(value)) {
    throw new ArtifactError(
      `feature-design payload does not match its schema: ${formatAjvErrors(validateFeatureDesignPayload.errors)}`,
    );
  }
  validateScreenReferences(value);
  return value;
}

export function featureDesignReferences(
  payload: FeatureDesignPayload,
): { path: string; component: string; props?: Record<string, unknown> }[] {
  const references: {
    path: string;
    component: string;
    props?: Record<string, unknown>;
  }[] = [];
  for (const [screenIndex, screen] of payload.screens.entries()) {
    for (const [nodeIndex, node] of screen.nodes.entries()) {
      references.push({
        path: `screens/${screenIndex}/nodes/${nodeIndex}`,
        component: node.component,
        props: node.props,
      });
      for (const [stateIndex, state] of (node.states ?? []).entries()) {
        references.push({
          path: `screens/${screenIndex}/nodes/${nodeIndex}/states/${stateIndex}`,
          component: node.component,
          props: state.props,
        });
      }
    }
  }
  return references;
}

const componentReferenceCheck: ContentCheck = {
  id: 'feature-design-component-references',
  check: (payload, context) =>
    checkComponentReferences(
      context.workspaceRoot,
      featureDesignReferences(payload as FeatureDesignPayload),
    ),
};

function featureDesignFixture(): FeatureDesignPayload {
  return {
    title: 'Account recovery design fixture',
    lang: 'en',
    context:
      'Recovery entry screen built from real primitives: a destructive secondary action and a primary continue action.',
    screens: [
      {
        id: 'recovery',
        title: 'Recover access',
        summary: 'Request a recovery link by email.',
        nodes: [
          {
            component: 'EcomaInput',
            props: { size: 'default' },
            label: 'Email input',
            annotations: [
              { id: 'email-a11y', text: 'Label association comes from Field.' },
            ],
            states: [{ label: 'invalid', props: { size: 'default' } }],
          },
          {
            component: 'EcomaButton',
            props: { variant: 'outline', size: 'lg' },
            slots: { default: 'Send link' },
            label: 'Primary action',
          },
        ],
        transitions: [{ on: 'sent', to: 'sent' }],
      },
      {
        id: 'sent',
        title: 'Link sent',
        summary: 'Confirmation state.',
        nodes: [
          {
            component: 'EcomaBadge',
            props: { variant: 'secondary' },
            slots: { default: 'Sent' },
          },
        ],
      },
    ],
  };
}

export const featureDesignArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'feature-design',
  payloadSchema: FEATURE_DESIGN_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  contentChecks: [componentReferenceCheck],
  fixtures: [featureDesignFixture()],
});
