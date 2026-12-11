import { resolve } from 'node:path';

import { ArtifactError } from './domain/errors';
import {
  envTimeoutMs,
  hyperframesProcessEnv,
  hyperframesSpawnArgv,
} from './video-hyperframes';
import { VIDEO_INFO_MAX_BUFFER_BYTES, runVideoEngine } from './video-process';

export const NARRATE_TIMEOUT_MS = 300_000;
export const TRANSCRIBE_TIMEOUT_MS = 600_000;
export const NARRATION_MAX_BUFFER_BYTES = VIDEO_INFO_MAX_BUFFER_BYTES;

export const TRANSCRIBE_ENGINES = [
  'auto',
  'parakeet',
  'whisper',
  'heygen',
] as const;

export type TranscribeEngine = (typeof TRANSCRIBE_ENGINES)[number];

export interface NarrateRequest {
  readonly text?: string;
  readonly textFile?: string;
  readonly out: string;
  readonly voice: string;
  readonly speed: number;
  readonly lang?: string;
}

export interface NarrateResult {
  readonly voice: string;
  readonly speed: number;
  readonly lang: string;
  readonly durationSeconds: number;
  readonly outputPath: string;
}

export interface TranscribeRequest {
  readonly input: string;
  readonly to?: 'srt' | 'vtt';
  readonly output?: string;
  readonly engine?: TranscribeEngine;
  readonly model?: string;
  readonly language?: string;
}

export interface TranscribeRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export function narrateArgv(request: NarrateRequest): string[] {
  const outPath = resolve(request.out);
  const argv =
    request.textFile !== undefined
      ? ['tts', '--text-file', resolve(request.textFile)]
      : ['tts', request.text ?? ''];
  argv.push('--json');
  argv.push(
    '--out',
    outPath,
    '--voice',
    request.voice,
    '--speed',
    String(request.speed),
  );
  if (request.lang !== undefined) {
    argv.push('--lang', request.lang);
  }
  return argv;
}

export function transcribeArgv(request: TranscribeRequest): string[] {
  const argv = ['transcribe', resolve(request.input), '--json'];
  if (request.to !== undefined) {
    argv.push('--to', request.to);
  }
  if (request.output !== undefined) {
    argv.push('--output', resolve(request.output));
  }
  if (request.engine !== undefined) {
    argv.push('--engine', request.engine);
  }
  if (request.model !== undefined) {
    argv.push('--model', request.model);
  }
  if (request.language !== undefined) {
    argv.push('--language', request.language);
  }
  return argv;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseLastJsonObject(stdout: string): Record<string, unknown> {
  const lines = stdout.split('\n');
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]?.trim() ?? '';
    if (line === '') {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(line);
      if (isRecord(parsed)) {
        return parsed;
      }
    } catch {
      continue;
    }
  }
  throw new ArtifactError(
    `hyperframes did not print a JSON result${stdout.trim() === '' ? '' : `: ${stdout.trim().slice(-400)}`}`,
  );
}

function engineFailureMessage(json: Record<string, unknown>): string {
  const skipped = json.skipped;
  const install = json.install;
  const error = json.error;
  const reason = typeof json.reason === 'string' ? json.reason : undefined;
  if (isRecord(error) && typeof error.message === 'string') {
    return error.message;
  }
  if (skipped === true && reason !== undefined) {
    return `the engine skipped the work (${reason})${
      typeof install === 'string' ? `; install hint: ${install}` : ''
    }`;
  }
  const message = json.message;
  return typeof message === 'string'
    ? message
    : 'the engine reported failure without a message';
}

export function parseNarrateResult(stdout: string): NarrateResult {
  const json = parseLastJsonObject(stdout);
  if (json.ok !== true) {
    throw new ArtifactError(
      `hyperframes tts failed: ${engineFailureMessage(json)}`,
    );
  }
  const voice = json.voice;
  const speed = json.speed;
  const lang = json.lang;
  const durationSeconds = json.durationSeconds;
  const outputPath = json.outputPath;
  if (
    typeof voice !== 'string' ||
    typeof speed !== 'number' ||
    typeof lang !== 'string' ||
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 0 ||
    typeof outputPath !== 'string' ||
    outputPath === ''
  ) {
    throw new ArtifactError(
      'hyperframes tts printed a JSON result with unexpected fields',
    );
  }
  return { voice, speed, lang, durationSeconds, outputPath };
}

interface EngineRun {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

async function runEngineArgv(
  argv: readonly string[],
  workspaceRoot: string,
  timeoutEnvVar: string,
  defaultTimeoutMs: number,
): Promise<EngineRun> {
  const timeoutMs = envTimeoutMs(timeoutEnvVar, defaultTimeoutMs);
  const result = await runVideoEngine(hyperframesSpawnArgv(argv), {
    cwd: workspaceRoot,
    env: hyperframesProcessEnv(),
    timeoutMs,
    maxBufferBytes: NARRATION_MAX_BUFFER_BYTES,
  });
  if (result.timedOut) {
    throw new ArtifactError(
      `hyperframes command timed out after ${timeoutMs} ms (${argv[0] ?? 'engine'})`,
    );
  }
  const spawnError = result.spawnError;
  if (spawnError instanceof Error) {
    throw new ArtifactError(
      `could not spawn hyperframes: ${spawnError.message}`,
    );
  }
  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

export async function runNarration(
  request: NarrateRequest,
  workspaceRoot: string,
): Promise<NarrateResult> {
  const result = await runEngineArgv(
    narrateArgv(request),
    workspaceRoot,
    'VA_VIDEO_TTS_TIMEOUT_MS',
    NARRATE_TIMEOUT_MS,
  );
  if (result.status !== 0) {
    throw new ArtifactError(
      `hyperframes tts exited ${result.status === null ? 'null' : result.status}${result.stderr.trim() === '' ? '' : `: ${result.stderr.trim().slice(-400)}`}`,
    );
  }
  return parseNarrateResult(result.stdout);
}

export async function runTranscription(
  request: TranscribeRequest,
  workspaceRoot: string,
): Promise<TranscribeRun> {
  const result = await runEngineArgv(
    transcribeArgv(request),
    workspaceRoot,
    'VA_VIDEO_TRANSCRIBE_TIMEOUT_MS',
    TRANSCRIBE_TIMEOUT_MS,
  );
  if (result.status !== 0) {
    try {
      parseLastJsonObject(result.stdout);
    } catch {
      throw new ArtifactError(
        `hyperframes transcribe exited ${result.status === null ? 'null' : result.status} without a JSON result${result.stderr.trim() === '' ? '' : `: ${result.stderr.trim().slice(-400)}`}`,
      );
    }
  }
  return {
    status: result.status ?? 1,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}
