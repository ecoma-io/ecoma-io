import { describe, expect, it } from 'vitest';
import {
  motionDurationNames,
  motionEaseNames,
  motionPresetNames,
} from './motion-tokens';

describe('motion token contracts', () => {
  it('declares every duration and easing name exactly once (no aliasing)', () => {
    // 'standard' tồn tại ở cả hai namespace (--ecoma-duration-* và
    // --ecoma-ease-*), không phải alias; uniqueness check trong từng list.
    expect(new Set(motionDurationNames).size).toBe(motionDurationNames.length);
    expect(new Set(motionEaseNames).size).toBe(motionEaseNames.length);
  });

  it('declares every motion preset exactly once', () => {
    expect(new Set(motionPresetNames).size).toBe(motionPresetNames.length);
  });

  it('keeps the minimal duration scale (micro/standard/deliberate)', () => {
    expect(motionDurationNames).toHaveLength(3);
  });

  it('keeps the enter/exit easing roles plus the standard default and the spring release', () => {
    expect(motionEaseNames).toEqual(['standard', 'enter', 'exit', 'spring']);
  });
});
