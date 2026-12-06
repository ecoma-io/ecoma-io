// Stories của motion token: tham chiếu trực quan + enforcement trên browser
// cho hợp đồng motion của Foundation (token trong styles/tokens.css, ánh xạ
// Tailwind trong styles/theme.css, keyframes trong styles/foundation.css).
// Cùng cấu trúc với tokens.stories.ts: showcase cho người xem, play function
// assert computed style của trình duyệt; reduced motion kiểm tra qua
// emulation media thật (CDP), không đọc source CSS để kết luận.
import { expect } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { h } from 'vue';
import {
  motionDurationNames,
  motionEaseNames,
  motionPresetNames,
} from './motion-tokens';

const meta = {
  title: 'Foundation/Motion',
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

// Nhãn hàng + element probe mang utility thuộc hợp đồng. Probe là bề mặt
// enforcement: play function đọc computed style từ probe thay vì assert tên
// class hay chuỗi nguồn.
const probe = (classes: string, dataAttr: string) =>
  h('div', {
    'data-motion-probe': dataAttr,
    class: ['size-6 rounded-md border border-border bg-secondary', classes],
    'aria-hidden': 'true',
  });

const label = (text: string) => h('code', { class: 'text-xs' }, text);

const row = (classes: string, attr: string, name: string) =>
  h('div', { class: 'flex items-center gap-2' }, [
    probe(classes, attr),
    label(name),
  ]);

// Chuỗi class utility phải là LITERAL: scanner của Tailwind không thấy class
// ghép bằng template interpolation (`duration-${name}` không sinh utility).
const durationProbeClasses: Record<
  (typeof motionDurationNames)[number],
  string
> = {
  micro: 'duration-micro',
  standard: 'duration-standard',
  deliberate: 'duration-deliberate',
};
const easeProbeClasses: Record<(typeof motionEaseNames)[number], string> = {
  standard: 'ease-standard',
  enter: 'ease-enter',
  exit: 'ease-exit',
  spring: 'ease-spring',
};
const presetProbeClasses: Record<(typeof motionPresetNames)[number], string> = {
  'fade-in': 'animate-ecoma-fade-in',
  'fade-out': 'animate-ecoma-fade-out',
  'overlay-in': 'animate-ecoma-overlay-in',
  'overlay-out': 'animate-ecoma-overlay-out',
  'spring-in': 'animate-ecoma-spring-in',
};

export const MotionTokens: Story = {
  render: () =>
    h('div', { class: 'grid gap-2 p-2' }, [
      h('p', { class: 'm-0 text-sm font-semibold' }, 'Durations'),
      ...motionDurationNames.map((name) =>
        row(
          ['transition-colors', durationProbeClasses[name]].join(' '),
          `duration-${name}`,
          `duration-${name} (--ecoma-duration-${name})`,
        ),
      ),
      h('p', { class: 'm-0 text-sm font-semibold' }, 'Easings'),
      ...motionEaseNames.map((name) =>
        row(
          ['transition-transform', easeProbeClasses[name]].join(' '),
          `ease-${name}`,
          `ease-${name} (--ecoma-ease-${name})`,
        ),
      ),
      h('p', { class: 'm-0 text-sm font-semibold' }, 'Overlay presets'),
      ...motionPresetNames.map((name) =>
        row(
          presetProbeClasses[name],
          `preset-${name}`,
          `animate-ecoma-${name}`,
        ),
      ),
    ]),
};

// CDPSession của vitest/browser chưa khai báo kiểu send(); story Button dùng
// cùng kiểu narrow có kiểm soát (tách helper chung cho 6 dòng là over-engine).
type CdpLike = {
  send: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

const reducedMotionEmulator = async () => {
  const { cdp } = await import('vitest/browser');
  const send = (cdp() as unknown as CdpLike).send.bind(cdp());
  return {
    set: (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      }),
  };
};

const frame = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

const probeEl = (root: HTMLElement, attr: string) => {
  const element = root.querySelector(`[data-motion-probe="${attr}"]`);
  if (!element) {
    throw new Error(`Missing motion probe ${attr}`);
  }
  return element;
};

// Computed style serialize duration theo giây ("0.15s"); token nguồn tính
// bằng mili-giây ("150ms"). So sánh thống nhất theo ms.
const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

export const MotionContract: Story = {
  render: () =>
    h('div', { class: 'grid gap-2 p-2' }, [
      h('div', { 'data-motion-theme': 'root', class: 'grid gap-2' }, [
        row(
          'transition-colors',
          'default-transition',
          'transition-colors (default)',
        ),
        ...motionDurationNames.map((name) =>
          row(
            ['transition-colors', durationProbeClasses[name]].join(' '),
            `duration-${name}`,
            `duration-${name}`,
          ),
        ),
        ...motionEaseNames.map((name) =>
          row(
            ['transition-transform', easeProbeClasses[name]].join(' '),
            `ease-${name}`,
            `ease-${name}`,
          ),
        ),
        ...motionPresetNames.map((name) =>
          row(
            presetProbeClasses[name],
            `preset-${name}`,
            `animate-ecoma-${name}`,
          ),
        ),
      ]),
      // Subtree dark: motion token phải cho giá trị giống section gốc.
      h('div', { 'data-motion-theme': 'dark', class: 'dark grid gap-2' }, [
        row('transition-colors', 'default-transition', 'transition-colors'),
        row(
          'transition-colors duration-deliberate',
          'duration-deliberate',
          'duration-deliberate',
        ),
      ]),
    ]),
  play: async ({ canvasElement }) => {
    const root = canvasElement;
    const stylesOf = (attr: string) => {
      const element = probeEl(root, attr);
      return getComputedStyle(element);
    };

    // Token resolve trên :root với giá trị hợp lý (ms trong dải cảm nhận được
    // nhưng ngắn; giá trị cụ thể nằm trong tokens.css, để test pin hợp đồng
    // mà không nhân bản con số).
    const rootStyles = getComputedStyle(document.documentElement);
    const msBounds: Record<string, [number, number]> = {
      '--ecoma-duration-micro': [50, 150],
      '--ecoma-duration-standard': [100, 250],
      '--ecoma-duration-deliberate': [150, 400],
    };
    for (const [variable, [min, max]] of Object.entries(msBounds)) {
      const raw = rootStyles.getPropertyValue(variable);
      await expect(raw, `${variable} resolves`).not.toBe('');
      const ms = Number.parseFloat(raw);
      await expect(
        Number.isFinite(ms) && ms >= min && ms <= max,
        `${variable} = ${raw} within [${min}, ${max}]ms`,
      ).toBe(true);
    }
    await expect(
      rootStyles.getPropertyValue('--ecoma-delay-step'),
      '--ecoma-delay-step resolves',
    ).toMatch(/^[\d.]+ms$/);
    for (const ease of motionEaseNames) {
      await expect(
        rootStyles.getPropertyValue(`--ecoma-ease-${ease}`),
        `--ecoma-ease-${ease} resolves`,
      ).toMatch(/cubic-bezier\(/);
    }

    // Default ngầm của mọi utility transition = timing standard.
    const def = stylesOf('default-transition');
    await expect(ms(def.transitionDuration)).toBe(
      ms(rootStyles.getPropertyValue('--ecoma-duration-standard')),
    );
    await expect(def.transitionTimingFunction).toBe(
      rootStyles.getPropertyValue('--ecoma-ease-standard'),
    );

    // Utility duration đặt tên ánh xạ tới computed duration.
    for (const name of motionDurationNames) {
      await expect(
        ms(stylesOf(`duration-${name}`).transitionDuration),
        `duration-${name} computed`,
      ).toBe(ms(rootStyles.getPropertyValue(`--ecoma-duration-${name}`)));
    }

    for (const name of motionEaseNames) {
      const computed = stylesOf(`ease-${name}`).transitionTimingFunction;
      await expect(computed).toContain('cubic-bezier');
      await expect(
        computed,
        `ease-${name} differs from the default where the token differs`,
      ).toBe(rootStyles.getPropertyValue(`--ecoma-ease-${name}`));
    }

    const presetContract: Record<string, [string, string, string]> = {
      'fade-in': [
        'ecoma-fade-in',
        '--ecoma-duration-standard',
        '--ecoma-ease-enter',
      ],
      'fade-out': [
        'ecoma-fade-out',
        '--ecoma-duration-standard',
        '--ecoma-ease-exit',
      ],
      'overlay-in': [
        'ecoma-overlay-in',
        '--ecoma-duration-deliberate',
        '--ecoma-ease-enter',
      ],
      'overlay-out': [
        'ecoma-overlay-out',
        '--ecoma-duration-standard',
        '--ecoma-ease-exit',
      ],
      'spring-in': [
        'ecoma-spring-in',
        '--ecoma-duration-deliberate',
        '--ecoma-ease-spring',
      ],
    };
    for (const [name, [keyframes, durationVar, easeVar]] of Object.entries(
      presetContract,
    )) {
      const styles = stylesOf(`preset-${name}`);
      await expect(styles.animationName, `preset ${name} name`).toBe(keyframes);
      await expect(
        ms(styles.animationDuration),
        `preset ${name} duration`,
      ).toBe(ms(rootStyles.getPropertyValue(durationVar)));
      await expect(
        styles.animationTimingFunction,
        `preset ${name} easing`,
      ).toBe(rootStyles.getPropertyValue(easeVar));
    }

    // Độc lập theme: mọi giá trị motion trong subtree dark phải giống section gốc.
    const darkSection = root.querySelector(
      '[data-motion-theme="dark"]',
    ) as HTMLElement;
    const darkDef = getComputedStyle(
      probeEl(darkSection, 'default-transition'),
    );
    await expect(darkDef.transitionDuration).toBe(def.transitionDuration);
    await expect(darkDef.transitionTimingFunction).toBe(
      def.transitionTimingFunction,
    );
    const darkDeliberate = getComputedStyle(
      probeEl(darkSection, 'duration-deliberate'),
    );
    await expect(ms(darkDeliberate.transitionDuration)).toBe(
      ms(rootStyles.getPropertyValue('--ecoma-duration-deliberate')),
    );
  },
};

// Hành vi transition thật: đổi màu khởi phát transition chạy đúng duration
// standard. Thời lượng đo qua Web Animations API (await finished), tất định
// và không fixed sleep. Đồng thời chứng minh transition chạy theo duration của
// token chứ không chỉ resolve được var.
export const TransitionRuns: Story = {
  render: () =>
    h('div', { class: 'p-2' }, [
      row('transition-colors', 'live', 'transition-colors'),
    ]),
  play: async ({ canvasElement }) => {
    const box = probeEl(canvasElement, 'live') as HTMLElement;
    // Inline style thắng mọi class bg- bất kể thứ tự phát sinh CSS của Tailwind.
    const before = getComputedStyle(box).backgroundColor;
    box.style.backgroundColor = 'var(--ecoma-color-primary)';
    const animations = box.getAnimations();
    await expect(animations.length).toBeGreaterThan(0);
    const startedAt = performance.now();
    await Promise.all(animations.map((animation) => animation.finished));
    const elapsed = performance.now() - startedAt;
    const standard = ms(
      getComputedStyle(document.documentElement).getPropertyValue(
        '--ecoma-duration-standard',
      ),
    );
    // Dải nới lỏng: scheduling của trình duyệt gây jitter quanh số ms danh nghĩa.
    await expect(
      elapsed,
      `transition elapsed ${elapsed}ms near ${standard}ms`,
    ).toBeGreaterThanOrEqual(standard - 20);
    await expect(elapsed).toBeLessThan(standard + 300);
    await expect(getComputedStyle(box).backgroundColor).not.toBe(before);
  },
};

// Hợp đồng reduced motion, kiểm tra qua emulation media thật: feedback thiết
// yếu ở lại, chuyển động đi. Biến thể Tailwind (motion-reduce:*) phải loại
// transition ở property level và preset overlay hoàn toàn, trong khi state
// vẫn hiển thị tức thời vì đổi màu áp dụng không cần animation.
export const ReducedMotion: Story = {
  render: () =>
    h('div', { class: 'grid gap-2 p-2' }, [
      row(
        'transition-colors motion-reduce:transition-none',
        'transition',
        'transition-colors + motion-reduce',
      ),
      row(
        'animate-ecoma-fade-in motion-reduce:animate-none',
        'preset',
        'preset + motion-reduce',
      ),
    ]),
  play: async ({ canvasElement }) => {
    const emulate = await reducedMotionEmulator();
    const transitionProbe = probeEl(canvasElement, 'transition') as HTMLElement;
    const presetProbe = probeEl(canvasElement, 'preset');
    try {
      // Baseline chưa reduce: motion vẫn chạy, để chứng minh emulate hoạt động.
      await emulate.set('no-preference');
      await frame();
      await expect(
        getComputedStyle(transitionProbe).transitionProperty,
      ).not.toBe('none');
      await expect(getComputedStyle(presetProbe).animationName).toBe(
        'ecoma-fade-in',
      );

      // Đã reduce: transition bị gỡ ở property level, keyframe không chạy.
      await emulate.set('reduce');
      await frame();
      await expect(getComputedStyle(transitionProbe).transitionProperty).toBe(
        'none',
      );
      await expect(getComputedStyle(presetProbe).animationName).toBe('none');

      // Bỏ motion không được làm mất feedback: đổi màu vẫn áp dụng tức thời.
      const before = getComputedStyle(transitionProbe).backgroundColor;
      transitionProbe.style.backgroundColor = 'var(--ecoma-color-primary)';
      await frame();
      await expect(getComputedStyle(transitionProbe).backgroundColor).not.toBe(
        before,
      );
    } finally {
      await emulate.set('');
    }
  },
};

// Choreography: delay vào nối tiếp của MỘT nhóm là thành phần soạn thảo từ
// token --ecoma-delay-step qua calc(); index đến 8 thì chặn để phần tử cuối
// của nhóm dài không trôi quá xa. Class delay phải là literal (scanner
// Tailwind không thấy class ghép). Assert computed animation-delay theo đúng
// bội của token, gồm cả trần cap.
export const ChoreographyDelay: Story = {
  render: () =>
    h('div', { class: 'grid gap-2 p-2' }, [
      [1, 2, 99].map((index) =>
        h(
          'div',
          {
            'data-motion-probe': `choreo-${index}`,
            class: [
              'size-6 rounded-md border border-border bg-secondary',
              'animate-ecoma-spring-in',
              '[animation-delay:calc(min(var(--stagger-index,0),8)*var(--ecoma-delay-step))]',
            ].join(' '),
            style: { '--stagger-index': String(index) },
            'aria-hidden': 'true',
          },
          [],
        ),
      ),
    ]),
  play: async ({ canvasElement }) => {
    const rootStyles = getComputedStyle(document.documentElement);
    const step = ms(rootStyles.getPropertyValue('--ecoma-delay-step'));
    const delayOf = (attr: string) =>
      ms(getComputedStyle(probeEl(canvasElement, attr)).animationDelay);
    await expect(delayOf('choreo-1')).toBe(step);
    await expect(delayOf('choreo-2')).toBe(2 * step);
    await expect(delayOf('choreo-99'), 'index capped at 8').toBe(8 * step);
  },
};
