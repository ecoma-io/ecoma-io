import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { bundledCliPath } from './helpers/cli-bundle';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const CLI_ENTRY = join(WORKSPACE_ROOT, 'tools/cli/visual-artifacts/index.ts');

interface RunResult {
  status: number;
  stdout: string;
  stderr: string;
}

const STUB_SCRIPT = `#!/usr/bin/env node
import fs from 'node:fs';
const scenario = JSON.parse(
  fs.readFileSync(process.env.HYPERFRAMES_STUB_SCRIPT, 'utf8'),
);
process.stdout.write(scenario.stdout);
if (scenario.stderr !== '') process.stderr.write(scenario.stderr);
process.exit(scenario.exit);
`;

function runCli(args: string[], env: Record<string, string>): RunResult {
  try {
    const stdout = execFileSync(
      process.execPath,
      [bundledCliPath(CLI_ENTRY), ...args],
      {
        cwd: WORKSPACE_ROOT,
        encoding: 'utf-8',
        env: { ...process.env, ...env },
      },
    );
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    const failure = error as {
      status?: number;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    return {
      status: failure.status ?? -1,
      stdout: failure.stdout ?? '',
      stderr: failure.stderr ?? failure.message ?? '',
    };
  }
}

let workspace: string;
let stubPath: string;
let scenarioPath: string;

function scenario(stdout: string, exit = 0): void {
  writeFileSync(
    scenarioPath,
    `${JSON.stringify({ stdout, exit, stderr: '' })}\n`,
  );
}

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), 'visual-artifacts-narration-'));
  stubPath = join(workspace, 'engine-stub.mjs');
  scenarioPath = join(workspace, 'scenario.json');
  writeFileSync(stubPath, STUB_SCRIPT);
  chmodSync(stubPath, 0o755);
});

afterAll(() => {
  rmSync(workspace, { recursive: true, force: true });
});

const stubEnv = () => ({
  VA_HYPERFRAMES_BIN: stubPath,
  HYPERFRAMES_STUB_SCRIPT: scenarioPath,
});

const TTS_OK =
  '{"ok":true,"voice":"af_heart","speed":1,"lang":"en-us","langApplied":true,"durationSeconds":2.261,"outputPath":"OUT"}\n';

const TRANSCRIPT_OK =
  '{"ok":true,"language":"en","duration":2.26,"words":[{"word":"Hello","start":0.1,"end":0.4}]}\n';

describe('narrate command', () => {
  it('writes narration and reports the engine result', () => {
    scenario(TTS_OK.replaceAll('OUT', join(workspace, 'clip.wav')));
    const result = runCli(
      ['narrate', 'Hello there', '--out', join(workspace, 'clip.wav')],
      stubEnv(),
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `wrote ${join(workspace, 'clip.wav')} (voice af_heart, 2.261 s)`,
    );
  });

  it('prints a canonical json document with --json', () => {
    scenario(TTS_OK.replaceAll('OUT', join(workspace, 'clip.wav')));
    const result = runCli(
      [
        'narrate',
        'Hello there',
        '--out',
        join(workspace, 'clip.wav'),
        '--json',
      ],
      stubEnv(),
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      voice: 'af_heart',
      speed: 1,
      lang: 'en-us',
      durationSeconds: 2.261,
      outputPath: join(workspace, 'clip.wav'),
    });
  });

  it('rejects a text and a text file together', () => {
    const script = join(workspace, 'script.txt');
    writeFileSync(script, 'Hello\n');
    const result = runCli(
      [
        'narrate',
        'Hello',
        '--text-file',
        script,
        '--out',
        join(workspace, 'a.wav'),
      ],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not both');
  });

  it('rejects a missing script', () => {
    const result = runCli(
      ['narrate', '--out', join(workspace, 'a.wav')],
      stubEnv(),
    );
    expect(result.stderr).toContain('text to speak');
    expect(result.status).toBe(2);
  });

  it('rejects a sidecar output path', () => {
    const result = runCli(
      ['narrate', 'Hello', '--out', join(workspace, 'a.va.json')],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('.va.json');
  });

  it('rejects a non-positive speed', () => {
    const result = runCli(
      ['narrate', 'Hello', '--out', join(workspace, 'a.wav'), '--speed', '0'],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--speed');
  });

  it('surfaces an engine failure with the python hint', () => {
    scenario(
      '{"ok":false,"error":{"code":"runtime_error","message":"kokoro-onnx is not installed"}}\n',
    );
    const result = runCli(
      ['narrate', 'Hello', '--out', join(workspace, 'a.wav')],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('kokoro-onnx is not installed');
    expect(result.stderr).toContain('HYPERFRAMES_PYTHON');
  });
});

describe('transcribe command', () => {
  it('relays the engine transcript verbatim', () => {
    scenario(TRANSCRIPT_OK);
    const input = join(workspace, 'clip.wav');
    writeFileSync(input, 'fake wav bytes');
    const result = runCli(['transcribe', input], stubEnv());
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(TRANSCRIPT_OK);
  });

  it('propagates a structured engine failure with its exit code', () => {
    scenario(
      '{"ok":false,"skipped":true,"reason":"whisper_unavailable","install":"hyperframes models install parakeet"}\n',
      1,
    );
    const input = join(workspace, 'clip.wav');
    const result = runCli(['transcribe', input], stubEnv());
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('whisper_unavailable');
  });

  it('rejects an unknown engine', () => {
    const result = runCli(
      ['transcribe', join(workspace, 'clip.wav'), '--engine', 'nope'],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('unknown --engine');
  });

  it('rejects an output sidecar without a format', () => {
    const result = runCli(
      [
        'transcribe',
        join(workspace, 'clip.wav'),
        '--output',
        join(workspace, 'clip.srt'),
      ],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--output needs --to');
  });

  it('rejects an unreadable input', () => {
    const result = runCli(
      ['transcribe', join(workspace, 'missing.wav')],
      stubEnv(),
    );
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('readable file');
  });
});
