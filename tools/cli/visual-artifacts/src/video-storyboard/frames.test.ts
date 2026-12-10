import { describe, expect, it } from 'vitest';

import type { StoryboardScene } from '../domain/types/video';
import {
  captionReadFrames,
  captionWindow,
  framesFor,
  sceneSlotId,
  sceneSlots,
  secondsFor,
  totalSceneFrames,
  audioWindow,
} from './frames';

function scene(
  template: StoryboardScene['template'],
  duration_s: number,
): StoryboardScene {
  return { template, duration_s, data: {} };
}

function firstSlot(template: StoryboardScene['template'], duration_s: number) {
  const slot = sceneSlots([scene(template, duration_s)], 30)[0];
  if (slot === undefined) {
    throw new Error('expected a single scene slot');
  }
  return slot;
}

describe('storyboard frame math', () => {
  it('converts seconds to whole frames and back without drift', () => {
    expect(framesFor(1, 30)).toBe(30);
    expect(framesFor(2.7, 30)).toBe(81);
    expect(framesFor(0.05, 60)).toBe(3);
    expect(secondsFor(81, 30)).toBeCloseTo(2.7, 10);
    expect(framesFor(secondsFor(framesFor(1.234, 25), 25), 25)).toBe(
      framesFor(1.234, 25),
    );
  });

  it('builds cumulative scene slots with derived ids and file names', () => {
    const slots = sceneSlots(
      [scene('title', 2), scene('terminal', 1.5), scene('end-card', 1)],
      30,
    );
    expect(slots.map((slot) => slot.id)).toEqual([
      'scene-0-title',
      'scene-1-terminal',
      'scene-2-end-card',
    ]);
    expect(slots.map((slot) => slot.fileName)).toEqual([
      'scene-0-title.html',
      'scene-1-terminal.html',
      'scene-2-end-card.html',
    ]);
    expect(slots.map((slot) => slot.startFrame)).toEqual([0, 60, 105]);
    expect(slots.map((slot) => slot.durationFrames)).toEqual([60, 45, 30]);
    expect(totalSceneFrames(slots)).toBe(135);
    expect(sceneSlotId(3, 'chart')).toBe('scene-3-chart');
  });

  it('totals zero frames for an empty slot list', () => {
    expect(totalSceneFrames([])).toBe(0);
  });

  it('gives every caption at least 1.2 seconds of read time', () => {
    expect(captionReadFrames('x', 30)).toBe(36);
    expect(captionReadFrames('a'.repeat(200), 30)).toBe(
      framesFor(Math.ceil(200 / 15), 30),
    );
  });

  it('clips captions that run past the end of their scene and reports clipping', () => {
    const slot = firstSlot('title', 2);
    const inside = captionWindow(slot, { text: 'hello' }, 30);
    expect(inside).toEqual({
      startFrame: 0,
      durationFrames: 36,
      clipped: false,
    });
    const offsetBeyondEnd = captionWindow(
      slot,
      { text: 'late', offset_s: 1.95, duration_s: 2 },
      30,
    );
    expect(offsetBeyondEnd.clipped).toBe(true);
    const longDuration = captionWindow(
      slot,
      { text: 'long', duration_s: 5 },
      30,
    );
    expect(longDuration.durationFrames).toBe(60);
    expect(longDuration.clipped).toBe(true);
    const fullyOutside = captionWindow(
      slot,
      { text: 'gone', offset_s: 2, duration_s: 1 },
      30,
    );
    expect(fullyOutside.durationFrames).toBe(0);
    expect(fullyOutside.clipped).toBe(true);
  });

  it('clips narration windows to the scene slot boundary', () => {
    const slot = firstSlot('terminal', 2);
    const fits = audioWindow(slot, 1.5, 30);
    expect(fits).toEqual({
      startFrame: 0,
      durationFrames: 45,
      clipped: false,
    });
    const overflows = audioWindow(slot, 5, 30);
    expect(overflows.durationFrames).toBe(60);
    expect(overflows.clipped).toBe(true);
  });
});
