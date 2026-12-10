import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { defineArtifactType } from '../registry';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry } from '../types';

export type ArchitectureElementKind =
  'person' | 'software-system' | 'container' | 'component';

export type ArchitectureInteraction = 'sync' | 'async';

export type ArchitectureViewKind =
  | 'landscape'
  | 'context'
  | 'container'
  | 'component'
  | 'deployment'
  | 'filtered';

export interface ArchitectureElement {
  readonly id: string;
  readonly name: string;
  readonly kind: ArchitectureElementKind;
  readonly parent?: string;
  readonly technology?: string;
  readonly description?: string;
  readonly tags?: readonly string[];
}

export interface ArchitectureRelationship {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly technology?: string;
  readonly interaction: ArchitectureInteraction;
  readonly tags?: readonly string[];
}

export interface ArchitectureDeploymentInstance {
  readonly id: string;
  readonly containerId: string;
}

export interface ArchitectureDeploymentNode {
  readonly id: string;
  readonly name: string;
  readonly environment: string;
  readonly technology?: string;
  readonly instances: readonly ArchitectureDeploymentInstance[];
}

export interface ArchitectureDeployment {
  readonly nodes: readonly ArchitectureDeploymentNode[];
}

export interface ArchitectureView {
  readonly id: string;
  readonly title: string;
  readonly kind: ArchitectureViewKind;
  readonly includes?: readonly string[];
}

export interface ArchitectureMapPayload {
  readonly title: string;
  readonly elements: readonly ArchitectureElement[];
  readonly relationships?: readonly ArchitectureRelationship[];
  readonly deployment?: ArchitectureDeployment;
  readonly views?: readonly ArchitectureView[];
}

const ID_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';
const TAGS_SCHEMA: SchemaObject = {
  type: 'array',
  items: { type: 'string', minLength: 1, maxLength: 40 },
  maxItems: 8,
};
const ELEMENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: ID_PATTERN },
    name: { type: 'string', minLength: 1 },
    kind: {
      type: 'string',
      enum: ['person', 'software-system', 'container', 'component'],
    },
    parent: { type: 'string', minLength: 1 },
    technology: { type: 'string', minLength: 1, maxLength: 60 },
    description: { type: 'string', minLength: 1 },
    tags: TAGS_SCHEMA,
  },
  required: ['id', 'name', 'kind'],
  additionalProperties: false,
};

export const ARCHITECTURE_MAP_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1 },
    elements: { type: 'array', items: ELEMENT_SCHEMA },
    relationships: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          from: { type: 'string', minLength: 1 },
          to: { type: 'string', minLength: 1 },
          label: { type: 'string', minLength: 1, maxLength: 64 },
          technology: { type: 'string', minLength: 1, maxLength: 60 },
          interaction: { type: 'string', enum: ['sync', 'async'] },
          tags: TAGS_SCHEMA,
        },
        required: ['from', 'to', 'interaction'],
        additionalProperties: false,
      },
    },
    deployment: {
      type: 'object',
      properties: {
        nodes: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', pattern: ID_PATTERN },
              name: { type: 'string', minLength: 1 },
              environment: { type: 'string', minLength: 1, maxLength: 60 },
              technology: { type: 'string', minLength: 1, maxLength: 60 },
              instances: {
                type: 'array',
                minItems: 1,
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string', pattern: ID_PATTERN },
                    containerId: { type: 'string', minLength: 1 },
                  },
                  required: ['id', 'containerId'],
                  additionalProperties: false,
                },
              },
            },
            required: ['id', 'name', 'environment', 'instances'],
            additionalProperties: false,
          },
        },
      },
      required: ['nodes'],
      additionalProperties: false,
    },
    views: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', pattern: ID_PATTERN },
          title: { type: 'string', minLength: 1 },
          kind: {
            type: 'string',
            enum: [
              'landscape',
              'context',
              'container',
              'component',
              'deployment',
              'filtered',
            ],
          },
          includes: { type: 'array', items: { type: 'string', minLength: 1 } },
        },
        required: ['id', 'title', 'kind'],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'elements'],
  additionalProperties: false,
};

const validateArchitectureMapPayload = ajv.compile<ArchitectureMapPayload>(
  ARCHITECTURE_MAP_PAYLOAD_SCHEMA,
);

const PARENT_KIND_BY_KIND: Partial<
  Record<ArchitectureElementKind, ArchitectureElementKind>
> = {
  container: 'software-system',
  component: 'container',
};

function validatePayloadInvariants(payload: ArchitectureMapPayload): void {
  const byId = new Map<string, ArchitectureElement>();
  for (const [index, element] of payload.elements.entries()) {
    if (byId.has(element.id)) {
      throw new ArtifactError(
        `elements/${index}/id element id "${element.id}" is used by more than one element`,
      );
    }
    byId.set(element.id, element);
  }
  for (const [index, element] of payload.elements.entries()) {
    const expectedParentKind = PARENT_KIND_BY_KIND[element.kind];
    if (expectedParentKind === undefined) {
      if (element.parent !== undefined) {
        throw new ArtifactError(
          `elements/${index}/parent a ${element.kind} must not declare a parent`,
        );
      }
      continue;
    }
    if (element.parent === undefined) {
      throw new ArtifactError(
        `elements/${index}/parent a ${element.kind} must declare a parent`,
      );
    }
    const parent = byId.get(element.parent);
    if (parent === undefined) {
      throw new ArtifactError(
        `elements/${index}/parent references unknown element "${element.parent}"`,
      );
    }
    if (parent.kind !== expectedParentKind) {
      throw new ArtifactError(
        `elements/${index}/parent a ${element.kind} must be owned by a ${expectedParentKind}`,
      );
    }
  }
  for (const [index, relationship] of (payload.relationships ?? []).entries()) {
    for (const endpoint of ['from', 'to'] as const) {
      if (!byId.has(relationship[endpoint])) {
        throw new ArtifactError(
          `relationships/${index}/${endpoint} references unknown element "${relationship[endpoint]}"`,
        );
      }
    }
    if (relationship.from === relationship.to) {
      throw new ArtifactError(
        `relationships/${index} must connect two different elements`,
      );
    }
  }
  for (const [nodeIndex, node] of (payload.deployment?.nodes ?? []).entries()) {
    const instanceIds = new Set<string>();
    for (const [instanceIndex, instance] of node.instances.entries()) {
      if (instanceIds.has(instance.id)) {
        throw new ArtifactError(
          `deployment/nodes/${nodeIndex}/instances/${instanceIndex}/id instance id "${instance.id}" is used more than once`,
        );
      }
      instanceIds.add(instance.id);
      const container = byId.get(instance.containerId);
      if (container === undefined) {
        throw new ArtifactError(
          `deployment/nodes/${nodeIndex}/instances/${instanceIndex}/containerId references unknown element "${instance.containerId}"`,
        );
      }
      if (container.kind !== 'container') {
        throw new ArtifactError(
          `deployment/nodes/${nodeIndex}/instances/${instanceIndex}/containerId "${instance.containerId}" is not a container`,
        );
      }
    }
  }
  for (const [index, view] of (payload.views ?? []).entries()) {
    if (view.includes !== undefined && view.kind !== 'filtered') {
      throw new ArtifactError(
        `views/${index}/includes only filtered views may restrict the element set`,
      );
    }
    if (view.kind === 'filtered' && (view.includes ?? []).length === 0) {
      throw new ArtifactError(
        `views/${index}/includes a filtered view must include at least one element`,
      );
    }
  }
}

export function parseArchitectureMapPayload(
  value: unknown,
): ArchitectureMapPayload {
  if (!validateArchitectureMapPayload(value)) {
    throw new ArtifactError(
      `architecture-map payload does not match its schema: ${formatAjvErrors(validateArchitectureMapPayload.errors)}`,
    );
  }
  validatePayloadInvariants(value);
  return value;
}

export const architectureMapArtifactType: ArtifactTypeEntry =
  defineArtifactType({
    typeId: 'architecture-map',
    payloadSchema: ARCHITECTURE_MAP_PAYLOAD_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [
      {
        title: 'Ecoma Platform Architecture',
        elements: [
          {
            id: 'consumer',
            name: 'Consumer',
            kind: 'person',
            description: 'End user of Ecoma services.',
          },
          {
            id: 'ecoma-platform',
            name: 'Ecoma Platform',
            kind: 'software-system',
            description: 'Bounded-context based service platform.',
          },
          {
            id: 'console-site',
            name: 'Console',
            kind: 'container',
            parent: 'ecoma-platform',
            technology: 'Nuxt',
            description: 'Consumer web app.',
          },
          {
            id: 'id-service',
            name: 'Identity Service',
            kind: 'container',
            parent: 'ecoma-platform',
            technology: 'Go',
            description: 'Passwordless identity provider.',
          },
          {
            id: 'session-aggregate',
            name: 'Session Aggregate',
            kind: 'component',
            parent: 'id-service',
            technology: 'domain-model',
            description: 'Owns session lifecycle invariants.',
          },
        ],
        relationships: [
          {
            from: 'consumer',
            to: 'console-site',
            label: 'manages profile',
            interaction: 'sync',
          },
          {
            from: 'console-site',
            to: 'id-service',
            label: 'login and sessions',
            technology: 'HTTPS',
            interaction: 'sync',
            tags: ['primary'],
          },
          {
            from: 'id-service',
            to: 'session-aggregate',
            label: 'enforces invariants',
            interaction: 'sync',
          },
        ],
        deployment: {
          nodes: [
            {
              id: 'staging-cluster',
              name: 'Staging VPS',
              environment: 'staging',
              technology: 'Traefik',
              instances: [
                { id: 'id-service-staging', containerId: 'id-service' },
              ],
            },
          ],
        },
        views: [
          { id: 'landscape', title: 'Landscape', kind: 'landscape' },
          { id: 'containers', title: 'Container view', kind: 'container' },
          {
            id: 'identity-scope',
            title: 'Identity scope',
            kind: 'filtered',
            includes: ['id-service', 'session-aggregate', 'console-site'],
          },
        ],
      },
    ],
  });
