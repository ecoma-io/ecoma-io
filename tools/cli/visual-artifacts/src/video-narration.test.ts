import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ArtifactError } from './domain/errors';
import {
  NARRATION_MAX_BUFFER_BYTES,
  narrateArgv,
  parseLastJsonObject,
  parseNarrateResult,
  runNarration,
  runTranscription,
  transcribeArgv,
} from './video-narration';

interface MockEngineResult {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly spawnError: Error | undefined;
}

const runVideoEngine = vi.fn<
  (
    argv: readonly string[],
    options: {
      cwd: string;
      env: NodeJS.ProcessEnv;
      timeoutMs: number;
      maxBufferBytes: number;
    },
  ) => Promise<MockEngineResult>
>();

vi.mock('./video-process', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  runVideoEngine: (
    ...args: Parameters<typeof runVideoEngine>
  ): Promise<MockEngineResult> => runVideoEngine(...args),
}));

function engineResult(
  overrides: Partial<MockEngineResult> = {},
): MockEngineResult {
  return {
    status: 0,
    stdout: '',
    stderr: '',
    timedOut: false,
    spawnError: undefined,
    ...overrides,
  };
}

beforeEach(() => {
  runVideoEngine.mockReset();
});

describe('narrateArgv', () => {
  it('always requests json and resolves the output path', () => {
    expect(
      narrateArgv({
        text: 'Hello there',
        out: 'n/audio.wav',
        voice: 'af_heart',
        speed: 1,
      }),
    ).toEqual([
      'tts',
      'Hello there',
      '--json',
      '--out',
      expect.stringMatching(/n\/audio\.wav$/u),
      '--voice',
      'af_heart',
      '--speed',
      '1',
    ]);
  });

  it('reads the script from a file and passes the language through', () => {
    const argv = narrateArgv({
      textFile: 'script.txt',
      out: '/tmp/a.wav',
      voice: 'ef_dora',
      speed: 0.8,
      lang: 'fr-fr',
    });
    expect(argv.slice(0, 3)).toEqual([
      'tts',
      '--text-file',
      expect.stringMatching(/script\.txt$/u),
    ]);
    expect(argv).toContain('fr-fr');
    expect(argv).toContain('0.8');
  });
});

describe('transcribeArgv', () => {
  it('resolves the input and always requests json', () => {
    expect(transcribeArgv({ input: 'clip/audio.wav' })).toEqual([
      'transcribe',
      expect.stringMatching(/clip\/audio\.wav$/u),
      '--json',
    ]);
  });

  it('passes engine options through', () => {
    const argv = transcribeArgv({
      input: 'a.wav',
      to: 'srt',
      output: 'a.srt',
      engine: 'whisper',
      model: 'medium.en',
      language: 'en',
    });
    expect(argv).toContain('srt');
    expect(argv).toContain('whisper');
    expect(argv).toContain('medium.en');
    expect(argv).toContain('en');
  });

  it('omits unset options', () => {
    const argv = transcribeArgv({ input: 'a.wav' });
    expect(argv).toHaveLength(3);
  });
});

describe('parseLastJsonObject', () => {
  it('parses the final json line past engine noise', () => {
    expect(parseLastJsonObject('[hyperframes] noise\n{"ok":true}\n')).toEqual({
      ok: true,
    });
  });

  it('rejects output without a json object line', () => {
    expect(() => parseLastJsonObject('no json here\n')).toThrow(ArtifactError);
    expect(() => parseLastJsonObject('')).toThrow(ArtifactError);
  });
});

describe('parseNarrateResult', () => {
  it('reads the engine tts result', () => {
    expect(
      parseNarrateResult(
        '{"ok":true,"voice":"af_heart","speed":1,"lang":"en-us","langApplied":true,"durationSeconds":1.365,"outputPath":"/tmp/n.wav"}\n',
      ),
    ).toEqual({
      voice: 'af_heart',
      speed: 1,
      lang: 'en-us',
      durationSeconds: 1.365,
      outputPath: '/tmp/n.wav',
    });
  });

  it('surfaces the engine error message on failure', () => {
    expect(() =>
      parseNarrateResult(
        '{"ok":false,"error":{"code":"runtime_error","message":"kokoro-onnx is missing"}}\n',
      ),
    ).toThrow(/kokoro-onnx is missing/u);
  });

  it('rejects a success payload with missing fields', () => {
    expect(() =>
      parseNarrateResult('{"ok":true,"voice":"af_heart"}\n'),
    ).toThrow(/unexpected fields/u);
  });

  it('surfaces the skip reason and install hint', () => {
    expect(() =>
      parseNarrateResult(
        '{"ok":false,"skipped":true,"reason":"whisper_unavailable","install":"hyperframes models install parakeet"}\n',
      ),
    ).toThrow(/whisper_unavailable.*hyperframes models install parakeet/su);
  });

  it('falls back to a top-level message when the error carries none', () => {
    expect(() =>
      parseNarrateResult('{"ok":false,"message":"engine exploded"}\n'),
    ).toThrow(/engine exploded/u);
  });

  it('reports an unnamed engine failure', () => {
    expect(() => parseNarrateResult('{"ok":false}\n')).toThrow(
      /reported failure without a message/u,
    );
  });
});

describe('runNarration engine failures', () => {
  const request = {
    text: 'Hello',
    out: '/tmp/a.wav',
    voice: 'af_heart',
    speed: 1,
  };

  it('reports a timed-out engine', async () => {
    runVideoEngine.mockResolvedValue(engineResult({ timedOut: true }));
    await expect(runNarration(request, '/ws')).rejects.toThrow(
      /timed out after/u,
    );
  });

  it('reports a spawn failure', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({ spawnError: new Error('ENOENT') }),
    );
    await expect(runNarration(request, '/ws')).rejects.toThrow(
      /could not spawn hyperframes: ENOENT/u,
    );
  });

  it('reports a non-zero engine exit with its stderr', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({ status: 3, stderr: 'boom\n' }),
    );
    await expect(runNarration(request, '/ws')).rejects.toThrow(
      /hyperframes tts exited 3: boom/u,
    );
  });

  it('reports a null engine exit', async () => {
    runVideoEngine.mockResolvedValue(engineResult({ status: null }));
    await expect(runNarration(request, '/ws')).rejects.toThrow(
      /hyperframes tts exited null/u,
    );
  });

  it('returns the parsed result on success', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({
        stdout:
          '{"ok":true,"voice":"af_heart","speed":1,"lang":"en-us","langApplied":true,"durationSeconds":1.2,"outputPath":"/tmp/a.wav"}\n',
      }),
    );
    await expect(runNarration(request, '/ws')).resolves.toMatchObject({
      voice: 'af_heart',
      durationSeconds: 1.2,
    });
  });
});

describe('runTranscription relay', () => {
  const request = { input: '/ws/clip.wav' };

  it('relays a structured engine failure with its exit code', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({
        status: 1,
        stdout:
          '{"ok":false,"skipped":true,"reason":"whisper_unavailable","install":"hyperframes models install parakeet"}\n',
      }),
    );
    const run = await runTranscription(request, '/ws');
    expect(run.status).toBe(1);
    expect(run.stdout).toContain('whisper_unavailable');
  });

  it('fails when a non-zero exit prints no JSON result', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({ status: 1, stderr: 'crashed\n' }),
    );
    await expect(runTranscription(request, '/ws')).rejects.toThrow(
      /exited 1 without a JSON result: crashed/u,
    );
  });

  it('reports a timed-out transcription', async () => {
    runVideoEngine.mockResolvedValue(engineResult({ timedOut: true }));
    await expect(runTranscription(request, '/ws')).rejects.toThrow(
      /timed out after/u,
    );
  });

  it('reports a spawn failure', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({ spawnError: new Error('ENOENT') }),
    );
    await expect(runTranscription(request, '/ws')).rejects.toThrow(
      /could not spawn hyperframes/u,
    );
  });

  it('maps a null exit status to failure', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({ status: null, stdout: '{"ok":false}\n' }),
    );
    await expect(runTranscription(request, '/ws')).resolves.toMatchObject({
      status: 1,
    });
  });
});

describe('runNarration engine budget', () => {
  it('passes the default narration budget and workspace cwd through', async () => {
    runVideoEngine.mockResolvedValue(
      engineResult({
        stdout:
          '{"ok":true,"voice":"af_heart","speed":1,"lang":"en-us","langApplied":true,"durationSeconds":1.2,"outputPath":"/tmp/a.wav"}\n',
      }),
    );
    await runNarration(
      { text: 'Hello', out: '/tmp/a.wav', voice: 'af_heart', speed: 1 },
      '/ws',
    );
    const [argv, options] = runVideoEngine.mock.calls[0] ?? [];
    expect(argv?.[2]).toBe('tts');
    expect(options?.cwd).toBe('/ws');
    expect(options?.timeoutMs).toBe(300_000);
    expect(options?.maxBufferBytes).toBe(NARRATION_MAX_BUFFER_BYTES);
  });
});
