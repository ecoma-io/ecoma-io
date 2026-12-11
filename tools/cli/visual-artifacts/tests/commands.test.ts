import { runCommand } from 'citty';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import app from '../src/index';

let logs: string[];
let errors: string[];

async function runCli(rawArgs: string[]): Promise<void> {
  await runCommand(app, { rawArgs });
}

beforeEach(() => {
  process.exitCode = undefined;
  logs = [];
  errors = [];
  vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
    logs.push(parts.map(String).join(' '));
  });
  vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => {
    errors.push(parts.map(String).join(' '));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe('build usage validation', () => {
  it('exits 2 when the source argument is missing', async () => {
    await runCli(['build', '--out', 'map.html']);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('missing required argument: source');
  });

  it('exits 2 when the --out option is missing', async () => {
    await runCli(['build', 'source.json']);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('missing required option: --out');
  });

  it('exits 2 and rejects an --out path ending in .va.json', async () => {
    await runCli(['build', 'source.json', '--out', 'map.va.json']);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('.va.json');
    expect(errors.join('\n')).not.toContain('missing');
  });

  it('exits 2 for an unknown --source-type', async () => {
    await runCli([
      'build',
      'source.json',
      '--out',
      'map.html',
      '--source-type',
      'bogus',
    ]);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('unknown source type: bogus');
  });

  it('exits 2 when --source-type nx-graph receives a source argument', async () => {
    await runCli([
      'build',
      'source.json',
      '--out',
      'map.html',
      '--source-type',
      'nx-graph',
    ]);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('does not take a source argument');
  });

  it('exits 2 when --out and --slug are combined', async () => {
    await runCli([
      'build',
      'source.json',
      '--out',
      'map.html',
      '--slug',
      'map',
    ]);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain(
      '--out and --slug are mutually exclusive',
    );
  });

  it('exits 2 for a slug outside lowercase kebab-case', async () => {
    await runCli(['build', 'source.json', '--slug', 'System_Map']);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('invalid --slug: System_Map');
  });

  it('exits 2 for an unknown --format before any path work', async () => {
    const artifactsRoot = join(tmpdir(), 'visual-artifacts-fmt-guard');
    rmSync(artifactsRoot, { recursive: true, force: true });
    process.env.VA_ARTIFACTS_DIR = artifactsRoot;
    try {
      for (const format of ['../evil', 'va.json']) {
        await runCli([
          'build',
          'source.json',
          '--slug',
          'fmt-guard',
          '--format',
          format,
        ]);
        expect(process.exitCode).toBe(2);
        expect(errors.join('\n')).toContain(`unknown --format: ${format}`);
        expect(existsSync(artifactsRoot)).toBe(false);
      }
    } finally {
      delete process.env.VA_ARTIFACTS_DIR;
      rmSync(artifactsRoot, { recursive: true, force: true });
    }
  });
});

describe('validate and inspect usage validation', () => {
  it('exits 2 when validate has no output argument', async () => {
    await runCli(['validate']);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('missing required argument: output');
  });

  it('exits 2 when inspect has no output argument', async () => {
    await runCli(['inspect']);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('missing required argument: output');
  });
});

describe('unknown commands', () => {
  it('rejects an unknown command the citty way', async () => {
    await expect(runCli(['nope'])).rejects.toThrow(/Unknown command/u);
  });
});

describe('list command', () => {
  it('prints the registry as pretty JSON and exits 0', async () => {
    await runCli(['list']);
    expect(process.exitCode).toBeUndefined();
    const parsed = JSON.parse(logs.join('\n')) as {
      types: {
        typeId: string;
        payloadSchemaVersion: number;
      }[];
      formats: string[];
      rendererPairs: { typeId: string; formatId: string }[];
    };
    const codebaseMap = parsed.types.find(
      (type) => type.typeId === 'codebase-map',
    );
    const video = parsed.types.find((type) => type.typeId === 'video');
    expect(codebaseMap).toMatchObject({
      typeId: 'codebase-map',
      payloadSchemaVersion: 2,
    });
    expect(video).toMatchObject({ typeId: 'video', payloadSchemaVersion: 2 });
    expect(parsed.formats).toEqual(['html', 'mp4']);
    expect(parsed.rendererPairs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ typeId: 'codebase-map', formatId: 'html' }),
        expect.objectContaining({ typeId: 'design-tokens', formatId: 'html' }),
        expect.objectContaining({ typeId: 'report', formatId: 'html' }),
        expect.objectContaining({ typeId: 'video', formatId: 'mp4' }),
      ]),
    );
    expect(parsed.rendererPairs).toHaveLength(parsed.types.length);
    expect(
      parsed.rendererPairs.filter((pair) => pair.formatId === 'mp4'),
    ).toEqual([{ typeId: 'video', formatId: 'mp4' }]);
    expect(
      parsed.rendererPairs.filter((pair) => pair.formatId === 'html'),
    ).toHaveLength(parsed.types.length - 1);
  });

  it('prints compact JSON in --json mode', async () => {
    await runCli(['list', '--json']);
    expect(logs).toHaveLength(1);
    const parsed: unknown = JSON.parse(logs[0] ?? '{}');
    expect(parsed).toHaveProperty('rendererPairs');
  });
});

describe('build command full flow', () => {
  let dir: string;

  const VALID_SOURCE = {
    schema_version: 1,
    artifact_type: 'codebase-map',
    payload: {
      title: 'Command Test Map',
      nodes: [
        {
          id: 'app-a',
          label: 'app-a',
          kind: 'app',
          group: 'apps',
          description: 'An application.',
        },
        {
          id: 'lib-b',
          label: 'lib-b',
          kind: 'lib',
          group: 'libs',
          description: 'A library.',
        },
      ],
      edges: [{ from: 'app-a', to: 'lib-b', kind: 'static' }],
      layout: {
        algorithm: 'elk-layered',
        options: { 'elk.direction': 'RIGHT' },
      },
    },
  };

  const ERRORING_SOURCE = {
    schema_version: 1,
    artifact_type: 'report',
    payload: {
      title: 'Command Test Report',
      summary: 'One finding whose evidence file is missing.',
      findings: [
        {
          id: 'missing-evidence',
          title: 'Evidence file is missing',
          severity: 'high',
          status: 'confirmed',
          confidence: 'high',
          summary: 'The cited file does not exist under the workspace root.',
          evidence: [
            {
              kind: 'file',
              ref: 'tools/cli/visual-artifacts/tests/.fixtures/no-such-evidence-file.ts',
            },
          ],
        },
      ],
      sections: [
        {
          id: 'method',
          title: 'Method',
          paragraphs: ['The finding was composed to fail evidence resolution.'],
        },
      ],
    },
  };

  function writeSource(name: string, wrapper: unknown): string {
    const sourcePath = join(dir, name);
    writeFileSync(sourcePath, JSON.stringify(wrapper));
    return sourcePath;
  }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-commands-'));
    writeSource('source.json', VALID_SOURCE);
    writeSource('erroring.json', ERRORING_SOURCE);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('writes the output and sidecar and exits 0', async () => {
    const out = join(dir, 'map.html');
    await runCli(['build', join(dir, 'source.json'), '--out', out]);
    expect(process.exitCode).toBeUndefined();
    expect(logs[0]).toContain(`wrote ${out} (0 errors, 0 warnings)`);
    expect(existsSync(out)).toBe(true);
    expect(existsSync(`${out}.va.json`)).toBe(true);
    const sidecar = JSON.parse(readFileSync(`${out}.va.json`, 'utf-8')) as {
      output_sha256: string;
    };
    expect(sidecar.output_sha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('prints a compact JSON summary in --json mode', async () => {
    const out = join(dir, 'json.html');
    await runCli(['build', join(dir, 'source.json'), '--out', out, '--json']);
    expect(process.exitCode).toBeUndefined();
    expect(logs).toHaveLength(1);
    const summary = JSON.parse(logs[0] ?? '{}') as {
      written: boolean;
      outputPath: string;
      sidecarPath: string;
      findings: unknown[];
    };
    expect(summary.written).toBe(true);
    expect(summary.outputPath).toBe(out);
    expect(summary.sidecarPath).toBe(`${out}.va.json`);
    expect(summary.findings).toEqual([]);
  });

  it('reports error findings, exits 1 and writes nothing', async () => {
    const out = join(dir, 'failed.html');
    await runCli(['build', join(dir, 'erroring.json'), '--out', out]);
    expect(process.exitCode).toBe(1);
    expect(logs[0]).toContain(`not written: ${out}`);
    expect(logs.join('\n')).toContain('VA-REPORT-EVIDENCE-FILE-MISSING');
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.va.json`)).toBe(false);
  });

  it('reports drifted sources in JSON and human summaries across rebuilds', async () => {
    const out = join(dir, 'drift.html');
    const firstSource = writeSource('drift-a.json', VALID_SOURCE);
    await runCli(['build', firstSource, '--out', out, '--json']);
    const first = JSON.parse(logs[logs.length - 1] ?? '{}') as {
      written: boolean;
      driftedSources: string[];
    };
    expect(first).toMatchObject({ written: true, driftedSources: [] });
    writeSource('drift-b.json', {
      ...VALID_SOURCE,
      payload: { ...VALID_SOURCE.payload, title: 'Command Test Map Drift' },
    });
    await runCli(['build', join(dir, 'drift-b.json'), '--out', out, '--json']);
    const second = JSON.parse(logs[logs.length - 1] ?? '{}') as {
      written: boolean;
      driftedSources: string[];
    };
    expect(second.written).toBe(true);
    expect(second.driftedSources).toEqual(['inline']);
    await runCli(['build', firstSource, '--out', out]);
    expect(logs[logs.length - 1]).toContain(
      `wrote ${out} (0 errors, 0 warnings); drift: inline`,
    );
  });

  it('reports no drift when a rebuilt source differs only in line endings or trailing spaces', async () => {
    const out = join(dir, 'eol-drift.html');
    const windowsSource = writeSource('eol-a.json', VALID_SOURCE);
    await runCli(['build', windowsSource, '--out', out, '--json']);
    const first = JSON.parse(logs[logs.length - 1] ?? '{}') as {
      written: boolean;
      driftedSources: string[];
    };
    expect(first).toMatchObject({ written: true, driftedSources: [] });
    const unixWrapper = structuredClone(VALID_SOURCE) as {
      payload: { nodes: { description: string }[] };
    };
    for (const node of unixWrapper.payload.nodes) {
      node.description = `${node.description}\r\n  `;
    }
    const unixSource = join(dir, 'eol-b.json');
    writeFileSync(unixSource, JSON.stringify(unixWrapper));
    await runCli(['build', unixSource, '--out', out, '--json']);
    const second = JSON.parse(logs[logs.length - 1] ?? '{}') as {
      written: boolean;
      driftedSources: string[];
    };
    expect(second.written).toBe(true);
    expect(second.driftedSources).toEqual([]);
  });

  it('stores slug builds under a timestamped directory and detects drift across slug rebuilds', async () => {
    const artifactsRoot = join(dir, 'artifacts');
    process.env.VA_ARTIFACTS_DIR = artifactsRoot;
    vi.useFakeTimers({
      now: new Date('2026-12-09T14:32:05Z'),
      toFake: ['Date'],
    });
    try {
      const firstSource = writeSource('slug-a.json', VALID_SOURCE);
      await runCli(['build', firstSource, '--slug', 'command-map', '--json']);
      const first = JSON.parse(logs[logs.length - 1] ?? '{}') as {
        written: boolean;
        outputPath: string;
        sidecarPath: string;
        driftedSources: string[];
      };
      const firstRelative = first.outputPath.slice(artifactsRoot.length + 1);
      expect(first).toMatchObject({ written: true, driftedSources: [] });
      expect(firstRelative).toMatch(
        /^20261209T143205Z-command-map\/command-map\.html$/u,
      );
      expect(existsSync(first.sidecarPath)).toBe(true);
      writeSource('slug-b.json', {
        ...VALID_SOURCE,
        payload: { ...VALID_SOURCE.payload, title: 'Command Test Map Slug' },
      });
      vi.setSystemTime(new Date('2026-12-09T14:33:06Z'));
      await runCli([
        'build',
        join(dir, 'slug-b.json'),
        '--slug',
        'command-map',
        '--json',
      ]);
      const second = JSON.parse(logs[logs.length - 1] ?? '{}') as {
        written: boolean;
        outputPath: string;
        driftedSources: string[];
      };
      expect(second.written).toBe(true);
      expect(second.driftedSources).toEqual(['inline']);
      expect(second.outputPath.slice(artifactsRoot.length + 1)).toMatch(
        /^20261209T143306Z-command-map\/command-map\.html$/u,
      );
    } finally {
      vi.useRealTimers();
      delete process.env.VA_ARTIFACTS_DIR;
    }
  });

  it('allocates a distinct millisecond directory for a same-instant rebuild and leaves the first untouched', async () => {
    const artifactsRoot = join(dir, 'artifacts-same-instant');
    process.env.VA_ARTIFACTS_DIR = artifactsRoot;
    vi.useFakeTimers({
      now: new Date('2026-12-09T16:00:00Z'),
      toFake: ['Date'],
    });
    try {
      const source = writeSource('same-instant.json', VALID_SOURCE);
      await runCli(['build', source, '--slug', 'same-instant-map', '--json']);
      const first = JSON.parse(logs[logs.length - 1] ?? '{}') as {
        outputPath: string;
      };
      expect(first.outputPath).toMatch(
        /20261209T160000Z-same-instant-map\/same-instant-map\.html$/u,
      );
      const firstOutput = readFileSync(first.outputPath);
      const firstSidecar = readFileSync(`${first.outputPath}.va.json`);
      await runCli(['build', source, '--slug', 'same-instant-map', '--json']);
      const second = JSON.parse(logs[logs.length - 1] ?? '{}') as {
        outputPath: string;
      };
      expect(dirname(second.outputPath)).not.toBe(dirname(first.outputPath));
      expect(second.outputPath).toMatch(
        /20261209T160000\.000Z-same-instant-map\/same-instant-map\.html$/u,
      );
      expect(readFileSync(first.outputPath)).toEqual(firstOutput);
      expect(readFileSync(`${first.outputPath}.va.json`)).toEqual(firstSidecar);
    } finally {
      vi.useRealTimers();
      delete process.env.VA_ARTIFACTS_DIR;
    }
  });

  it('fails a rebuild with exit 2 and keeps the previous pair when the sidecar path cannot be read', async () => {
    const out = join(dir, 'fault.html');
    await runCli(['build', join(dir, 'source.json'), '--out', out]);
    const published = readFileSync(out);
    unlinkSync(`${out}.va.json`);
    mkdirSync(`${out}.va.json`);
    try {
      await runCli(['build', join(dir, 'source.json'), '--out', out]);
      expect(process.exitCode).toBe(2);
      expect(errors.join('\n')).toContain('cannot read sidecar file');
      expect(readFileSync(out)).toEqual(published);
      expect(readdirSync(dir).filter((name) => name.includes('.tmp-'))).toEqual(
        [],
      );
    } finally {
      rmSync(`${out}.va.json`, { recursive: true, force: true });
    }
  });

  it('leaves no valid pair behind when the output path cannot be replaced during publication', async () => {
    const out = join(dir, 'publish-fault.html');
    await runCli(['build', join(dir, 'source.json'), '--out', out]);
    rmSync(out);
    mkdirSync(out);
    await runCli(['build', join(dir, 'source.json'), '--out', out]);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('cannot publish output file');
    expect(existsSync(`${out}.va.json`)).toBe(false);
    expect(statSync(out).isDirectory()).toBe(true);
    expect(readdirSync(dir).filter((name) => name.includes('.tmp-'))).toEqual(
      [],
    );
  });
});

describe('validate command full flow', () => {
  let dir: string;
  let sourcePath: string;

  async function freshBuild(name: string): Promise<string> {
    const out = join(dir, name);
    await runCli(['build', sourcePath, '--out', out]);
    logs = [];
    return out;
  }

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-validate-'));
    sourcePath = join(dir, 'source.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'codebase-map',
        payload: {
          title: 'Validate Test Map',
          nodes: [
            {
              id: 'lib-b',
              label: 'lib-b',
              kind: 'lib',
              group: 'libs',
              description: 'A library.',
            },
          ],
          edges: [],
          layout: { algorithm: 'elk-layered', options: {} },
        },
      }),
    );
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('validates a fresh build with exit 0 and no output', async () => {
    const out = await freshBuild('fresh.html');
    process.exitCode = undefined;
    logs = [];
    await runCli(['validate', out]);
    expect(process.exitCode).toBeUndefined();
    expect(logs).toEqual([]);
  });

  it('reports a tampered CSP with exit 1 in --json mode', async () => {
    const out = await freshBuild('tampered-json.html');
    const tampered = join(dir, 'tampered-copy.html');
    copyFileSync(out, tampered);
    copyFileSync(`${out}.va.json`, `${tampered}.va.json`);
    writeFileSync(
      tampered,
      readFileSync(tampered, 'utf-8').replaceAll(
        '&#39;none&#39;',
        '&#39;self&#39;',
      ),
    );
    await runCli(['validate', tampered, '--json']);
    expect(process.exitCode).toBe(1);
    expect(logs).toHaveLength(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      valid: boolean;
      findings: { code: string; severity: string }[];
    };
    expect(report.valid).toBe(false);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-HTML-CSP-MISMATCH',
      'VA-SIDECAR-HASH-MISMATCH',
    ]);
    expect(report.findings[0]?.severity).toBe('error');
  });

  it('prints findings as formatted lines without --json', async () => {
    const out = await freshBuild('tampered-pretty.html');
    const tampered = join(dir, 'tampered-pretty-copy.html');
    copyFileSync(out, tampered);
    copyFileSync(`${out}.va.json`, `${tampered}.va.json`);
    writeFileSync(
      tampered,
      readFileSync(tampered, 'utf-8').replaceAll(
        '&#39;none&#39;',
        '&#39;self&#39;',
      ),
    );
    await runCli(['validate', tampered]);
    expect(process.exitCode).toBe(1);
    expect(logs.join('\n')).toMatch(
      /meta\[content\]: error VA-HTML-CSP-MISMATCH: /u,
    );
  });

  it('reports a missing sidecar with exit 1', async () => {
    const out = await freshBuild('missing-sidecar.html');
    unlinkSync(`${out}.va.json`);
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      findings: { code: string; path: string }[];
    };
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-SIDECAR-MISSING',
    ]);
    expect(report.findings[0]?.path).toBe(`${out}.va.json`);
  });

  it('reports an unparsable sidecar as VA-SIDECAR-INVALID', async () => {
    const out = await freshBuild('unparsable-sidecar.html');
    writeFileSync(`${out}.va.json`, 'not json');
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      findings: { code: string }[];
    };
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-SIDECAR-INVALID',
    ]);
  });

  it('reports sidecar static metadata that differs from the embedded metadata', async () => {
    const out = await freshBuild('mismatched-sidecar.html');
    const sidecar = JSON.parse(readFileSync(`${out}.va.json`, 'utf-8')) as {
      generator_version: string;
    };
    sidecar.generator_version = '0.0.0-other';
    writeFileSync(`${out}.va.json`, JSON.stringify(sidecar));
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      findings: { code: string; message: string }[];
    };
    expect(report.findings[0]?.code).toBe('VA-SIDECAR-METADATA-MISMATCH');
    expect(report.findings[0]?.message).toContain('generator_version');
  });

  it('reports an edited sidecar as VA-SIDECAR-SEAL-MISMATCH with exit 1', async () => {
    const out = await freshBuild('resealed-sidecar.html');
    const sidecar = JSON.parse(readFileSync(`${out}.va.json`, 'utf-8')) as {
      created_at: string;
    };
    sidecar.created_at = '2020-01-01T00:00:00.000Z';
    writeFileSync(`${out}.va.json`, JSON.stringify(sidecar));
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      valid: boolean;
      findings: { code: string; severity: string; message: string }[];
    };
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-SIDECAR-SEAL-MISMATCH',
    ]);
    expect(report.findings[0]?.severity).toBe('error');
    expect(report.findings[0]?.message).toContain(
      'the sidecar changed after it was written',
    );
  });

  it('accepts an unsealed legacy sidecar with a warning and exit 0', async () => {
    const out = await freshBuild('unsealed-sidecar.html');
    const sidecar = JSON.parse(
      readFileSync(`${out}.va.json`, 'utf-8'),
    ) as Record<string, unknown>;
    delete sidecar.sidecar_seal;
    writeFileSync(`${out}.va.json`, JSON.stringify(sidecar));
    process.exitCode = undefined;
    logs = [];
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBeUndefined();
    const report = JSON.parse(logs[0] ?? '{}') as {
      valid: boolean;
      findings: { code: string; severity: string }[];
    };
    expect(report.valid).toBe(true);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-SIDECAR-UNSEALED',
    ]);
    expect(report.findings[0]?.severity).toBe('warning');
  });

  it('reports output bytes replaced after the build as VA-SIDECAR-HASH-MISMATCH with exit 1', async () => {
    const out = await freshBuild('stale-pair.html');
    writeFileSync(out, '<html>not the built bytes</html>');
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      findings: { code: string; message: string }[];
    };
    const hashFinding = report.findings.find(
      (finding) => finding.code === 'VA-SIDECAR-HASH-MISMATCH',
    );
    expect(hashFinding?.message).toMatch(
      /does not match the hash [0-9a-f]{64} of the output bytes/u,
    );
  });

  it('reports a legacy sidecar without output_sha256 as an unbindable pair', async () => {
    const out = await freshBuild('legacy-sidecar.html');
    const sidecar = JSON.parse(
      readFileSync(`${out}.va.json`, 'utf-8'),
    ) as Record<string, unknown>;
    delete sidecar.output_sha256;
    writeFileSync(`${out}.va.json`, JSON.stringify(sidecar));
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      findings: { code: string; message: string }[];
    };
    const hashFinding = report.findings.find(
      (finding) => finding.code === 'VA-SIDECAR-HASH-MISMATCH',
    );
    expect(hashFinding?.message).toContain('does not record output_sha256');
  });

  it('reports a sidecar recording a different output_sha256 with exit 1', async () => {
    const out = await freshBuild('wrong-hash.html');
    const sidecar = JSON.parse(readFileSync(`${out}.va.json`, 'utf-8')) as {
      output_sha256: string;
    };
    sidecar.output_sha256 = 'b'.repeat(64);
    writeFileSync(`${out}.va.json`, JSON.stringify(sidecar));
    await runCli(['validate', out, '--json']);
    expect(process.exitCode).toBe(1);
    const report = JSON.parse(logs[0] ?? '{}') as {
      findings: { code: string; message: string }[];
    };
    const hashFinding = report.findings.find(
      (finding) => finding.code === 'VA-SIDECAR-HASH-MISMATCH',
    );
    expect(hashFinding?.message).toContain(
      `sidecar output_sha256 ${'b'.repeat(64)} does not match`,
    );
  });

  it('exits 2 when the output file is unreadable', async () => {
    await runCli(['validate', join(dir, 'absent.html')]);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('cannot read');
  });
});

describe('evidence freshness flow', () => {
  const workspaceRoot = process.cwd();
  const dirs: string[] = [];

  function citedReportSource(evidencePath: string): Record<string, unknown> {
    return {
      schema_version: 1,
      artifact_type: 'report',
      payload: {
        title: 'Freshness Test Report',
        summary: 'One finding backed by a workspace file that may drift.',
        findings: [
          {
            id: 'cited-file',
            title: 'Cited file finding',
            severity: 'high',
            status: 'confirmed',
            confidence: 'high',
            summary: 'The cited workspace file backs this finding.',
            evidence: [
              { kind: 'file', ref: evidencePath, path: evidencePath, line: 1 },
            ],
          },
        ],
        sections: [
          {
            id: 'method',
            title: 'Method',
            paragraphs: ['The finding was composed to exercise freshness.'],
          },
        ],
      },
    };
  }

  async function buildCitedReport(
    fileContent: string,
  ): Promise<{ out: string; evidencePath: string; relative: string }> {
    const tmpRoot = join(workspaceRoot, 'tmp');
    mkdirSync(tmpRoot, { recursive: true });
    const dir = mkdtempSync(join(tmpRoot, 'va-freshness-'));
    dirs.push(dir);
    const evidencePath = join(dir, 'probe.txt');
    writeFileSync(evidencePath, fileContent);
    const relativePath = relative(workspaceRoot, evidencePath);
    const sourcePath = join(dir, 'source.json');
    writeFileSync(sourcePath, JSON.stringify(citedReportSource(relativePath)));
    const out = join(dir, 'report.html');
    await runCli(['build', sourcePath, '--out', out, '--json']);
    expect(process.exitCode).toBeUndefined();
    const summary = JSON.parse(logs[logs.length - 1] ?? '{}') as {
      written: boolean;
    };
    expect(summary.written).toBe(true);
    return { out, evidencePath, relative: relativePath };
  }

  type ValidateReport = {
    valid: boolean;
    evidenceFreshness: {
      checked: number;
      stale: number;
      missing: number;
    } | null;
    findings: { code: string; severity: string; message: string }[];
  };

  async function validateFreshness(out: string): Promise<ValidateReport> {
    process.exitCode = undefined;
    logs = [];
    await runCli(['validate', out, '--json', '--check-freshness']);
    return JSON.parse(logs[0] ?? '{}') as ValidateReport;
  }

  afterAll(() => {
    for (const dir of dirs.reverse()) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('records evidence fingerprints for the cited file and validates fresh', async () => {
    const { out, relative } = await buildCitedReport('original\n');
    const sidecar = JSON.parse(readFileSync(`${out}.va.json`, 'utf-8')) as {
      evidence_fingerprints: Record<string, string>;
      sidecar_seal: string;
    };
    expect(Object.keys(sidecar.evidence_fingerprints)).toEqual([relative]);
    expect(sidecar.evidence_fingerprints[relative]).toMatch(/^[0-9a-f]{64}$/u);
    const report = await validateFreshness(out);
    expect(process.exitCode).toBeUndefined();
    expect(report.valid).toBe(true);
    expect(report.findings).toEqual([]);
    expect(report.evidenceFreshness).toMatchObject({
      checked: 1,
      stale: 0,
      missing: 0,
    });
  });

  it('reports a changed cited file as VA-EVIDENCE-FRESHNESS-STALE with exit 0', async () => {
    const { out, evidencePath, relative } =
      await buildCitedReport('original\n');
    writeFileSync(evidencePath, 'changed content\n');
    const report = await validateFreshness(out);
    expect(process.exitCode).toBeUndefined();
    expect(report.valid).toBe(true);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-EVIDENCE-FRESHNESS-STALE',
    ]);
    expect(report.findings[0]?.severity).toBe('warning');
    expect(report.findings[0]?.message).toContain(relative);
    expect(report.evidenceFreshness).toMatchObject({
      checked: 1,
      stale: 1,
      missing: 0,
    });
  });

  it('reports a deleted cited file as VA-EVIDENCE-FRESHNESS-MISSING with exit 0', async () => {
    const { out, evidencePath } = await buildCitedReport('original\n');
    unlinkSync(evidencePath);
    const report = await validateFreshness(out);
    expect(process.exitCode).toBeUndefined();
    expect(report.valid).toBe(true);
    expect(report.findings.map((finding) => finding.code)).toEqual([
      'VA-EVIDENCE-FRESHNESS-MISSING',
    ]);
    expect(report.findings[0]?.message).toContain('no longer exists');
    expect(report.evidenceFreshness).toMatchObject({
      checked: 1,
      stale: 0,
      missing: 1,
    });
  });

  it('prints a freshness summary line without --json', async () => {
    const { out, evidencePath } = await buildCitedReport('original\n');
    writeFileSync(evidencePath, 'changed content\n');
    process.exitCode = undefined;
    logs = [];
    await runCli(['validate', out, '--check-freshness']);
    expect(process.exitCode).toBeUndefined();
    expect(logs.join('\n')).toContain(
      'evidence freshness: 1 checked, 1 stale, 0 missing',
    );
  });
});

describe('inspect command full flow', () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'visual-artifacts-inspect-'));
    const sourcePath = join(dir, 'source.json');
    writeFileSync(
      sourcePath,
      JSON.stringify({
        schema_version: 1,
        artifact_type: 'codebase-map',
        payload: {
          title: 'Inspect Test Map',
          nodes: [],
          edges: [],
          layout: { algorithm: 'elk-layered', options: {} },
        },
      }),
    );
    return runCli(['build', sourcePath, '--out', join(dir, 'map.html')]);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('prints pretty JSON with metadata and sidecar summary', async () => {
    const out = join(dir, 'map.html');
    await runCli(['inspect', out]);
    expect(process.exitCode).toBeUndefined();
    const report = JSON.parse(logs.join('\n')) as {
      outputPath: string;
      metadata: { artifact_type: string };
      sidecar: { path: string; state: string; metadata: unknown };
    };
    expect(report.outputPath).toBe(out);
    expect(report.metadata.artifact_type).toBe('codebase-map');
    expect(report.sidecar.path).toBe(`${out}.va.json`);
    expect(report.sidecar.state).toBe('valid');
    expect(report.sidecar.metadata).not.toBeNull();
  });

  it('prints compact JSON in --json mode', async () => {
    await runCli(['inspect', join(dir, 'map.html'), '--json']);
    expect(logs).toHaveLength(1);
    const parsed: unknown = JSON.parse(logs[0] ?? '{}');
    expect(parsed).toHaveProperty('sidecar');
  });

  it('reports an invalid sidecar with its reason', async () => {
    const built = join(dir, 'map.html');
    const out = join(dir, 'invalid-sidecar.html');
    copyFileSync(built, out);
    copyFileSync(`${built}.va.json`, `${out}.va.json`);
    writeFileSync(`${out}.va.json`, 'not json');
    await runCli(['inspect', out]);
    expect(process.exitCode).toBeUndefined();
    const report = JSON.parse(logs.join('\n')) as {
      sidecar: { state: string; reason: string | null; metadata: unknown };
    };
    expect(report.sidecar.state).toBe('invalid');
    expect(report.sidecar.reason).toContain('not valid JSON');
    expect(report.sidecar.metadata).toBeNull();
  });

  it('reports a missing sidecar as state missing and still exits 0', async () => {
    const built = join(dir, 'map.html');
    const out = join(dir, 'no-sidecar.html');
    copyFileSync(built, out);
    await runCli(['inspect', out, '--json']);
    expect(process.exitCode).toBeUndefined();
    const report = JSON.parse(logs[0] ?? '{}') as {
      sidecar: { state: string };
    };
    expect(report.sidecar.state).toBe('missing');
  });

  it('exits 2 when the output file is unreadable', async () => {
    await runCli(['inspect', join(dir, 'absent.html')]);
    expect(process.exitCode).toBe(2);
    expect(errors.join('\n')).toContain('cannot read');
  });
});
