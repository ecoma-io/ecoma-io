import type { StoryboardScene } from '../domain/types/video';

export const STORYBOARD_FPS_VALUES: readonly number[] = [24, 25, 30, 50, 60];

export function framesFor(seconds: number, fps: number): number {
  return Math.round(seconds * fps);
}

export function secondsFor(frames: number, fps: number): number {
  return frames / fps;
}

export interface SceneSlot {
  readonly index: number;
  readonly template: StoryboardScene['template'];
  readonly id: string;
  readonly fileName: string;
  readonly startFrame: number;
  readonly durationFrames: number;
}

export function sceneSlotId(index: number, template: string): string {
  return `scene-${index}-${template}`;
}

export function sceneSlots(
  scenes: readonly StoryboardScene[],
  fps: number,
): SceneSlot[] {
  let cursor = 0;
  return scenes.map((scene, index) => {
    const durationFrames = framesFor(scene.duration_s, fps);
    const slot: SceneSlot = {
      index,
      template: scene.template,
      id: sceneSlotId(index, scene.template),
      fileName: `scene-${index}-${scene.template}.html`,
      startFrame: cursor,
      durationFrames,
    };
    cursor += durationFrames;
    return slot;
  });
}

export function totalSceneFrames(slots: readonly SceneSlot[]): number {
  const last = slots[slots.length - 1];
  return last === undefined ? 0 : last.startFrame + last.durationFrames;
}

export interface TimeWindow {
  readonly startFrame: number;
  readonly durationFrames: number;
  readonly clipped: boolean;
}

export function captionReadFrames(text: string, fps: number): number {
  const byLength = Math.ceil(text.length / 15);
  const seconds = Math.max(1.2, byLength);
  return framesFor(seconds, fps);
}

export function captionWindow(
  slot: SceneSlot,
  caption: {
    readonly text: string;
    readonly offset_s?: number;
    readonly duration_s?: number;
  },
  fps: number,
): TimeWindow {
  const offsetFrames = framesFor(caption.offset_s ?? 0, fps);
  const requestedFrames =
    caption.duration_s === undefined
      ? captionReadFrames(caption.text, fps)
      : framesFor(caption.duration_s, fps);
  const slotEnd = slot.startFrame + slot.durationFrames;
  const startFrame = slot.startFrame + offsetFrames;
  const availableFrames = slotEnd - startFrame;
  const durationFrames = Math.min(requestedFrames, availableFrames);
  return {
    startFrame,
    durationFrames,
    clipped:
      offsetFrames + requestedFrames > slot.durationFrames ||
      durationFrames <= 0 ||
      startFrame >= slotEnd,
  };
}

export function audioWindow(
  slot: SceneSlot,
  audioDurationS: number,
  fps: number,
): TimeWindow {
  const requestedFrames = framesFor(audioDurationS, fps);
  const durationFrames = Math.min(requestedFrames, slot.durationFrames);
  return {
    startFrame: slot.startFrame,
    durationFrames,
    clipped: requestedFrames > slot.durationFrames,
  };
}
