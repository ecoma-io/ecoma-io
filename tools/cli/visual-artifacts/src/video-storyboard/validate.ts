import { isPlainObject } from '../domain/canonical';
import {
  STORYBOARD_AUDIO_MISSING,
  STORYBOARD_AUDIO_OVERFLOW,
  STORYBOARD_CAPTION_RANGE,
  STORYBOARD_INVALID,
} from '../domain/codes';
import type { Finding } from '../domain/types';
import { parseCodebaseMapPayload } from '../domain/types/codebase-map';
import type {
  StoryboardScene,
  VideoStoryboardContent,
} from '../domain/types/video';
import { findExternalUrls } from '../sources/video-project';
import { captionWindow, sceneSlots, totalSceneFrames } from './frames';

export const MIN_SCENE_DURATION_S = 0.5;
export const MAX_SCENE_DURATION_S = 60;
export const MAX_TOTAL_DURATION_S = 180;
export const MAX_DIAGRAM_NODES = 80;
export const AUDIO_OVERFLOW_TOLERANCE_S = 0.1;
export const MAX_STEPS = 12;
export const MAX_DIFF_HUNKS = 4;
export const MAX_CODE_LINES = 40;
export const MAX_CODE_LINE_LENGTH = 160;

const TEMPLATE_KEYS: Record<string, readonly string[]> = {
  title: ['kicker', 'title', 'subtitle'],
  section: ['label', 'index', 'total'],
  'code-steps': ['file', 'language', 'steps'],
  'diff-walk': ['file', 'language', 'hunks'],
  terminal: ['prompt', 'lines'],
  diagram: ['payload', 'focus'],
  chart: ['title', 'kind', 'series', 'unit', 'emphasis'],
  'end-card': ['title', 'lines', 'url'],
};

function invalid(path: string, message: string): Finding {
  return { code: STORYBOARD_INVALID, severity: 'error', path, message };
}

function scanUrls(value: unknown, path: string, out: Finding[]): void {
  if (typeof value === 'string') {
    if (findExternalUrls(value).length > 0) {
      out.push(invalid(path, 'must not reference external http(s) URLs'));
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      scanUrls(item, `${path}/${index}`, out);
    });
    return;
  }
  if (isPlainObject(value)) {
    for (const [key, nested] of Object.entries(value)) {
      scanUrls(nested, `${path}/${key}`, out);
    }
  }
}

export function payloadExternalUrls(value: unknown): string[] {
  if (typeof value === 'string') {
    return findExternalUrls(value);
  }
  if (Array.isArray(value)) {
    return value.flatMap(payloadExternalUrls);
  }
  if (isPlainObject(value)) {
    return Object.values(value).flatMap(payloadExternalUrls);
  }
  return [];
}

function checkKeys(
  data: Record<string, unknown>,
  template: string,
  path: string,
  out: Finding[],
): void {
  const allowed = TEMPLATE_KEYS[template] ?? [];
  for (const key of Object.keys(data)) {
    if (!allowed.includes(key)) {
      out.push(
        invalid(`${path}/${key}`, `is not a field of the ${template} template`),
      );
    }
  }
}

function checkText(
  out: Finding[],
  path: string,
  value: unknown,
  maxLength: number,
  required: boolean,
): void {
  if (value === undefined) {
    if (required) {
      out.push(invalid(path, 'is required'));
    }
    return;
  }
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maxLength
  ) {
    out.push(
      invalid(
        path,
        `must be a non-empty string of at most ${maxLength} characters`,
      ),
    );
  }
}

function checkInteger(
  out: Finding[],
  path: string,
  value: unknown,
  min: number,
  max: number,
  required: boolean,
): void {
  if (value === undefined) {
    if (required) {
      out.push(invalid(path, 'is required'));
    }
    return;
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    out.push(invalid(path, `must be an integer between ${min} and ${max}`));
  }
}

function checkStringArray(
  out: Finding[],
  path: string,
  value: unknown,
  options: {
    readonly minItems: number;
    readonly maxItems: number;
    readonly maxLength: number;
  },
): readonly string[] | undefined {
  if (!Array.isArray(value)) {
    out.push(invalid(path, 'must be an array of strings'));
    return undefined;
  }
  if (value.length < options.minItems || value.length > options.maxItems) {
    out.push(
      invalid(
        path,
        `must contain between ${options.minItems} and ${options.maxItems} lines`,
      ),
    );
    return undefined;
  }
  const acceptableLine = (line: unknown): boolean =>
    typeof line === 'string' &&
    line.length <= options.maxLength &&
    !line.includes('\n') &&
    !line.includes('\r');
  value.forEach((line, index) => {
    if (!acceptableLine(line)) {
      out.push(
        invalid(
          `${path}/${index}`,
          `must be a single-line string of at most ${options.maxLength} characters`,
        ),
      );
    }
  });
  return value.every(acceptableLine) ? value : undefined;
}

function checkHighlight(
  out: Finding[],
  path: string,
  value: unknown,
  lineCount: number | undefined,
): void {
  if (value === undefined) {
    return;
  }
  if (!Array.isArray(value)) {
    out.push(invalid(path, 'must be an array of line indices'));
    return;
  }
  const seen = new Set<number>();
  value.forEach((index, position) => {
    if (
      typeof index !== 'number' ||
      !Number.isInteger(index) ||
      index < 0 ||
      (lineCount !== undefined && index >= lineCount) ||
      seen.has(index)
    ) {
      out.push(
        invalid(`${path}/${position}`, 'must be a unique valid line index'),
      );
    } else {
      seen.add(index);
    }
  });
}

function codeStepsFindings(
  data: Record<string, unknown>,
  path: string,
  out: Finding[],
): void {
  checkText(out, `${path}/file`, data.file, 120, true);
  checkText(out, `${path}/language`, data.language, 24, false);
  const steps = data.steps;
  if (!Array.isArray(steps)) {
    out.push(invalid(`${path}/steps`, 'must be an array of code steps'));
    return;
  }
  if (steps.length < 1 || steps.length > MAX_STEPS) {
    out.push(
      invalid(`${path}/steps`, `must contain between 1 and ${MAX_STEPS} steps`),
    );
    return;
  }
  steps.forEach((step, index) => {
    const stepPath = `${path}/steps/${index}`;
    if (!isPlainObject(step)) {
      out.push(invalid(stepPath, 'must be a code step object'));
      return;
    }
    for (const key of Object.keys(step)) {
      if (!['lines', 'highlight', 'caption'].includes(key)) {
        out.push(invalid(`${stepPath}/${key}`, 'is not a code step field'));
      }
    }
    const lines = checkStringArray(out, `${stepPath}/lines`, step.lines, {
      minItems: 1,
      maxItems: MAX_CODE_LINES,
      maxLength: MAX_CODE_LINE_LENGTH,
    });
    checkHighlight(out, `${stepPath}/highlight`, step.highlight, lines?.length);
    checkText(out, `${stepPath}/caption`, step.caption, 120, false);
  });
}

function diffWalkFindings(
  data: Record<string, unknown>,
  path: string,
  out: Finding[],
): void {
  checkText(out, `${path}/file`, data.file, 120, true);
  checkText(out, `${path}/language`, data.language, 24, false);
  const hunks = data.hunks;
  if (!Array.isArray(hunks)) {
    out.push(invalid(`${path}/hunks`, 'must be an array of diff hunks'));
    return;
  }
  if (hunks.length < 1 || hunks.length > MAX_DIFF_HUNKS) {
    out.push(
      invalid(
        `${path}/hunks`,
        `must contain between 1 and ${MAX_DIFF_HUNKS} hunks`,
      ),
    );
    return;
  }
  hunks.forEach((hunk, index) => {
    const hunkPath = `${path}/hunks/${index}`;
    if (!isPlainObject(hunk)) {
      out.push(invalid(hunkPath, 'must be a diff hunk object'));
      return;
    }
    for (const key of Object.keys(hunk)) {
      if (!['before', 'after', 'highlight'].includes(key)) {
        out.push(invalid(`${hunkPath}/${key}`, 'is not a diff hunk field'));
      }
    }
    checkStringArray(out, `${hunkPath}/before`, hunk.before, {
      minItems: 1,
      maxItems: MAX_CODE_LINES,
      maxLength: MAX_CODE_LINE_LENGTH,
    });
    const after = checkStringArray(out, `${hunkPath}/after`, hunk.after, {
      minItems: 1,
      maxItems: MAX_CODE_LINES,
      maxLength: MAX_CODE_LINE_LENGTH,
    });
    checkHighlight(out, `${hunkPath}/highlight`, hunk.highlight, after?.length);
  });
}

function terminalFindings(
  data: Record<string, unknown>,
  path: string,
  out: Finding[],
): void {
  checkText(out, `${path}/prompt`, data.prompt, 16, false);
  const lines = data.lines;
  if (!Array.isArray(lines)) {
    out.push(invalid(`${path}/lines`, 'must be an array of terminal lines'));
    return;
  }
  if (lines.length < 1 || lines.length > 24) {
    out.push(invalid(`${path}/lines`, 'must contain between 1 and 24 lines'));
    return;
  }
  lines.forEach((line, index) => {
    const linePath = `${path}/lines/${index}`;
    if (!isPlainObject(line)) {
      out.push(invalid(linePath, 'must be a terminal line object'));
      return;
    }
    for (const key of Object.keys(line)) {
      if (!['text', 'kind'].includes(key)) {
        out.push(invalid(`${linePath}/${key}`, 'is not a terminal line field'));
      }
    }
    checkText(out, `${linePath}/text`, line.text, 160, true);
    if (typeof line.text === 'string' && /[\r\n]/.test(line.text)) {
      out.push(invalid(`${linePath}/text`, 'must not contain line breaks'));
    }
    if (!['cmd', 'out', 'ok', 'err'].includes(String(line.kind))) {
      out.push(invalid(`${linePath}/kind`, 'must be one of cmd, out, ok, err'));
    }
  });
}

function diagramFindings(
  data: Record<string, unknown>,
  path: string,
  out: Finding[],
): void {
  const payload = data.payload;
  if (!isPlainObject(payload)) {
    out.push(
      invalid(`${path}/payload`, 'must be a resolved codebase-map payload'),
    );
    return;
  }
  try {
    const parsed = parseCodebaseMapPayload(payload);
    if (parsed.nodes.length > MAX_DIAGRAM_NODES) {
      out.push(
        invalid(
          `${path}/payload/nodes`,
          `contains ${parsed.nodes.length} nodes; the diagram budget is ${MAX_DIAGRAM_NODES}`,
        ),
      );
    }
    if (data.focus !== undefined) {
      if (!Array.isArray(data.focus)) {
        out.push(invalid(`${path}/focus`, 'must be an array of node ids'));
        return;
      }
      const nodeIds = new Set(parsed.nodes.map((node) => node.id));
      data.focus.forEach((id, index) => {
        if (typeof id !== 'string' || !nodeIds.has(id)) {
          out.push(
            invalid(
              `${path}/focus/${index}`,
              'must reference an existing node',
            ),
          );
        }
      });
    }
  } catch (error) {
    out.push(
      invalid(
        `${path}/payload`,
        error instanceof Error ? error.message : String(error),
      ),
    );
  }
}

function chartFindings(
  data: Record<string, unknown>,
  path: string,
  out: Finding[],
): void {
  checkText(out, `${path}/title`, data.title, 80, false);
  if (!['bar', 'line', 'stat'].includes(String(data.kind))) {
    out.push(invalid(`${path}/kind`, 'must be one of bar, line, stat'));
  }
  checkText(out, `${path}/unit`, data.unit, 12, false);
  const series = data.series;
  if (!Array.isArray(series)) {
    out.push(invalid(`${path}/series`, 'must be an array of chart series'));
    return;
  }
  if (series.length < 2 || series.length > 8) {
    out.push(invalid(`${path}/series`, 'must contain between 2 and 8 series'));
    return;
  }
  series.forEach((entry, index) => {
    const entryPath = `${path}/series/${index}`;
    if (!isPlainObject(entry)) {
      out.push(invalid(entryPath, 'must be a chart series object'));
      return;
    }
    for (const key of Object.keys(entry)) {
      if (!['label', 'value'].includes(key)) {
        out.push(invalid(`${entryPath}/${key}`, 'is not a chart series field'));
      }
    }
    checkText(out, `${entryPath}/label`, entry.label, 40, true);
    if (
      typeof entry.value !== 'number' ||
      !Number.isFinite(entry.value) ||
      entry.value < 0 ||
      entry.value > 1e9
    ) {
      out.push(
        invalid(`${entryPath}/value`, 'must be a finite number from 0 to 1e9'),
      );
    }
  });
  checkInteger(
    out,
    `${path}/emphasis`,
    data.emphasis,
    0,
    series.length - 1,
    false,
  );
}

function sceneFindings(scene: StoryboardScene, index: number): Finding[] {
  const out: Finding[] = [];
  const base = `scenes/${index}`;
  if (
    typeof scene.duration_s !== 'number' ||
    scene.duration_s < MIN_SCENE_DURATION_S ||
    scene.duration_s > MAX_SCENE_DURATION_S
  ) {
    out.push(
      invalid(
        `${base}/duration_s`,
        `must be between ${MIN_SCENE_DURATION_S} and ${MAX_SCENE_DURATION_S} seconds`,
      ),
    );
  }
  if (!isPlainObject(scene.data)) {
    out.push(invalid(`${base}/data`, 'must be an object'));
    return out;
  }
  checkKeys(scene.data, scene.template, `${base}/data`, out);
  scanUrls(scene.data, `${base}/data`, out);
  const data = scene.data;
  const path = `${base}/data`;
  switch (scene.template) {
    case 'title':
      checkText(out, `${path}/kicker`, data.kicker, 80, false);
      checkText(out, `${path}/title`, data.title, 120, true);
      checkText(out, `${path}/subtitle`, data.subtitle, 160, false);
      break;
    case 'section': {
      checkText(out, `${path}/label`, data.label, 80, true);
      checkInteger(out, `${path}/index`, data.index, 1, 999, false);
      checkInteger(out, `${path}/total`, data.total, 1, 999, false);
      if (
        typeof data.index === 'number' &&
        typeof data.total === 'number' &&
        data.index > data.total
      ) {
        out.push(invalid(`${path}/index`, 'must not exceed total'));
      }
      break;
    }
    case 'code-steps':
      codeStepsFindings(data, path, out);
      break;
    case 'diff-walk':
      diffWalkFindings(data, path, out);
      break;
    case 'terminal':
      terminalFindings(data, path, out);
      break;
    case 'diagram':
      diagramFindings(data, path, out);
      break;
    case 'chart':
      chartFindings(data, path, out);
      break;
    case 'end-card': {
      checkText(out, `${path}/title`, data.title, 80, true);
      if (data.lines !== undefined) {
        checkStringArray(out, `${path}/lines`, data.lines, {
          minItems: 1,
          maxItems: 4,
          maxLength: 80,
        });
      }
      checkText(out, `${path}/url`, data.url, 120, false);
      break;
    }
    default:
      out.push(invalid(`${base}/template`, 'is not a known template'));
  }
  return out;
}

export interface StoryboardAudioFact {
  readonly exists: boolean;
  readonly durationS: number | undefined;
  readonly hasAudioStream: boolean | undefined;
  readonly sha256: string | undefined;
}

export function validateStoryboard(
  content: VideoStoryboardContent,
  fps: number,
  audioFacts: readonly StoryboardAudioFact[],
): Finding[] {
  const out: Finding[] = [];
  if (content.scenes.length < 1 || content.scenes.length > 24) {
    out.push(invalid('scenes', 'must contain between 1 and 24 scenes'));
  }
  content.scenes.forEach((scene, index) => {
    out.push(...sceneFindings(scene, index));
  });
  const slots = sceneSlots(content.scenes, fps);
  const totalFrames = totalSceneFrames(slots);
  if (totalFrames / fps > MAX_TOTAL_DURATION_S) {
    out.push(
      invalid(
        'scenes',
        `total duration ${totalFrames} frames (${(totalFrames / fps).toFixed(2)}s) exceeds the ${MAX_TOTAL_DURATION_S}s budget`,
      ),
    );
  }
  scanUrls(content.captions ?? [], 'captions', out);
  if (content.narration !== undefined) {
    scanUrls(content.narration, 'narration', out);
  }
  (content.captions ?? []).forEach((caption, index) => {
    const path = `captions/${index}`;
    const slot = slots[caption.scene];
    if (slot === undefined) {
      out.push(
        invalid(
          `${path}/scene`,
          `references scene ${caption.scene} but the storyboard has ${slots.length} scenes`,
        ),
      );
      return;
    }
    const window = captionWindow(slot, caption, fps);
    if (window.clipped) {
      out.push({
        code: STORYBOARD_CAPTION_RANGE,
        severity: 'warning',
        path,
        message: `caption is clipped to the scene window (${window.durationFrames} frames remain)`,
      });
    }
  });
  const narration = content.narration;
  if (narration !== undefined) {
    narration.tracks.forEach((track, index) => {
      const path = `narration/tracks/${index}`;
      const slot = slots[track.scene];
      if (slot === undefined) {
        out.push(
          invalid(
            `${path}/scene`,
            `references scene ${track.scene} but the storyboard has ${slots.length} scenes`,
          ),
        );
        return;
      }
      const fact = audioFacts[index];
      if (fact?.exists !== true) {
        out.push({
          code: STORYBOARD_AUDIO_MISSING,
          severity: 'error',
          path,
          message: 'narration audio file does not exist or is not readable',
        });
        return;
      }
      if (fact.durationS === undefined || fact.hasAudioStream !== true) {
        out.push({
          code: STORYBOARD_AUDIO_MISSING,
          severity: 'error',
          path,
          message:
            'narration audio file could not be probed as decodable audio with an audio stream',
        });
        return;
      }
      const slotDurationS = slot.durationFrames / fps;
      if (fact.durationS > slotDurationS + AUDIO_OVERFLOW_TOLERANCE_S) {
        out.push({
          code: STORYBOARD_AUDIO_OVERFLOW,
          severity: 'error',
          path,
          message: `narration lasts ${fact.durationS}s but the scene slot is ${slotDurationS}s; shorten the track or lengthen the scene`,
        });
      }
    });
  }
  return out;
}
