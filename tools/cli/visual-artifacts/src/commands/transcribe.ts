import { existsSync, statSync } from 'node:fs';
import { defineCommand } from 'citty';

import { ArtifactError } from '../domain/errors';
import { GENERATOR_VERSION } from '../domain/versions';
import {
  type TranscribeEngine,
  type TranscribeRequest,
  TRANSCRIBE_ENGINES,
  runTranscription,
} from '../video-narration';
import { requirePositional, runCommandHandler, UsageError } from './shared';

function engineOrUndefined(
  value: string | undefined,
): TranscribeEngine | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  const known = TRANSCRIBE_ENGINES.find((engine) => engine === value);
  if (known === undefined) {
    throw new UsageError(
      `unknown --engine: ${value} (expected: ${TRANSCRIBE_ENGINES.join(', ')})`,
    );
  }
  return known;
}

function captionTarget(value: string | undefined): 'srt' | 'vtt' | undefined {
  if (value === undefined || value === '') {
    return undefined;
  }
  if (value !== 'srt' && value !== 'vtt') {
    throw new UsageError('--to must be srt or vtt');
  }
  return value;
}

function readableInput(value: string | undefined, label: string): string {
  const input = requirePositional(value, label);
  if (!existsSync(input) || !statSync(input).isFile()) {
    throw new UsageError(`${label} does not point at a readable file`);
  }
  return input;
}

export const transcribeCommand = defineCommand({
  meta: {
    name: 'transcribe',
    description:
      'Transcribe narration audio to word-level captions through the hyperframes transcribe engine.',
    version: GENERATOR_VERSION,
  },
  args: {
    input: {
      type: 'positional',
      required: false,
      description: 'Audio or video file to transcribe.',
    },
    to: {
      type: 'string',
      required: false,
      description: 'Also write an srt or vtt caption sidecar from the result.',
    },
    output: {
      type: 'string',
      required: false,
      description: 'Output path for the srt/vtt sidecar (needs --to).',
    },
    engine: {
      type: 'string',
      required: false,
      description:
        'ASR engine: auto, parakeet, whisper or heygen (default: auto).',
    },
    model: {
      type: 'string',
      required: false,
      description: 'Whisper model id (default: small.en).',
    },
    language: {
      type: 'string',
      required: false,
      description: 'Language code such as en or vi.',
    },
  },
  run: (ctx) =>
    runCommandHandler(async () => {
      const request: TranscribeRequest = {
        input: readableInput(ctx.args.input, 'input'),
        ...(captionTarget(ctx.args.to) !== undefined
          ? { to: captionTarget(ctx.args.to) }
          : {}),
        ...(ctx.args.output !== undefined && ctx.args.output !== ''
          ? { output: ctx.args.output }
          : {}),
        ...(engineOrUndefined(ctx.args.engine) !== undefined
          ? { engine: engineOrUndefined(ctx.args.engine) }
          : {}),
        ...(ctx.args.model !== undefined && ctx.args.model !== ''
          ? { model: ctx.args.model }
          : {}),
        ...(ctx.args.language !== undefined && ctx.args.language !== ''
          ? { language: ctx.args.language }
          : {}),
      };
      if (request.to === undefined && request.output !== undefined) {
        throw new UsageError('--output needs --to to pick the sidecar format');
      }
      try {
        const result = await runTranscription(request, process.cwd());
        process.stdout.write(result.stdout);
        if (result.status !== 0) {
          process.exitCode = result.status;
        }
      } catch (error) {
        if (error instanceof ArtifactError) {
          throw new ArtifactError(
            `${error.message}. hint: transcribe needs an ASR runtime; \`hyperframes models install parakeet\` installs it (timeout budget: VA_VIDEO_TRANSCRIBE_TIMEOUT_MS).`,
          );
        }
        throw error;
      }
    }),
});
