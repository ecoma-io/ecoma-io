import { createHash } from 'node:crypto';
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

import { fingerprint } from '../src/domain/canonical';
import { build } from '../src/domain/build';
import {
  defineArtifactType,
  registerArtifactType,
  registerRenderer,
  registerSourceAdapter,
  registerValidator,
} from '../src/domain/registry';
import type { RenderContext } from '../src/domain/types';
import type { SchemaObject } from 'ajv/dist/types';
import { CANONICAL_CSP } from '../src/domain/html';
import { GENERATOR_VERSION } from '../src/domain/versions';
import { inlineSourceAdapter } from '../src/sources/inline';
import { htmlOutputValidator } from '../src/validators/html';

const NO_VALIDATE_TYPE = 'test-novalidate';
const SUCCESS_TYPE = 'test-success';
const MISMATCH_TYPE = 'test-format-mismatch';
const WARNINGS_TYPE = 'test-warnings';
const GATED_TYPE = 'test-gated-source';
const STUB_FORMAT = 'stub-format';
const WARN_FORMAT = 'stub-warn-format';

const STUB_SCHEMA: SchemaObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
};

registerSourceAdapter(inlineSourceAdapter);
registerArtifactType(
  defineArtifactType({
    typeId: NO_VALIDATE_TYPE,
    payloadSchema: STUB_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [],
  }),
);
const observedVerifyUrls: (boolean | undefined)[] = [];

registerArtifactType(
  defineArtifactType({
    typeId: SUCCESS_TYPE,
    payloadSchema: STUB_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [],
    contentChecks: [
      {
        id: 'capture-verify-urls',
        check: (_payload, contentContext) => {
          observedVerifyUrls.push(contentContext.verifyUrls);
          return [];
        },
      },
    ],
  }),
);
registerArtifactType(
  defineArtifactType({
    typeId: GATED_TYPE,
    payloadSchema: STUB_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [],
    requiredSourceTypes: ['git-pr'],
  }),
);
registerArtifactType(
  defineArtifactType({
    typeId: MISMATCH_TYPE,
    payloadSchema: STUB_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [],
  }),
);
registerArtifactType(
  defineArtifactType({
    typeId: WARNINGS_TYPE,
    payloadSchema: STUB_SCHEMA,
    payloadSchemaVersion: 1,
    fixtures: [],
  }),
);
registerRenderer({
  typeId: MISMATCH_TYPE,
  formatId: 'html',
  render: () =>
    Promise.resolve({
      formatId: 'stub-other',
      bytes: new TextEncoder().encode('<html></html>'),
      sidecarPatch: {},
    }),
});
registerRenderer({
  typeId: WARNINGS_TYPE,
  formatId: WARN_FORMAT,
  render: () =>
    Promise.resolve({
      formatId: WARN_FORMAT,
      bytes: new TextEncoder().encode('<html></html>'),
      sidecarPatch: {},
    }),
});
registerRenderer({
  typeId: NO_VALIDATE_TYPE,
  formatId: STUB_FORMAT,
  render: () =>
    Promise.resolve({
      formatId: STUB_FORMAT,
      bytes: new TextEncoder().encode('<!DOCTYPE html><html></html>'),
      sidecarPatch: {},
    }),
});
registerRenderer({
  typeId: SUCCESS_TYPE,
  formatId: 'html',
  render: (payload: unknown, context: RenderContext) => {
    const title = (payload as { title: string }).title;
    const metadata = {
      schema_version: context.schemaVersion,
      artifact_type: context.artifactType,
      generator: 'visual-artifacts',
      generator_version: context.generatorVersion,
      payload_schema_version: context.payloadSchemaVersion,
    };
    const html = [
      '<!DOCTYPE html>',
      '<html lang="en">',
      '  <head>',
      '    <meta charset="utf-8" />',
      `    <meta http-equiv="Content-Security-Policy" content="${CANONICAL_CSP.replace(/'/gu, '&#39;')}">`,
      `    <title>${title}</title>`,
      '    <script type="application/json" id="va-metadata">',
      `      ${JSON.stringify(metadata)}`,
      '    </script>',
      '  </head>',
      '  <body>',
      '    <div id="va-root"></div>',
      '    <script type="application/json" id="va-payload">',
      `      ${JSON.stringify(payload)}`,
      '    </script>',
      '    <script>var initialized = true;</script>',
      '  </body>',
      '</html>',
      '',
    ].join('\n');
    return Promise.resolve({
      formatId: 'html',
      bytes: new TextEncoder().encode(html),
      sidecarPatch: { custom_note: 'from-renderer' },
    });
  },
});
registerValidator({
  formatId: STUB_FORMAT,
  validate: () => [
    {
      code: 'VA-STUB-ERROR',
      severity: 'error',
      message: 'stub validator always fails',
    },
  ],
});
registerValidator({
  formatId: WARN_FORMAT,
  validate: () => [
    {
      code: 'VA-STUB-WARNING',
      severity: 'warning',
      message: 'stub validator warns',
    },
  ],
});
registerValidator(htmlOutputValidator);

const CREATED_AT = '2026-12-09T10:00:00.000Z';
let outDir: string;

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'visual-artifacts-build-'));
});

afterAll(() => {
  rmSync(outDir, { recursive: true, force: true });
});

function context(): { workspaceRoot: string; log: () => undefined } {
  return { workspaceRoot: outDir, log: () => undefined };
}

function writeSource(name: string, wrapper: unknown): string {
  const sourcePath = join(outDir, name);
  writeFileSync(sourcePath, JSON.stringify(wrapper));
  return sourcePath;
}

describe('domain build with error findings', () => {
  it('does not write output or sidecar when the validator reports an error', async () => {
    const sourcePath = writeSource('novalidate.json', {
      schema_version: 1,
      artifact_type: NO_VALIDATE_TYPE,
      payload: { anything: true },
    });
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'novalidate.out'),
      formatId: STUB_FORMAT,
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-STUB-ERROR',
    ]);
    expect(existsSync(join(outDir, 'novalidate.out'))).toBe(false);
    expect(existsSync(join(outDir, 'novalidate.out.va.json'))).toBe(false);
  });

  it('counts the error in the summary while keeping the exit-code-relevant flag on written', async () => {
    const sourcePath = writeSource('novalidate2.json', {
      schema_version: 1,
      artifact_type: NO_VALIDATE_TYPE,
      payload: {},
    });
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'novalidate2.out'),
      formatId: STUB_FORMAT,
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(false);
    expect(summary.sidecarPath).toBe(join(outDir, 'novalidate2.out.va.json'));
    expect(summary.sourceFingerprints.inline).toMatch(/^sha256:[0-9a-f]{64}$/u);
  });
});

describe('domain build success path', () => {
  it('writes output and sidecar with the stub renderer patch merged', async () => {
    const sourcePath = writeSource('success.json', {
      schema_version: 1,
      artifact_type: SUCCESS_TYPE,
      payload: { title: 'Stub' },
    });
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'success.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(true);
    expect(summary.findings).toEqual([]);
    expect(existsSync(join(outDir, 'success.html'))).toBe(true);
    const sidecar = JSON.parse(
      readFileSync(join(outDir, 'success.html.va.json'), 'utf-8'),
    ) as {
      schema_version: number;
      artifact_type: string;
      generator: string;
      generator_version: string;
      payload_schema_version: number;
      created_at: string;
      output: string;
      output_sha256: string;
      custom_note: string;
      source_fingerprints: { inline: string };
      sources: { source_type: string; ref: Record<string, unknown> }[];
      formats: {
        format_id: string;
        validated: boolean;
        findings_summary: { errors: number; warnings: number };
      }[];
    };
    expect(sidecar).toMatchObject({
      schema_version: 1,
      artifact_type: SUCCESS_TYPE,
      generator: 'visual-artifacts',
      generator_version: GENERATOR_VERSION,
      payload_schema_version: 1,
      created_at: CREATED_AT,
      output: 'success.html',
      custom_note: 'from-renderer',
      sources: [
        { source_type: 'inline', ref: { kind: 'inline', path: sourcePath } },
      ],
      formats: [
        {
          format_id: 'html',
          validated: true,
          findings_summary: { errors: 0, warnings: 0 },
        },
      ],
    });
    expect(sidecar.source_fingerprints.inline).toMatch(/^sha256:/u);
    expect(sidecar.output_sha256).toMatch(/^[0-9a-f]{64}$/u);
    expect(sidecar.output_sha256).toBe(
      createHash('sha256')
        .update(readFileSync(join(outDir, 'success.html')))
        .digest('hex'),
    );
  });

  it('fingerprints the canonicalized source wrapper', async () => {
    const wrapper = {
      schema_version: 1,
      artifact_type: SUCCESS_TYPE,
      payload: { title: 'Stub' },
    };
    const sourcePath = writeSource('fingerprint.json', wrapper);
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'fingerprint.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.sourceFingerprints.inline).toBe(fingerprint(wrapper));
  });
});

describe('domain build drift reporting', () => {
  const WRAPPER = {
    schema_version: 1,
    artifact_type: SUCCESS_TYPE,
    payload: { title: 'Drift' },
  };

  function driftBuild(
    sourcePath: string,
    outputPath: string,
    formatId = 'html',
  ): ReturnType<typeof build> {
    return build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath,
      formatId,
      createdAtIso: CREATED_AT,
      context: context(),
    });
  }

  it('reports no drift on the first build and on an unchanged rebuild', async () => {
    const sourcePath = writeSource('drift-same.json', WRAPPER);
    const outputPath = join(outDir, 'drift-same.html');
    const first = await driftBuild(sourcePath, outputPath);
    expect(first.driftedSources).toEqual([]);
    const second = await driftBuild(sourcePath, outputPath);
    expect(second.written).toBe(true);
    expect(second.driftedSources).toEqual([]);
  });

  it('reports the inline source as drifted after the source content changes', async () => {
    const sourcePath = writeSource('drift-change.json', WRAPPER);
    const outputPath = join(outDir, 'drift-change.html');
    const first = await driftBuild(sourcePath, outputPath);
    expect(first.driftedSources).toEqual([]);
    writeSource('drift-change.json', {
      ...WRAPPER,
      payload: { title: 'Drift After' },
    });
    const second = await driftBuild(sourcePath, outputPath);
    expect(second.written).toBe(true);
    expect(second.driftedSources).toEqual(['inline']);
  });

  it('skips drift when the pre-existing sidecar is unparsable', async () => {
    const sourcePath = writeSource('drift-broken.json', WRAPPER);
    const outputPath = join(outDir, 'drift-broken.html');
    await driftBuild(sourcePath, outputPath);
    writeFileSync(join(outDir, 'drift-broken.html.va.json'), 'not json');
    const second = await driftBuild(sourcePath, outputPath);
    expect(second.written).toBe(true);
    expect(second.driftedSources).toEqual([]);
  });

  it('reports drift also when validator errors prevent the write', async () => {
    const successSource = writeSource('drift-error-success.json', WRAPPER);
    const outputPath = join(outDir, 'drift-error.html');
    await driftBuild(successSource, outputPath);
    const failSource = writeSource('drift-error-fail.json', {
      schema_version: 1,
      artifact_type: NO_VALIDATE_TYPE,
      payload: {},
    });
    const failing = await driftBuild(failSource, outputPath, STUB_FORMAT);
    expect(failing.written).toBe(false);
    expect(failing.driftedSources).toEqual(['inline']);
  });
});

describe('domain build renderer contract', () => {
  it('rejects a renderer that returns output for a different format', async () => {
    const sourcePath = writeSource('mismatch.json', {
      schema_version: 1,
      artifact_type: MISMATCH_TYPE,
      payload: {},
    });
    await expect(
      build({
        sourceRef: { kind: 'inline', path: sourcePath },
        outputPath: join(outDir, 'mismatch.out'),
        formatId: 'html',
        createdAtIso: CREATED_AT,
        context: context(),
      }),
    ).rejects.toThrow(/produced output for format stub-other/u);
    expect(existsSync(join(outDir, 'mismatch.out'))).toBe(false);
  });
});

describe('domain build warnings summary', () => {
  it('writes the artifact and counts warnings in the sidecar summary', async () => {
    const sourcePath = writeSource('warnings.json', {
      schema_version: 1,
      artifact_type: WARNINGS_TYPE,
      payload: {},
    });
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'warnings.html'),
      formatId: WARN_FORMAT,
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(true);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-STUB-WARNING',
    ]);
    const sidecar = JSON.parse(
      readFileSync(join(outDir, 'warnings.html.va.json'), 'utf-8'),
    ) as {
      formats: { findings_summary: { errors: number; warnings: number } }[];
    };
    expect(sidecar.formats[0]?.findings_summary).toEqual({
      errors: 0,
      warnings: 1,
    });
  });
});

describe('domain build version guard', () => {
  it('rejects a source wrapper with an unsupported schema version', async () => {
    const sourcePath = writeSource('future.json', {
      schema_version: 2,
      artifact_type: SUCCESS_TYPE,
      payload: {},
    });
    await expect(
      build({
        sourceRef: { kind: 'inline', path: sourcePath },
        outputPath: join(outDir, 'future.html'),
        formatId: 'html',
        createdAtIso: CREATED_AT,
        context: context(),
      }),
    ).rejects.toThrow(/schema version 2 is not supported/u);
    expect(existsSync(join(outDir, 'future.html'))).toBe(false);
  });
});

describe('domain build source-type gate', () => {
  it('rejects a payload built through a source type the artifact type disallows', async () => {
    const sourcePath = writeSource('gated.json', {
      schema_version: 1,
      artifact_type: GATED_TYPE,
      payload: {},
    });
    const summary = await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'gated.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      context: context(),
    });
    expect(summary.written).toBe(false);
    expect(summary.findings.map((finding) => finding.code)).toEqual([
      'VA-SOURCE-TYPE-DISALLOWED',
    ]);
    expect(existsSync(join(outDir, 'gated.html'))).toBe(false);
  });

  it('threads the verifyUrls flag into content checks', async () => {
    observedVerifyUrls.length = 0;
    const sourcePath = writeSource('verify-urls.json', {
      schema_version: 1,
      artifact_type: SUCCESS_TYPE,
      payload: { title: 'Verify urls', body: 'x' },
    });
    await build({
      sourceRef: { kind: 'inline', path: sourcePath },
      outputPath: join(outDir, 'verify-urls.html'),
      formatId: 'html',
      createdAtIso: CREATED_AT,
      verifyUrls: true,
      context: context(),
    });
    expect(observedVerifyUrls).toEqual([true]);
  });
});
