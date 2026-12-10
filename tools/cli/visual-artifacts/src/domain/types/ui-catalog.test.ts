import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  UI_CATALOG_LINE_OUT_OF_RANGE,
  UI_CATALOG_MARKUP_SCRIPT,
  UI_CATALOG_SOURCE_MISSING,
  UI_CATALOG_SOURCE_PATH_UNSAFE,
} from '../codes';
import {
  parseUiCatalogPayload,
  uiCatalogArtifactType,
  type UiCatalogCell,
  type UiCatalogComponent,
  type UiCatalogPayload,
} from './ui-catalog';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../../../..');
const FIXTURE = uiCatalogArtifactType.fixtures[0] as UiCatalogPayload;
const BUTTON = FIXTURE.components[0] as UiCatalogComponent;
const BUTTON_CELL = BUTTON.cells[0] as UiCatalogCell;
const SOURCE_CHECK = uiCatalogArtifactType.contentChecks?.[0];
const MARKUP_CHECK = uiCatalogArtifactType.contentChecks?.[1];

function payloadWith(overrides: Partial<UiCatalogPayload>): UiCatalogPayload {
  return { ...FIXTURE, ...overrides };
}

function componentWith(
  overrides: Partial<UiCatalogComponent>,
): UiCatalogPayload {
  return payloadWith({ components: [{ ...BUTTON, ...overrides }] });
}

describe('ui-catalog payload schema', () => {
  it('ships a fixture payload that passes its own schema', () => {
    expect(parseUiCatalogPayload(FIXTURE)).toEqual(FIXTURE);
  });

  it('rejects a component name outside PascalCase', () => {
    expect(() =>
      parseUiCatalogPayload(componentWith({ name: 'ecoma-button' })),
    ).toThrow(/pattern/u);
  });

  it('rejects a digest that is not sha256 hex', () => {
    expect(() =>
      parseUiCatalogPayload(payloadWith({ digest: 'deadbeef' })),
    ).toThrow(/pattern/u);
  });

  it('rejects a duplicate component name', () => {
    expect(() =>
      parseUiCatalogPayload(payloadWith({ components: [BUTTON, BUTTON] })),
    ).toThrow(/appears more than once/u);
  });

  it('rejects a duplicate cell id inside one component', () => {
    expect(() =>
      parseUiCatalogPayload(
        componentWith({ cells: [BUTTON_CELL, BUTTON_CELL] }),
      ),
    ).toThrow(/cell id/u);
  });
});

describe('ui-catalog source resolution check', () => {
  it('accepts a source reference into the real workspace', async () => {
    const findings = await SOURCE_CHECK?.check(
      componentWith({
        sourceRef: {
          path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
          lineRange: [1, 67],
        },
      }),
      { workspaceRoot: WORKSPACE_ROOT },
    );
    expect(findings).toEqual([]);
  });

  it('reports a source file that does not exist', async () => {
    const findings = await SOURCE_CHECK?.check(
      componentWith({
        sourceRef: { path: 'libs/ui/nowhere.vue', lineRange: [1, 2] },
      }),
      { workspaceRoot: WORKSPACE_ROOT },
    );
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_CATALOG_SOURCE_MISSING,
    ]);
  });

  it('reports a source path leaving the workspace', async () => {
    const findings = await SOURCE_CHECK?.check(
      componentWith({ sourceRef: { path: '../outside.vue' } }),
      { workspaceRoot: WORKSPACE_ROOT },
    );
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_CATALOG_SOURCE_PATH_UNSAFE,
    ]);
  });

  it('reports a line range beyond the end of the file', async () => {
    const findings = await SOURCE_CHECK?.check(
      componentWith({
        sourceRef: {
          path: 'libs/ui/primitives/dialog/src/lib/dialog.vue',
          lineRange: [1, 99999],
        },
      }),
      { workspaceRoot: WORKSPACE_ROOT },
    );
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_CATALOG_LINE_OUT_OF_RANGE,
    ]);
  });
});

describe('ui-catalog markup hygiene check', () => {
  it('flags cells that embed a script element', async () => {
    const findings = await MARKUP_CHECK?.check(
      componentWith({
        cells: [{ ...BUTTON_CELL, markup: '<script>alert(1)</script>' }],
      }),
      { workspaceRoot: WORKSPACE_ROOT },
    );
    expect(findings?.map((finding) => finding.code)).toEqual([
      UI_CATALOG_MARKUP_SCRIPT,
    ]);
  });

  it('accepts static rendered markup', async () => {
    const findings = await MARKUP_CHECK?.check(FIXTURE, {
      workspaceRoot: WORKSPACE_ROOT,
    });
    expect(findings).toEqual([]);
  });
});
