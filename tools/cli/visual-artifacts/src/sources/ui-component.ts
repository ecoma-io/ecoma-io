import { readFileSync } from 'node:fs';

import { errorMessage } from '@workspace/process';

import { fingerprint } from '../domain/canonical';
import {
  discoverUiComponents,
  extractVariantAxes,
  openComponentWorkspace,
  workspaceRelative,
  type ComponentWorkspace,
  type UiComponentLocation,
  type VariantAxis,
} from '../domain/component-compiler';
import { ArtifactError } from '../domain/errors';
import { sha256Hex } from '../domain/sidecar';
import type {
  AdapterContext,
  AdapterOutput,
  Finding,
  SourceAdapter,
  SourceRef,
} from '../domain/types';
import {
  uiCatalogArtifactType,
  type UiCatalogCell,
  type UiCatalogComponent,
  type UiCatalogPayload,
} from '../domain/types/ui-catalog';
import { SUPPORTED_SCHEMA_VERSION } from '../domain/versions';

export const UI_COMPONENT_SOURCE_TYPE = 'ui-component';
export const UI_CATALOG_RENDER_FAILED = 'VA-UI-CATALOG-RENDER-FAILED';

function cellId(axis: VariantAxis, value: string): string {
  const slug = (input: string): string =>
    input
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/gu, '-')
      .replaceAll(/^-+|-+$/gu, '');
  const prefix = slug(axis.prop);
  const suffix = slug(value) || 'value';
  return prefix === '' ? suffix : `${prefix}-${suffix}`;
}

async function componentCells(
  workspace: ComponentWorkspace,
  location: UiComponentLocation,
  axes: readonly VariantAxis[],
): Promise<UiCatalogCell[]> {
  const cells: UiCatalogCell[] = [
    {
      id: 'default',
      label: 'default',
      props: {},
      markup: await workspace.renderToString(
        location.name,
        {},
        {
          default: 'Sample',
        },
      ),
    },
  ];
  for (const axis of axes) {
    for (const value of axis.values) {
      const props: Record<string, string | number | boolean> = {
        [axis.prop]: value,
      };
      cells.push({
        id: cellId(axis, value),
        label: value,
        props,
        markup: await workspace.renderToString(location.name, props, {
          default: value,
        }),
      });
    }
  }
  return cells;
}

function rekaPartsOf(source: string): string[] {
  const names = new Set<string>();
  for (const match of source.matchAll(
    /import\s*\{([^}]*)\}\s*from\s*'reka-ui'/gu,
  )) {
    for (const segment of (match[1] ?? '').split(',')) {
      const name =
        segment
          .trim()
          .split(/\s+as\s+/u)[0]
          ?.trim() ?? '';
      if (name !== '') {
        names.add(name);
      }
    }
  }
  return [...names].sort();
}

function lineCount(source: string): number {
  if (source === '') {
    return 0;
  }
  const segments = source.split('\n').length;
  return source.endsWith('\n') ? segments - 1 : segments;
}

function sourceDigest(locations: readonly UiComponentLocation[]): string {
  const parts: string[] = [];
  for (const location of locations) {
    parts.push(`# ${location.name}\n${readFileSync(location.sfcPath, 'utf8')}`);
    if (location.variantsPath !== undefined) {
      parts.push(readFileSync(location.variantsPath, 'utf8'));
    }
  }
  return sha256Hex(Buffer.from(parts.join('\n'), 'utf8'));
}

export async function buildUiCatalogPayload(
  workspaceRoot: string,
): Promise<{ payload: UiCatalogPayload; findings: Finding[] }> {
  const locations = discoverUiComponents(workspaceRoot);
  if (locations.length === 0) {
    throw new ArtifactError(
      'no ui components discovered under libs/ui/primitives or libs/ui/composites',
    );
  }
  const findings: Finding[] = [];
  const workspace = await openComponentWorkspace(
    workspaceRoot,
    locations.map((location) => location.name),
  );
  try {
    const components: UiCatalogComponent[] = [];
    for (const location of locations) {
      let axes: VariantAxis[] = [];
      if (location.variantsPath !== undefined) {
        axes = extractVariantAxes(readFileSync(location.variantsPath, 'utf8'));
      }
      let cells: UiCatalogCell[];
      try {
        cells = await componentCells(workspace, location, axes);
      } catch (error) {
        findings.push({
          code: UI_CATALOG_RENDER_FAILED,
          severity: 'warning',
          path: location.name,
          message: `component "${location.name}" failed to render and was left out of the catalog: ${errorMessage(error)}`,
        });
        continue;
      }
      const source = readFileSync(location.sfcPath, 'utf8');
      components.push({
        name: location.name,
        importPath: location.importPath,
        sourceRef: {
          path: workspaceRelative(workspaceRoot, location.sfcPath),
          lineRange: [1, Math.max(1, lineCount(source))],
        },
        props: workspace.propsOf(location.name) ?? [],
        axes,
        cells,
        rekaParts: rekaPartsOf(source),
      });
    }
    return {
      payload: {
        title: 'Ecoma UI component catalog',
        lang: 'en',
        source: 'libs/ui',
        digest: sourceDigest(locations),
        components,
      },
      findings,
    };
  } finally {
    workspace.close();
  }
}

export const uiComponentSourceAdapter: SourceAdapter = {
  sourceType: UI_COMPONENT_SOURCE_TYPE,
  sourceArgument: 'none',
  artifactTypeIds: [uiCatalogArtifactType.typeId],
  async load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput> {
    const kind = (ref as { kind?: string }).kind;
    if (kind !== UI_COMPONENT_SOURCE_TYPE) {
      throw new ArtifactError(
        `source adapter ui-component requires a source ref of kind ui-component, got ${kind ?? '(none)'}`,
      );
    }
    context.log('discovering ui components under libs/ui');
    const { payload, findings } = await buildUiCatalogPayload(
      context.workspaceRoot,
    );
    return {
      payload: {
        schema_version: SUPPORTED_SCHEMA_VERSION,
        artifact_type: uiCatalogArtifactType.typeId,
        payload,
      },
      fingerprint: fingerprint(payload),
      provenance: { sourceType: UI_COMPONENT_SOURCE_TYPE, ref },
      findings,
    };
  },
};
