import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as soundModule from './sound';

class FakeOscillatorNode {
  type = 'sine';
  frequency = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  connect = vi.fn((node: unknown) => node);
  start = vi.fn();
  stop = vi.fn();
}

class FakeGainNode {
  gain = {
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  };
  connect = vi.fn((node: unknown) => node);
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  state = 'running';
  currentTime = 0;
  destination = { fake: 'destination' };
  resume = vi.fn(() => Promise.resolve());
  createOscillator = vi.fn(() => new FakeOscillatorNode());
  createGain = vi.fn(() => new FakeGainNode());

  constructor() {
    FakeAudioContext.instances.push(this);
  }
}

const oscillatorsOf = (context: FakeAudioContext) =>
  context.createOscillator.mock.results.map(
    (result) => result.value as FakeOscillatorNode,
  );

const gainsOf = (context: FakeAudioContext) =>
  context.createGain.mock.results.map((result) => result.value as FakeGainNode);

/**
 * Lấy instance theo index kèm guard expect thay cho non-null assertion.
 * @param index - Vị trí instance trong registry.
 * @returns Instance sau khi expect khẳng định nó tồn tại.
 */
function instanceAt(index = 0): FakeAudioContext {
  const instance = FakeAudioContext.instances.at(index);
  expect(instance).toBeDefined();
  return instance as FakeAudioContext;
}

describe('sound', () => {
  let sound: typeof soundModule;

  beforeEach(async () => {
    // Singleton module-level (context, enabled, volume, throttle) phải sạch
    // cho từng test: reset registry rồi import lại module.
    vi.resetModules();
    sound = await import('./sound');
    FakeAudioContext.instances.length = 0;
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('exposes the four preset names', () => {
    expect(sound.soundPresetNames).toEqual([
      'click',
      'toggle',
      'check',
      'select',
    ]);
  });

  it('plays each preset tone through a single shared AudioContext', () => {
    for (const preset of sound.soundPresetNames) {
      sound.playSound(preset);
    }
    expect(FakeAudioContext.instances).toHaveLength(1);
    const context = instanceAt();
    expect(oscillatorsOf(context)).toHaveLength(sound.soundPresetNames.length);
    const click = oscillatorsOf(context)[0] as FakeOscillatorNode;
    expect(click.type).toBe('sine');
    expect(click.frequency.setValueAtTime).toHaveBeenCalledWith(1800, 0);
    expect(click.frequency.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      1100,
      expect.any(Number),
    );
    expect(click.stop).toHaveBeenCalledWith(expect.any(Number));
  });

  it('reuses the same AudioContext across plays', () => {
    sound.playSound('click');
    sound.playSound('toggle');
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it('recreates the AudioContext after it is closed', () => {
    sound.playSound('click');
    const first = instanceAt();
    first.state = 'closed';
    sound.playSound('toggle');
    expect(FakeAudioContext.instances).toHaveLength(2);
    expect(instanceAt(1)).not.toBe(first);
  });

  it('resumes a suspended context', () => {
    sound.playSound('click');
    const context = instanceAt();
    context.state = 'suspended';
    sound.playSound('toggle');
    expect(context.resume).toHaveBeenCalled();
  });

  it('resumes an interrupted context', () => {
    sound.playSound('click');
    const context = instanceAt();
    context.state = 'interrupted';
    sound.playSound('toggle');
    expect(context.resume).toHaveBeenCalled();
  });

  it('does not resume a running context', () => {
    sound.playSound('click');
    sound.playSound('toggle');
    expect(instanceAt().resume).not.toHaveBeenCalled();
  });

  it('is a no-op outside the browser (SSR)', () => {
    vi.unstubAllGlobals();
    expect(() => {
      sound.playSound('click');
    }).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('is a no-op when the AudioContext constructor is missing', () => {
    vi.stubGlobal('window', {});
    expect(() => {
      sound.playSound('click');
    }).not.toThrow();
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('is a no-op when constructing the context throws, and recovers later', () => {
    const throwingCtor = vi.fn(function (this: FakeAudioContext) {
      throw new Error('no audio device');
    });
    vi.stubGlobal('window', { AudioContext: throwingCtor });
    expect(() => {
      sound.playSound('click');
    }).not.toThrow();
    vi.stubGlobal('window', { AudioContext: FakeAudioContext });
    sound.playSound('toggle');
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it('swallows scheduling errors without throttling the next play', () => {
    vi.useFakeTimers();
    sound.playSound('click');
    const context = instanceAt();
    vi.advanceTimersByTime(70);
    context.createOscillator.mockImplementationOnce(() => {
      throw new Error('scheduling failed');
    });
    // Lần phát lỗi: ngoài cửa sổ throttle nhưng scheduling ném lỗi.
    expect(() => {
      sound.playSound('click');
    }).not.toThrow();
    // Lỗi không ghi dấu throttle → lần phát ngay sau đó vẫn được lập lịch.
    sound.playSound('click');
    expect(context.createOscillator).toHaveBeenCalledTimes(3);
  });

  it('does not play when disabled, and plays again when re-enabled', () => {
    sound.setSoundEnabled(false);
    sound.playSound('click');
    expect(FakeAudioContext.instances).toHaveLength(0);
    sound.setSoundEnabled(true);
    sound.playSound('click');
    expect(FakeAudioContext.instances).toHaveLength(1);
  });

  it('does not play at volume 0', () => {
    sound.setSoundVolume(0);
    sound.playSound('click');
    expect(FakeAudioContext.instances).toHaveLength(0);
  });

  it('scales the envelope peak with volume', () => {
    sound.setSoundVolume(0.5);
    sound.playSound('click');
    const gain = gainsOf(instanceAt())[0] as FakeGainNode;
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      0.125,
      expect.any(Number),
    );
  });

  it('clamps volume above 1 and below 0', () => {
    sound.setSoundVolume(5);
    sound.playSound('click');
    const gain = gainsOf(instanceAt())[0] as FakeGainNode;
    // Peak bằng tone.gain (0.25) vì âm lượng đã clamp từ 5 về 1.
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      0.25,
      expect.any(Number),
    );
    sound.setSoundVolume(-2);
    sound.playSound('toggle');
    // Âm lượng âm bị clamp về 0, nên phát thành no-op, không oscillator mới.
    expect(oscillatorsOf(instanceAt())).toHaveLength(1);
  });

  it('ignores non-finite volume', () => {
    sound.setSoundVolume(Number.NaN);
    sound.playSound('click');
    // NaN bị bỏ qua nên mặc định 0.4 vẫn hiệu lực (peak 0.25 * 0.4 = 0.1).
    const gain = gainsOf(instanceAt())[0] as FakeGainNode;
    expect(gain.gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(
      0.1,
      expect.any(Number),
    );
  });

  it('throttles repeated plays of the same preset but not different presets', () => {
    vi.useFakeTimers();
    sound.playSound('click');
    vi.advanceTimersByTime(30);
    sound.playSound('toggle');
    sound.playSound('click');
    const context = instanceAt();
    // click lần 2 trong cửa sổ throttle 60ms bị chặn; toggle khác preset thì không.
    expect(oscillatorsOf(context)).toHaveLength(2);
    vi.advanceTimersByTime(70);
    sound.playSound('click');
    expect(oscillatorsOf(context)).toHaveLength(3);
  });

  it('leaves static-frequency presets without a frequency sweep', () => {
    sound.playSound('select');
    const select = oscillatorsOf(instanceAt())[0] as FakeOscillatorNode;
    expect(
      select.frequency.exponentialRampToValueAtTime,
    ).not.toHaveBeenCalled();
    expect(select.frequency.setValueAtTime).toHaveBeenCalledWith(2000, 0);
  });
});
