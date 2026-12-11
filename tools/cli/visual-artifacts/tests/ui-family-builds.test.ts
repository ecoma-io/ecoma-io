import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { build } from '../src/domain/build';
import { ArtifactError } from '../src/domain/errors';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import type { SourceRef } from '../src/domain/types';
import { accessibilityReviewArtifactType } from '../src/domain/types/accessibility-review';
import { featureDesignArtifactType } from '../src/domain/types/feature-design';
import { uiCatalogArtifactType } from '../src/domain/types/ui-catalog';
import { uiPrototypeArtifactType } from '../src/domain/types/ui-prototype';
import { inlineSourceAdapter } from '../src/sources/inline';
import { uiComponentSourceAdapter } from '../src/sources/ui-component';
import { accessibilityReviewHtmlRenderer } from '../src/renderers/accessibility-review-html';
import { featureDesignHtmlRenderer } from '../src/renderers/feature-design-html';
import { uiCatalogHtmlRenderer } from '../src/renderers/ui-catalog-html';
import { uiPrototypeHtmlRenderer } from '../src/renderers/ui-prototype-html';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(uiComponentSourceAdapter);
registerArtifactType(uiCatalogArtifactType);
registerArtifactType(featureDesignArtifactType);
registerArtifactType(uiPrototypeArtifactType);
registerArtifactType(accessibilityReviewArtifactType);
registerRenderer(uiCatalogHtmlRenderer);
registerRenderer(featureDesignHtmlRenderer);
registerRenderer(uiPrototypeHtmlRenderer);
registerRenderer(accessibilityReviewHtmlRenderer);
registerValidator(htmlOutputValidator);

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const PROJECT_ROOT = join(WORKSPACE_ROOT, 'tools/cli/visual-artifacts');
const FIXTURES = join(PROJECT_ROOT, 'tests/.fixtures');
const CREATED_AT = '2026-12-10T10:00:00.000Z';
let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-ui-family-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => void } {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

const uiComponentRef = { kind: 'ui-component' } as unknown as SourceRef;

function inlineFixture(name: string): { kind: 'inline'; path: string } {
  return {
    kind: 'inline',
    path: join(FIXTURES, name).slice(WORKSPACE_ROOT.length + 1),
  };
}

async function buildFixture(
  fixtureName: string,
  outputName: string,
): Promise<void> {
  const summary = await build({
    sourceRef: inlineFixture(fixtureName),
    outputPath: join(outDir, outputName),
    formatId: 'html',
    createdAtIso: CREATED_AT,
    context: context(),
  });
  if (!summary.written) {
    throw new Error(`build findings: ${JSON.stringify(summary.findings)}`);
  }
  expect(summary.findings).toEqual([]);
}

function sidecarOf(outputName: string): {
  artifact_type: string;
  output_sha256: string;
  source_fingerprints: Record<string, string>;
  formats: { format_id: string; validated: boolean }[];
} {
  return JSON.parse(
    readFileSync(join(outDir, `${outputName}.va.json`), 'utf8'),
  ) as {
    artifact_type: string;
    output_sha256: string;
    source_fingerprints: Record<string, string>;
    formats: { format_id: string; validated: boolean }[];
  };
}

describe('ui-catalog artifact build', () => {
  it('builds a validated catalog from the real primitives', async () => {
    const outputPath = join(outDir, 'catalog.html');
    const summary = await build({
      sourceRef: uiComponentRef,
      outputPath,
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    expect(summary.sourceFingerprints['ui-component']).toMatch(/^sha256:/u);
    const html = readFileSync(outputPath, 'utf8');
    expect(html).toContain('<title>Ecoma UI component catalog</title>');
    expect(html).toContain('EcomaButton');
    const sidecar = sidecarOf('catalog.html');
    expect(sidecar.artifact_type).toBe('ui-catalog');
    expect(sidecar.source_fingerprints['ui-component']).toMatch(/^sha256:/u);
    expect(sidecar.formats[0]).toMatchObject({
      format_id: 'html',
      validated: true,
    });
  }, 180000);

  it('produces byte-identical catalog output across rebuilds', async () => {
    const firstPath = join(outDir, 'catalog-first.html');
    const secondPath = join(outDir, 'catalog-second.html');
    for (const path of [firstPath, secondPath]) {
      await build({
        sourceRef: uiComponentRef,
        outputPath: path,
        formatId: 'html',
        createdAtIso: CREATED_AT,
        context: context(),
      });
    }
    expect(readFileSync(firstPath).equals(readFileSync(secondPath))).toBe(true);
  }, 180000);

  it('rejects a source ref of another kind', async () => {
    await expect(
      uiComponentSourceAdapter.load({ kind: 'inline', path: 'x' }, context()),
    ).rejects.toThrow(ArtifactError);
  });

  it('rejects a hand-written inline payload for the catalog type', async () => {
    const sourcePath = join(outDir, 'catalog-inline.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'ui-catalog',
        payload: {},
      }),
    );
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'catalog-inline.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-SOURCE-TYPE-DISALLOWED',
    ]);
    expect(existsSync(join(outDir, 'catalog-inline.html'))).toBe(false);
  });
});

describe('feature-design artifact build', () => {
  it('builds a validated design document from the fixture', async () => {
    await buildFixture('feature-design.source.fixture', 'feature-design.html');
    const html = readFileSync(join(outDir, 'feature-design.html'), 'utf8');
    expect(html).toContain('<title>Account recovery design</title>');
    expect(html).toContain('id="va-payload"');
    const sidecar = sidecarOf('feature-design.html');
    expect(sidecar.artifact_type).toBe('feature-design');
    expect(sidecar.source_fingerprints.inline).toMatch(/^sha256:/u);
    expect(sidecar.formats[0]).toMatchObject({
      format_id: 'html',
      validated: true,
    });
  }, 120000);
});

describe('ui-prototype static artifact build', () => {
  it('builds a validated static prototype from the fixture', async () => {
    await buildFixture(
      'ui-prototype-static.source.fixture',
      'prototype-static.html',
    );
    const html = readFileSync(join(outDir, 'prototype-static.html'), 'utf8');
    expect(html).toContain('<title>Invite flow prototype</title>');
    expect(html).toContain('id="screen-invite"');
    const sidecar = sidecarOf('prototype-static.html');
    expect(sidecar.artifact_type).toBe('ui-prototype');
  }, 120000);
});

describe('ui-prototype live artifact build', () => {
  it('builds a live prototype whose runtime bundle passes the HTML validator', async () => {
    await buildFixture(
      'ui-prototype-live.source.fixture',
      'prototype-live.html',
    );
    const html = readFileSync(join(outDir, 'prototype-live.html'), 'utf8');
    expect(html).toContain('<title>Dialog confirmation prototype</title>');
    expect(html).toContain('id="va-stage"');
    expect(html).toContain('data-va-go');
    const sidecar = sidecarOf('prototype-live.html');
    expect(sidecar.formats[0]).toMatchObject({
      format_id: 'html',
      validated: true,
    });
  }, 120000);
});

describe('accessibility-review artifact build', () => {
  it('builds a validated review from the fixture', async () => {
    await buildFixture(
      'accessibility-review.source.fixture',
      'accessibility-review.html',
    );
    const html = readFileSync(
      join(outDir, 'accessibility-review.html'),
      'utf8',
    );
    expect(html).toContain(
      '<title>Dialog primitive accessibility review</title>',
    );
    expect(html).toContain('va-severity-moderate');
    const sidecar = sidecarOf('accessibility-review.html');
    expect(sidecar.artifact_type).toBe('accessibility-review');
  }, 120000);
});

describe('ui-family artifact determinism', () => {
  it('produces byte-identical output across rebuilds for every fixture type', async () => {
    const cases = [
      {
        fixture: 'feature-design.source.fixture',
        first: 'fd-first.html',
        second: 'fd-second.html',
      },
      {
        fixture: 'ui-prototype-static.source.fixture',
        first: 'ups-first.html',
        second: 'ups-second.html',
      },
      {
        fixture: 'ui-prototype-live.source.fixture',
        first: 'upl-first.html',
        second: 'upl-second.html',
      },
      {
        fixture: 'accessibility-review.source.fixture',
        first: 'a11y-first.html',
        second: 'a11y-second.html',
      },
    ];
    for (const testCase of cases) {
      await buildFixture(testCase.fixture, testCase.first);
      await buildFixture(testCase.fixture, testCase.second);
      expect(
        readFileSync(join(outDir, testCase.first)).equals(
          readFileSync(join(outDir, testCase.second)),
        ),
      ).toBe(true);
    }
  }, 240000);
});
