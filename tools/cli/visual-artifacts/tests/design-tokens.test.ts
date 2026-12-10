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

import { contrastRatio, parseCssColor } from '@workspace/ui-foundation';

import { build } from '../src/domain/build';
import { ArtifactError } from '../src/domain/errors';
import {
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import { sha256Hex } from '../src/domain/sidecar';
import { designTokensHtmlRenderer } from '../src/renderers/design-tokens-html';
import {
  UI_FOUNDATION_TOKENS_PATH,
  uiFoundationSourceAdapter,
} from '../src/sources/ui-foundation';
import {
  designTokensArtifactType,
  type DesignTokenContrast,
  type DesignTokensPayload,
} from '../src/domain/types/design-tokens';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

registerSourceAdapter(inlineSourceAdapter);
registerSourceAdapter(uiFoundationSourceAdapter);
registerArtifactType(designTokensArtifactType);
registerRenderer(designTokensHtmlRenderer);
registerValidator(htmlOutputValidator);

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const TOKENS_FILE = join(WORKSPACE_ROOT, UI_FOUNDATION_TOKENS_PATH);
const CREATED_AT = '2026-12-10T10:00:00.000Z';
let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-design-tokens-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => void } {
  return { workspaceRoot: WORKSPACE_ROOT, log: () => undefined };
}

function contrastEntry(
  contrast: readonly DesignTokenContrast[],
  theme: string,
  foreground: string,
  background: string,
): DesignTokenContrast {
  const entry = contrast.find(
    (candidate) =>
      candidate.theme === theme &&
      candidate.foreground === foreground &&
      candidate.background === background,
  );
  expect(entry).toBeDefined();
  return entry as DesignTokenContrast;
}

describe('ui-foundation source adapter', () => {
  it('builds the payload from the real foundation tokens file', async () => {
    const result = await uiFoundationSourceAdapter.load(
      { kind: 'ui-foundation' },
      context(),
    );
    const payload = (result.payload as { payload: DesignTokensPayload })
      .payload;
    expect(payload.title).toBe('UI Foundation Design Tokens');
    expect(payload.source).toBe(UI_FOUNDATION_TOKENS_PATH);
    expect(payload.digest).toBe(sha256Hex(readFileSync(TOKENS_FILE)));
    expect(payload.motion).toHaveLength(8);
    expect(payload.brand).toHaveLength(3);
    const light = payload.themes.find((theme) => theme.id === 'light');
    const dark = payload.themes.find((theme) => theme.id === 'dark');
    expect(light?.tokens).toHaveLength(20);
    expect(dark?.tokens).toHaveLength(20);
    expect(payload.contrast).toHaveLength(190 + 190);
  });

  it('computes contrast ratios through the foundation color math', async () => {
    const result = await uiFoundationSourceAdapter.load(
      { kind: 'ui-foundation' },
      context(),
    );
    const payload = (result.payload as { payload: DesignTokensPayload })
      .payload;
    const foreground = parseCssColor('oklch(0.145 0 0)');
    const background = parseCssColor('oklch(1 0 0)');
    expect(foreground).not.toBeNull();
    expect(background).not.toBeNull();
    const expected =
      Math.round(
        contrastRatio(
          background as NonNullable<typeof background>,
          foreground as NonNullable<typeof foreground>,
        ) * 100,
      ) / 100;
    const entry = contrastEntry(
      payload.contrast,
      'light',
      '--ecoma-color-background',
      '--ecoma-color-foreground',
    );
    expect(entry.ratio).toBe(expected);
    expect(entry.ratio).toBeGreaterThan(4.5);
  });

  it('fingerprints the payload deterministically', async () => {
    const first = await uiFoundationSourceAdapter.load(
      { kind: 'ui-foundation' },
      context(),
    );
    const second = await uiFoundationSourceAdapter.load(
      { kind: 'ui-foundation' },
      context(),
    );
    expect(first.fingerprint).toBe(second.fingerprint);
    expect(first.fingerprint).toMatch(/^sha256:/u);
  });

  it('rejects a source ref of another kind', async () => {
    expect(() =>
      uiFoundationSourceAdapter.load({ kind: 'nx-graph' }, context()),
    ).toThrow(ArtifactError);
  });
});

describe('design-tokens artifact build', () => {
  it('builds, validates and sidecars a standalone token catalog', async () => {
    const outputPath = join(outDir, 'tokens.html');
    const summary = await build({
      sourceRef: { kind: 'ui-foundation' },
      outputPath,
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    const html = readFileSync(outputPath, 'utf8');
    expect(html).toContain('<title>UI Foundation Design Tokens</title>');
    expect(html).toContain('id="va-metadata"');
    expect(html).toContain('id="va-payload"');
    const sidecar = JSON.parse(readFileSync(summary.sidecarPath, 'utf8')) as {
      artifact_type: string;
      output_sha256: string;
      source_fingerprints: Record<string, string>;
      formats: { format_id: string; validated: boolean }[];
    };
    expect(sidecar.artifact_type).toBe('design-tokens');
    expect(sidecar.output_sha256).toBe(sha256Hex(readFileSync(outputPath)));
    expect(sidecar.source_fingerprints['ui-foundation']).toMatch(/^sha256:/u);
    expect(sidecar.formats[0]).toMatchObject({
      format_id: 'html',
      validated: true,
    });
  });

  it('produces byte-identical output across rebuilds', async () => {
    const firstPath = join(outDir, 'first.html');
    const secondPath = join(outDir, 'second.html');
    await build({
      sourceRef: { kind: 'ui-foundation' },
      outputPath: firstPath,
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    await build({
      sourceRef: { kind: 'ui-foundation' },
      outputPath: secondPath,
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(readFileSync(firstPath).equals(readFileSync(secondPath))).toBe(true);
  });

  it('rejects the build when the tokens file is absent', async () => {
    await expect(
      build({
        sourceRef: { kind: 'ui-foundation' },
        outputPath: join(outDir, 'missing.html'),
        formatId: 'html',
        createdAtIso: CREATED_AT,
        context: {
          workspaceRoot: join(outDir, 'empty-root'),
          log: () => undefined,
        },
      }),
    ).rejects.toThrow(/cannot read ui-foundation tokens file/);
    expect(existsSync(join(outDir, 'missing.html'))).toBe(false);
  });

  it('rejects a hand-written inline payload for the token catalog type', async () => {
    const sourcePath = join(outDir, 'tokens-inline.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'design-tokens',
        payload: {},
      }),
    );
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'tokens-inline.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-SOURCE-TYPE-DISALLOWED',
    ]);
    expect(existsSync(join(outDir, 'tokens-inline.html'))).toBe(false);
  });
});
