import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';

import { STORYBOARD_GENERATED_INVALID } from '../domain/codes';
import { serializeEmbeddedJson } from '../domain/canonical';
import { ArtifactError } from '../domain/errors';
import { parseCodebaseMapPayload } from '../domain/types/codebase-map';
import type { VideoStoryboardPayload } from '../domain/types/video';
import { findExternalUrls } from '../sources/video-project';
import { layoutDiagram } from './diagram';
import {
  captionWindow,
  sceneSlots,
  secondsFor,
  totalSceneFrames,
} from './frames';
import {
  renderAudioClip,
  renderCaptionClip,
  renderHostDocument,
  renderMount,
  renderSceneDocument,
} from './scenes';
import type { SceneSpec } from './types';

const HYPERFRAMES_JSON = {
  paths: {
    blocks: 'compositions',
    components: 'compositions/components',
    assets: 'assets',
  },
} as const;

const META_CREATED_AT = '1970-01-01T00:00:00.000Z';

const GENERATED_BANNED_SNIPPETS: readonly string[] = [
  'fetch(',
  'XMLHttpRequest',
  'WebSocket',
  'import(',
  'eval(',
  'new Function(',
];

let cachedGsapSource: string | undefined;

export function loadGsapSource(): string {
  if (cachedGsapSource !== undefined) {
    return cachedGsapSource;
  }
  const require = createRequire(import.meta.url);
  const gsapPackageJson = require.resolve('gsap/package.json');
  cachedGsapSource = readFileSync(
    join(dirname(gsapPackageJson), 'dist', 'gsap.min.js'),
    'utf8',
  );
  return cachedGsapSource;
}

export interface CompileStoryboardInput {
  readonly payload: VideoStoryboardPayload;
  readonly fps: number;
  readonly projectDir: string;
  readonly audioSources: readonly string[];
}

export interface CompiledStoryboard {
  readonly durationS: number;
  readonly totalFrames: number;
  readonly sceneIds: readonly string[];
  readonly sceneFileNames: readonly string[];
}

async function sceneSpecsOf(
  payload: VideoStoryboardPayload,
): Promise<SceneSpec[]> {
  const specs: SceneSpec[] = [];
  for (const [index, scene] of payload.storyboard.scenes.entries()) {
    const spec: SceneSpec = {
      id: `scene-${index}-${scene.template}`,
      template: scene.template,
      duration: scene.duration_s,
      width: payload.width,
      height: payload.height,
      data: scene.data,
    };
    if (scene.template === 'diagram') {
      const mapPayload = parseCodebaseMapPayload(
        (scene.data as { readonly payload?: unknown }).payload,
      );
      specs.push({ ...spec, geometry: await layoutDiagram(mapPayload) });
    } else {
      specs.push(spec);
    }
  }
  return specs;
}

export async function compileStoryboardProject(
  input: CompileStoryboardInput,
): Promise<CompiledStoryboard> {
  const { payload, fps, projectDir, audioSources } = input;
  const content = payload.storyboard;
  const slots = sceneSlots(content.scenes, fps);
  const totalFrames = totalSceneFrames(slots);
  const durationS = secondsFor(totalFrames, fps);
  if (Math.abs(durationS - payload.duration_s) > 1e-9) {
    throw new ArtifactError(
      `storyboard frame total ${totalFrames} frames (${durationS}s at ${fps}fps) does not match payload duration_s ${payload.duration_s}`,
    );
  }
  const tracks = content.narration?.tracks ?? [];
  if (tracks.length !== audioSources.length) {
    throw new ArtifactError(
      `storyboard narration has ${tracks.length} tracks but ${audioSources.length} resolved audio sources were provided`,
    );
  }
  mkdirSync(join(projectDir, 'compositions'), { recursive: true });
  mkdirSync(join(projectDir, 'assets', 'narration'), { recursive: true });
  const specs = await sceneSpecsOf(payload);
  const gsapSource = loadGsapSource();
  const mounts: string[] = [];
  const captions: string[] = [];
  const audio: string[] = [];
  for (const slot of slots) {
    const spec = specs[slot.index];
    if (spec === undefined) {
      throw new ArtifactError(
        `storyboard scene ${slot.index} (${slot.id}) has no compiled spec`,
      );
    }
    writeFileSync(
      join(projectDir, 'compositions', slot.fileName),
      renderSceneDocument({ spec, fps, gsapSource }),
    );
    mounts.push(
      renderMount({
        fileName: slot.fileName,
        compositionId: slot.id,
        trackIndex: slot.index + 1,
        startFrame: slot.startFrame,
        durationFrames: slot.durationFrames,
        fps,
      }),
    );
  }
  let overlayTrack = slots.length;
  (content.captions ?? []).forEach((caption) => {
    const slot = slots[caption.scene];
    if (slot === undefined) {
      throw new ArtifactError(
        `storyboard caption references scene ${caption.scene} outside the scene list`,
      );
    }
    const window = captionWindow(slot, caption, fps);
    if (window.durationFrames <= 0) {
      return;
    }
    overlayTrack += 1;
    captions.push(
      renderCaptionClip({
        text: caption.text,
        startFrame: window.startFrame,
        durationFrames: window.durationFrames,
        fps,
        trackIndex: overlayTrack,
      }),
    );
  });
  tracks.forEach((track, index) => {
    const slot = slots[track.scene];
    const sourcePath = audioSources[index];
    if (slot === undefined || sourcePath === undefined) {
      throw new ArtifactError(
        `storyboard narration track ${index} references scene ${track.scene} outside the scene list`,
      );
    }
    const targetName = `${index}-${basename(sourcePath)}`;
    copyFileSync(
      sourcePath,
      join(projectDir, 'assets', 'narration', targetName),
    );
    audio.push(
      renderAudioClip({
        src: `assets/narration/${targetName}`,
        startFrame: slot.startFrame,
        durationFrames: slot.durationFrames,
        fps,
        volume: track.volume ?? 1,
        fadeInS: track.fade_in_s ?? 0,
        fadeOutS: track.fade_out_s ?? 0,
        trackIndex: overlayTrack + index + 1,
      }),
    );
  });
  writeFileSync(
    join(projectDir, 'hyperframes.json'),
    `${serializeEmbeddedJson(HYPERFRAMES_JSON)}\n`,
  );
  writeFileSync(
    join(projectDir, 'meta.json'),
    `${serializeEmbeddedJson({
      id: payload.compositionId,
      name: payload.title,
      createdAt: META_CREATED_AT,
    })}\n`,
  );
  writeFileSync(
    join(projectDir, 'index.html'),
    renderHostDocument({
      compositionId: payload.compositionId,
      title: payload.title,
      width: payload.width,
      height: payload.height,
      fps,
      durationS,
      mounts,
      captions,
      audio,
    }),
  );
  return {
    durationS,
    totalFrames,
    sceneIds: slots.map((slot) => slot.id),
    sceneFileNames: slots.map((slot) => slot.fileName),
  };
}

export interface GeneratedProjectExpectation {
  readonly projectDir: string;
  readonly compositionId: string;
  readonly sceneIds: readonly string[];
  readonly sceneFileNames: readonly string[];
}

function assertSelfContained(
  label: string,
  html: string,
  gsapSource: string,
): void {
  const withoutGsap = html.replaceAll(gsapSource, '');
  for (const snippet of GENERATED_BANNED_SNIPPETS) {
    if (withoutGsap.includes(snippet)) {
      throw new ArtifactError(
        `${STORYBOARD_GENERATED_INVALID}: ${label} contains forbidden dynamic-execution snippet ${JSON.stringify(snippet)}`,
      );
    }
  }
  const externalUrls = findExternalUrls(withoutGsap);
  if (externalUrls.length > 0) {
    throw new ArtifactError(
      `${STORYBOARD_GENERATED_INVALID}: ${label} references external URL ${externalUrls[0]}`,
    );
  }
}

export function checkGeneratedProject(
  expectation: GeneratedProjectExpectation,
): void {
  const gsapSource = loadGsapSource();
  const host = readFileSync(join(expectation.projectDir, 'index.html'), 'utf8');
  assertSelfContained('index.html', host, gsapSource);
  const seenIds = new Set<string>();
  expectation.sceneFileNames.forEach((fileName, index) => {
    const compositionId = expectation.sceneIds[index];
    if (compositionId === undefined) {
      throw new ArtifactError(
        `${STORYBOARD_GENERATED_INVALID}: scene file ${fileName} has no expected composition id`,
      );
    }
    const label = `compositions/${fileName}`;
    const html = readFileSync(
      join(expectation.projectDir, 'compositions', fileName),
      'utf8',
    );
    assertSelfContained(label, html, gsapSource);
    if (!html.includes(`data-composition-id="${compositionId}"`)) {
      throw new ArtifactError(
        `${STORYBOARD_GENERATED_INVALID}: ${label} is missing composition id ${compositionId}`,
      );
    }
    if (!html.includes('window.__VA_SCENE')) {
      throw new ArtifactError(
        `${STORYBOARD_GENERATED_INVALID}: ${label} does not bake window.__VA_SCENE`,
      );
    }
    if (seenIds.has(compositionId)) {
      throw new ArtifactError(
        `${STORYBOARD_GENERATED_INVALID}: composition id ${compositionId} is used by more than one scene file`,
      );
    }
    seenIds.add(compositionId);
    if (!host.includes(`data-composition-id="${compositionId}"`)) {
      throw new ArtifactError(
        `${STORYBOARD_GENERATED_INVALID}: index.html does not mount scene ${compositionId}`,
      );
    }
  });
  if (!host.includes(`data-composition-id="${expectation.compositionId}"`)) {
    throw new ArtifactError(
      `${STORYBOARD_GENERATED_INVALID}: index.html is missing root composition id ${expectation.compositionId}`,
    );
  }
}
