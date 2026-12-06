/**
 * Hiệu ứng âm thanh UI tổng hợp bằng Web Audio API: không file âm thanh,
 * không phụ thuộc runtime mới. Toàn bộ preset là dữ liệu tone ngắn (dưới
 * 100ms) phát qua một AudioContext dùng chung, khởi tạo lười bên trong lời
 * phát đầu tiên, tức là trong user activation thật (click/Enter), nên
 * không vấp autoplay policy và không mất activation qua async.
 */

/** Tên các sound preset mà UI component có thể phát. */
export const soundPresetNames = ['click', 'toggle', 'check', 'select'] as const;

export type SoundPresetName = (typeof soundPresetNames)[number];

/** Một nhịp oscillator: dạng sóng, quét tần số (tuỳ chọn), thời lượng, đỉnh gain. */
interface SoundTone {
  readonly type: OscillatorType;
  readonly from: number;
  readonly to?: number;
  readonly duration: number;
  readonly gain: number;
}

/**
 * Bảng tổng hợp theo preset. Âm phải subtle và ngắn để lặp click không gây
 * ồn; khung bao gain (attack nhanh + decay mũ về ~0) tránh tiếng "pop".
 */
const soundPresetTones: Record<SoundPresetName, readonly SoundTone[]> = {
  click: [{ type: 'sine', from: 1800, to: 1100, duration: 0.05, gain: 0.25 }],
  toggle: [{ type: 'sine', from: 600, to: 950, duration: 0.07, gain: 0.3 }],
  check: [{ type: 'sine', from: 1500, to: 1000, duration: 0.06, gain: 0.25 }],
  select: [{ type: 'sine', from: 2000, duration: 0.045, gain: 0.2 }],
};

/** Sàn gain cho envelope mũ (0 khiến exponentialRamp ném lỗi). */
const minGain = 0.0001;

const attackSeconds = 0.008;

const replayThrottleMs = 60;

const audioContextRef: { current: AudioContext | null } = { current: null };

/**
 * Đọc tham chiếu qua hàm để TS không narrow kiểu về `null` của initializer.
 * @returns Context hiện tại, hoặc `null` khi chưa khởi tạo.
 */
function currentAudioContext(): AudioContext | null {
  return audioContextRef.current;
}

let soundEnabled = true;
let soundVolume = 0.4;

const lastPlayedAt = new Map<SoundPresetName, number>();

/**
 * Lấy AudioContext dùng chung: đọc constructor từ `window` tại từng lời phát
 * (an toàn SSR, cho phép test thay constructor), tái dùng sau khi khởi tạo
 * và dựng lại nếu context đã `closed`. Trả `null` khi môi trường không có
 * âm thanh, nên lời phát phải no-op, không bao giờ ném ra ngoài.
 * @returns Context dùng chung, hoặc `null` khi Web Audio không khả dụng.
 */
function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  // DOM lib khai báo AudioContext luôn tồn tại; thực tế trình duyệt cũ thiếu
  // nên type tuỳ chọn để check được chân trị.
  const ContextConstructor = (
    window as Window & { AudioContext?: typeof AudioContext }
  ).AudioContext;
  if (!ContextConstructor) return null;
  const existing = currentAudioContext();
  if (existing && existing.state !== 'closed') return existing;
  try {
    audioContextRef.current = new ContextConstructor();
  } catch {
    audioContextRef.current = null;
  }
  return currentAudioContext();
}

function scheduleTone(
  context: AudioContext,
  tone: SoundTone,
  baseTime: number,
): void {
  const oscillator = context.createOscillator();
  const amplifier = context.createGain();
  oscillator.type = tone.type;
  oscillator.frequency.setValueAtTime(tone.from, baseTime);
  if (tone.to !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(
      tone.to,
      baseTime + tone.duration,
    );
  }
  amplifier.gain.setValueAtTime(minGain, baseTime);
  amplifier.gain.exponentialRampToValueAtTime(
    Math.max(tone.gain * soundVolume, minGain),
    baseTime + attackSeconds,
  );
  amplifier.gain.exponentialRampToValueAtTime(
    minGain,
    baseTime + tone.duration,
  );
  oscillator.connect(amplifier).connect(context.destination);
  oscillator.start(baseTime);
  oscillator.stop(baseTime + tone.duration + 0.02);
}

/**
 * Phát một sound preset. Không bao giờ ném lỗi và không bao giờ chờ đợi UI:
 * mọi thất bại (không có Web Audio, context từ chối resume, scheduling lỗi)
 * bị nuốt để âm thanh không bao giờ phá tương tác. Gọi từ handler click của
 * component để nằm trong user activation.
 * @param preset - Tên preset cần phát.
 */
export function playSound(preset: SoundPresetName): void {
  if (!soundEnabled || soundVolume <= 0) return;
  const now = Date.now();
  if (now - (lastPlayedAt.get(preset) ?? -Infinity) < replayThrottleMs) return;
  const context = ensureAudioContext();
  if (!context) return;
  try {
    // Resume phải được gọi trong chính handler có user activation; promise
    // chỉ được void + catch để không sinh unhandled rejection.
    if (context.state === 'suspended' || context.state === 'interrupted') {
      void context.resume().catch(() => undefined);
    }
    schedulePresetTones(context, preset, context.currentTime);
    // Chỉ ghi dấu sau khi scheduling thành công để lần phát lỗi không bị throttle.
    lastPlayedAt.set(preset, now);
  } catch {
    // Không có âm thanh là trạng thái hợp lệ của UI; nuốt lỗi.
  }
}

function schedulePresetTones(
  context: AudioContext,
  preset: SoundPresetName,
  baseTime: number,
): void {
  for (const tone of soundPresetTones[preset]) {
    scheduleTone(context, tone, baseTime);
  }
}

/**
 * Bật/tắt toàn bộ hiệu ứng âm thanh của UI. Mặc định bật.
 * @param enabled - `false` để mọi lời phát sau đó thành no-op.
 */
export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled;
}

/**
 * Đặt âm lượng chung cho mọi preset. Giá trị ngoài `[0, 1]` được chặn vào
 * khoảng; giá trị không phải số hữu hạn bị bỏ qua.
 * @param volume - Âm lượng từ 0 (im lặng) đến 1.
 */
export function setSoundVolume(volume: number): void {
  if (!Number.isFinite(volume)) return;
  soundVolume = Math.min(Math.max(volume, 0), 1);
}
