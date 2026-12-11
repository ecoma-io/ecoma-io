import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  UI_CATALOG_LINE_OUT_OF_RANGE,
  UI_CATALOG_SOURCE_MISSING,
  UI_CATALOG_SOURCE_PATH_UNSAFE,
} from '../src/domain/codes';
import {
  uiCatalogArtifactType,
  type UiCatalogComponent,
  type UiCatalogPayload,
} from '../src/domain/types/ui-catalog';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const FIXTURE = uiCatalogArtifactType.fixtures[0] as UiCatalogPayload;
const BUTTON = FIXTURE.components[0] as UiCatalogComponent;
const SOURCE_CHECK = uiCatalogArtifactType.contentChecks?.[0];

function componentWith(
  overrides: Partial<UiCatalogComponent>,
): UiCatalogPayload {
  return { ...FIXTURE, components: [{ ...BUTTON, ...overrides }] };
}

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
