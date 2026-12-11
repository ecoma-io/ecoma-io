import { existsSync, statSync } from 'node:fs';
import { defineCommand } from 'citty';

import { ArtifactError } from '../domain/errors';
import { GENERATOR_VERSION } from '../domain/versions';
import {
  NARRATE_TIMEOUT_MS,
  type NarrateRequest,
  runNarration,
} from '../video-narration';
import {
  printJson,
  requireOption,
  runCommandHandler,
  UsageError,
} from './shared';

function textFileOrUndefined(value: string | undefined, label: string) {
  if (value === undefined || value === '') {
    return undefined;
  }
  if (!existsSync(value) || !statSync(value).isFile()) {
    throw new UsageError(`--${label} does not point at a readable file`);
  }
  return value;
}

export const narrateCommand = defineCommand({
  meta: {
    name: 'narrate',
    description:
      'Generate narration audio from text through the hyperframes tts engine.',
    version: GENERATOR_VERSION,
  },
  args: {
    text: {
      type: 'positional',
      required: false,
      description:
        'Text to speak; omit it when --text-file carries the script.',
    },
    textFile: {
      type: 'string',
      required: false,
      description:
        'Path of a text file to speak instead of the positional text.',
    },
    out: {
      type: 'string',
      required: false,
      description: 'Output audio file path (.wav).',
    },
    voice: {
      type: 'string',
      default: 'af_heart',
      description: 'Voice id; run `hyperframes tts --list` for the options.',
    },
    speed: {
      type: 'string',
      default: '1',
      description: 'Speech speed multiplier.',
    },
    lang: {
      type: 'string',
      required: false,
      description:
        'Phonemizer language; auto-detected from the voice prefix when omitted.',
    },
    json: {
      type: 'boolean',
      default: false,
      description: 'Print a single JSON document to stdout.',
    },
  },
  run: (ctx) =>
    runCommandHandler(async () => {
      const textFile = textFileOrUndefined(ctx.args.textFile, 'text-file');
      const text = ctx.args.text;
      if (textFile === undefined && (text === undefined || text === '')) {
        throw new UsageError(
          'give the text to speak as the positional argument or through --text-file',
        );
      }
      if (textFile !== undefined && text !== undefined && text !== '') {
        throw new UsageError('give either the text or --text-file, not both');
      }
      const out = requireOption(ctx.args.out, 'out');
      if (out.endsWith('.va.json')) {
        throw new UsageError(
          '--out must not end with .va.json: the sidecar path is reserved for generated sidecars',
        );
      }
      const speed = Number(ctx.args.speed);
      if (!Number.isFinite(speed) || speed <= 0) {
        throw new UsageError('--speed must be a positive number');
      }
      const request: NarrateRequest = {
        ...(textFile === undefined ? { text } : { textFile }),
        out,
        voice: ctx.args.voice,
        speed,
        ...(ctx.args.lang !== undefined && ctx.args.lang !== ''
          ? { lang: ctx.args.lang }
          : {}),
      };
      try {
        const result = await runNarration(request, process.cwd());
        if (ctx.args.json) {
          printJson({
            ok: true,
            voice: result.voice,
            speed: result.speed,
            lang: result.lang,
            durationSeconds: result.durationSeconds,
            outputPath: result.outputPath,
          });
        } else {
          console.log(
            `wrote ${result.outputPath} (voice ${result.voice}, ${result.durationSeconds.toFixed(3)} s)`,
          );
        }
      } catch (error) {
        if (error instanceof ArtifactError) {
          throw new ArtifactError(
            `${error.message}. hint: the tts engine needs a python environment with kokoro-onnx installed; point HYPERFRAMES_PYTHON at it (timeout budget: VA_VIDEO_TTS_TIMEOUT_MS, default ${NARRATE_TIMEOUT_MS} ms).`,
          );
        }
        throw error;
      }
    }),
});
