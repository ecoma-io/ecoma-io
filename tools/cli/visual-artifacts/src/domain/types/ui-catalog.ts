import type { SchemaObject } from 'ajv/dist/types';

import { ArtifactError } from '../errors';
import { createEvidenceProbe } from '../evidence-probe-fs';
import { defineArtifactType } from '../registry';
import { isSafeEvidencePath } from '../report-evidence';
import { ajv, formatAjvErrors } from '../schemas';
import type { ArtifactTypeEntry, ContentCheck, Finding } from '../types';

export const UI_CATALOG_SOURCE_MISSING = 'VA-UI-CATALOG-SOURCE-MISSING';
export const UI_CATALOG_SOURCE_PATH_UNSAFE = 'VA-UI-CATALOG-SOURCE-PATH-UNSAFE';
export const UI_CATALOG_LINE_OUT_OF_RANGE = 'VA-UI-CATALOG-LINE-OUT-OF-RANGE';
export const UI_CATALOG_MARKUP_SCRIPT = 'VA-UI-CATALOG-MARKUP-SCRIPT';

export interface UiCatalogSourceRef {
  readonly path: string;
  readonly lineRange?: readonly [number, number];
}

export interface UiCatalogPropDoc {
  readonly name: string;
  readonly types: readonly string[];
  readonly required: boolean;
  readonly defaultValue?: string | number | boolean;
}

export interface UiCatalogAxis {
  readonly prop: string;
  readonly values: readonly string[];
}

export interface UiCatalogCell {
  readonly id: string;
  readonly label: string;
  readonly props: Record<string, string | number | boolean>;
  readonly markup: string;
}

export interface UiCatalogComponent {
  readonly name: string;
  readonly importPath: string;
  readonly sourceRef?: UiCatalogSourceRef;
  readonly props: readonly UiCatalogPropDoc[];
  readonly axes: readonly UiCatalogAxis[];
  readonly cells: readonly UiCatalogCell[];
  readonly a11yNotes?: readonly string[];
  readonly rekaParts?: readonly string[];
}

export interface UiCatalogPayload {
  readonly title: string;
  readonly lang?: string;
  readonly source: string;
  readonly digest: string;
  readonly components: readonly UiCatalogComponent[];
}

const SOURCE_REF_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    path: { type: 'string', minLength: 1, maxLength: 300 },
    lineRange: {
      type: 'array',
      minItems: 2,
      maxItems: 2,
      items: { type: 'integer', minimum: 1 },
    },
  },
  required: ['path'],
  additionalProperties: false,
};

const PROP_DOC_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    name: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9]*$', maxLength: 60 },
    types: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 60 },
      uniqueItems: true,
    },
    required: { type: 'boolean' },
    defaultValue: {
      anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
    },
  },
  required: ['name', 'types', 'required'],
  additionalProperties: false,
};

const AXIS_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    prop: { type: 'string', pattern: '^[A-Za-z][A-Za-z0-9]*$', maxLength: 60 },
    values: {
      type: 'array',
      minItems: 1,
      items: { type: 'string', minLength: 1, maxLength: 60 },
      uniqueItems: true,
    },
  },
  required: ['prop', 'values'],
  additionalProperties: false,
};

const CELL_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', maxLength: 120 },
    label: { type: 'string', minLength: 1, maxLength: 200 },
    props: {
      type: 'object',
      additionalProperties: {
        anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }],
      },
    },
    markup: { type: 'string', maxLength: 100000 },
  },
  required: ['id', 'label', 'props', 'markup'],
  additionalProperties: false,
};

const COMPONENT_SCHEMA: SchemaObject = {
  type: 'object',
  properties: {
    name: { type: 'string', pattern: '^[A-Z][A-Za-z0-9]+$', maxLength: 80 },
    importPath: { type: 'string', minLength: 1, maxLength: 120 },
    sourceRef: SOURCE_REF_SCHEMA,
    props: { type: 'array', items: PROP_DOC_SCHEMA },
    axes: { type: 'array', items: AXIS_SCHEMA },
    cells: { type: 'array', minItems: 1, items: CELL_SCHEMA },
    a11yNotes: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 600 },
    },
    rekaParts: {
      type: 'array',
      items: { type: 'string', minLength: 1, maxLength: 60 },
      uniqueItems: true,
    },
  },
  required: ['name', 'importPath', 'props', 'axes', 'cells'],
  additionalProperties: false,
};

export const UI_CATALOG_PAYLOAD_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  properties: {
    title: { type: 'string', minLength: 1, maxLength: 200 },
    lang: {
      type: 'string',
      pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$',
      maxLength: 35,
    },
    source: { type: 'string', minLength: 1, maxLength: 300 },
    digest: { type: 'string', pattern: '^[0-9a-f]{64}$' },
    components: {
      type: 'array',
      minItems: 1,
      items: COMPONENT_SCHEMA,
    },
  },
  required: ['title', 'source', 'digest', 'components'],
  additionalProperties: false,
};

const validateUiCatalogPayload = ajv.compile<UiCatalogPayload>(
  UI_CATALOG_PAYLOAD_SCHEMA,
);

function validateComponentReferences(payload: UiCatalogPayload): void {
  const names = new Set<string>();
  for (const [index, component] of payload.components.entries()) {
    if (names.has(component.name)) {
      throw new ArtifactError(
        `components/${index}/name component "${component.name}" appears more than once`,
      );
    }
    names.add(component.name);
    const cellIds = new Set<string>();
    for (const cell of component.cells) {
      if (cellIds.has(cell.id)) {
        throw new ArtifactError(
          `components/${index}/cells cell id "${cell.id}" appears more than once`,
        );
      }
      cellIds.add(cell.id);
    }
  }
}

export function parseUiCatalogPayload(value: unknown): UiCatalogPayload {
  if (!validateUiCatalogPayload(value)) {
    throw new ArtifactError(
      `ui-catalog payload does not match its schema: ${formatAjvErrors(validateUiCatalogPayload.errors)}`,
    );
  }
  validateComponentReferences(value);
  return value;
}

function sourceFindings(
  payload: UiCatalogPayload,
  workspaceRoot: string,
): Finding[] {
  const findings: Finding[] = [];
  const probe = createEvidenceProbe(workspaceRoot);
  for (const [index, component] of payload.components.entries()) {
    const sourceRef = component.sourceRef;
    if (sourceRef === undefined) {
      continue;
    }
    const path = `components/${index}/sourceRef`;
    if (!isSafeEvidencePath(sourceRef.path)) {
      findings.push({
        code: UI_CATALOG_SOURCE_PATH_UNSAFE,
        severity: 'error',
        path,
        message: `source reference "${sourceRef.path}" must stay inside the workspace`,
      });
      continue;
    }
    if (!probe.fileExists(sourceRef.path)) {
      findings.push({
        code: UI_CATALOG_SOURCE_MISSING,
        severity: 'error',
        path,
        message: `source reference "${sourceRef.path}" does not exist under the workspace root`,
      });
      continue;
    }
    const lineRange = sourceRef.lineRange;
    if (lineRange === undefined) {
      continue;
    }
    const lines = probe.lineCount(sourceRef.path);
    if (lines === undefined) {
      continue;
    }
    if (lineRange[0] > lineRange[1] || lineRange[1] > lines) {
      findings.push({
        code: UI_CATALOG_LINE_OUT_OF_RANGE,
        severity: 'error',
        path,
        message: `source reference line range ${lineRange[0]}-${lineRange[1]} is outside "${sourceRef.path}" (${lines} lines)`,
      });
    }
  }
  return findings;
}

function markupFindings(payload: UiCatalogPayload): Finding[] {
  const findings: Finding[] = [];
  for (const [componentIndex, component] of payload.components.entries()) {
    for (const [cellIndex, cell] of component.cells.entries()) {
      if (/<script\b/iu.test(cell.markup)) {
        findings.push({
          code: UI_CATALOG_MARKUP_SCRIPT,
          severity: 'error',
          path: `components/${componentIndex}/cells/${cellIndex}`,
          message: `cell "${cell.id}" embeds a script element; component markup must be static render output`,
        });
      }
    }
  }
  return findings;
}

const sourceCheck: ContentCheck = {
  id: 'ui-catalog-source-resolution',
  check: (payload, context) =>
    sourceFindings(payload as UiCatalogPayload, context.workspaceRoot),
};

const markupCheck: ContentCheck = {
  id: 'ui-catalog-markup-hygiene',
  check: (payload) => markupFindings(payload as UiCatalogPayload),
};

function uiCatalogFixture(): UiCatalogPayload {
  return {
    title: 'UI component catalog fixture',
    lang: 'en',
    source: 'libs/ui/primitives',
    digest: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    components: [
      {
        name: 'EcomaButton',
        importPath: '@workspace/ui-button',
        sourceRef: {
          path: 'libs/ui/primitives/button/src/lib/button.vue',
          lineRange: [1, 80],
        },
        props: [
          {
            name: 'variant',
            types: ['String'],
            required: false,
            defaultValue: 'default',
          },
        ],
        axes: [{ prop: 'variant', values: ['default', 'outline'] }],
        cells: [
          {
            id: 'default',
            label: 'default',
            props: { variant: 'default' },
            markup: '<button type="button" class="bg-primary">Save</button>',
          },
          {
            id: 'outline',
            label: 'outline',
            props: { variant: 'outline' },
            markup: '<button type="button" class="border">Save</button>',
          },
        ],
      },
    ],
  };
}

export const uiCatalogArtifactType: ArtifactTypeEntry = defineArtifactType({
  typeId: 'ui-catalog',
  payloadSchema: UI_CATALOG_PAYLOAD_SCHEMA,
  payloadSchemaVersion: 1,
  contentChecks: [sourceCheck, markupCheck],
  fixtures: [uiCatalogFixture()],
});
