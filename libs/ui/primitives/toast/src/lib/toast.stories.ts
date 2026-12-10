// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility v0.41.0  + nhóm F motion contract:
//   A. Variants & sizes            — layout chuẩn, dark (in-tree nên đo
//                                    luminance thật, không phải wrapper-only).
//   B. Semantic & accessible names — region/announce/close/li data-status.
//   C. Keyboard & focus            — F8 vào viewport, Tab tới close, Enter đóng.
//   D. Native behavior             — auto-dismiss, hover pause timer.
//   E. Accessibility edge cases    — stacking nhiều toast, mô tả dài.
//   F. Motion contract             — fade-in enter + fade-out EXIT (reka
//                                    Presence giữ mounted tới animationend),
//                                    reduced-motion mở/đóng tức thời.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@workspace/ui-foundation';
import { defineComponent, h } from 'vue';

import { ToastProvider, useToast } from '@workspace/ui-toast';

const meta = {
  title: 'Primitives/Toast',
  component: ToastProvider,
  tags: ['autodocs'],
} satisfies Meta<typeof ToastProvider>;

export default meta;
type Story = StoryObj<typeof meta>;

// Preset CDPSession.send của vitest/browser (chưa được khai báo kiểu).
type CdpLike = {
  send: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// Item đầu tiên của stack (newest-first), throw thay vì undefined để các
// play function type-safe không cần phủ ! ở mọi thao tác xuống dưới.
const firstToast = (canvasElement: HTMLElement): HTMLElement => {
  const item = within(canvasElement).getAllByRole('listitem')[0];
  if (!item) {
    throw new Error('toast listitem missing');
  }
  return item;
};

// Normal hóa duration về ms để so với token var (Chrome serialize '0.15s').
const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

const token = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name);

// Nút của app thật: bắn toast qua useToast (inject provider).
const AddButton = defineComponent({
  props: {
    title: { type: String, required: true },
    description: { type: String, default: undefined },
    status: { type: String, default: undefined },
    duration: { type: Number, default: undefined },
  },
  setup(props) {
    const toast = useToast();
    const add = () => {
      toast.add({
        title: props.title,
        description: props.description,
        status: props.status,
        duration: props.duration,
      });
    };
    return () =>
      h(
        'button',
        { 'data-testid': 'add', onClick: add },
        props.status === 'success' ? 'Save changes' : 'Show toast',
      );
  },
});

const waitGone = async (toasts: () => HTMLElement[], maxFrames = 60) => {
  for (let frameIndex = 0; frameIndex < maxFrames; frameIndex += 1) {
    if (toasts().length === 0) {
      return;
    }
    await raf();
  }
  throw new Error('toast did not dismiss in time');
};

// Đợi CDP emulation reduced-motion có hiệu lực thật (media query match).
const waitReducedMotion = async () => {
  for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    await raf();
  }
  throw new Error('reduced-motion emulation did not apply within 20 frames');
};

const setReducedMotion = async (value: string) => {
  const { cdp } = await import('vitest/browser');
  const session = cdp() as unknown as CdpLike;
  await session.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }],
  });
};

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Default: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton
            title="Changes saved"
            description="Your workspace settings are up to date."
            status="success"
          />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('add'));
    const region = canvasElement.querySelector('[role="region"]');
    console.log('REGION:', region?.innerHTML);
    const toast = firstToast(canvasElement);
    // Toast card góc dưới-phải màn hình (viewport class định vị fixed).
    const { x, y, width, height } = toast.getBoundingClientRect();
    await expect(
      x + width <= window.innerWidth + 1,
      `right edge ${x + width}`,
    ).toBe(true);
    await expect(
      y + height <= window.innerHeight + 1,
      `bottom edge ${y + height}`,
    ).toBe(true);
    await expect(height >= 24, `toast height ${height}`).toBe(true);
    // Nút close có accessible name (sr-only "Close").
    const closeButton = toast.querySelector('button');
    if (!closeButton) {
      throw new Error('close button missing');
    }
    await expect(closeButton).toHaveAccessibleName('Close');
  },
};

export const DarkTheme: Story = {
  // Viewport render IN-TREE (không portal) nên theme dark trên wrapper áp
  // dụng thật lên toast card, đo luminance nền card trực tiếp.
  render: () => ({
    components: { ToastProvider, AddButton },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <ToastProvider>
          <AddButton title="Changes saved" status="success" />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('add'));
    const toast = firstToast(canvasElement);
    const background = parseCssColor(getComputedStyle(toast).backgroundColor);
    if (!background) {
      throw new Error('toast background unparseable');
    }
    await expect(relativeLuminance(background) < 0.25).toBe(true);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const SemanticRoles: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton
            title="Changes saved"
            description="Your workspace settings are up to date."
            status="success"
          />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Trước khi có toast: region viewport có nhãn mặc định của reka.
    const region = canvas.getByRole('region');
    await expect(region, 'semantic-region').toHaveAccessibleName(
      'Notifications (F8)',
    );

    await userEvent.click(canvas.getByTestId('add'));
    const toast = firstToast(canvasElement);
    // data-status phản chiếu trạng thái (convention reka/radix).
    await expect(toast, 'semantic-status').toHaveAttribute(
      'data-status',
      'success',
    );
    await expect(toast, 'semantic-state').toHaveAttribute('data-state', 'open');
    // Announce của reka: sr-only role="alert" render trễ (2 frame rAF hoặc
    // 1s), poll nội dung, phải chứa title + description (đúng 1 live
    // region: KHÔNG tự dựng region nào khác cạnh nó).
    let announceText = '';
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      announceText = canvas.queryByRole('alert')?.textContent ?? '';
      if (announceText.includes('Changes saved')) {
        break;
      }
      await raf();
    }
    await expect(
      announceText.includes('Changes saved'),
      'semantic-announce-title',
    ).toBe(true);
    await expect(
      announceText.includes('Your workspace settings'),
      'semantic-announce-description',
    ).toBe(true);
    // Đúng MỘT live region: không region tự dựng nào cạnh announce reka
    // (hai region cùng nội dung sẽ bị screen reader đọc kép).
    await expect(canvas.queryByRole('status')).toBeNull();
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardNavigation: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton title="Changes saved" status="success" />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('add'));
    const region = canvas.getByRole('region');

    // Hotkey mặc định F8 của reka: focus vào phần tử list của viewport
    // (ol tabindex=-1), poll vì focus qua listener window lệch vài frame.
    await userEvent.keyboard('{F8}');
    const list = region.querySelector('ol');
    if (!list) {
      throw new Error('viewport ol missing');
    }
    let focusedList = false;
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      if (document.activeElement === list) {
        focusedList = true;
        break;
      }
      await raf();
    }
    await expect(focusedList, 'keyboard-f8-focus').toBe(true);

    // Tab từ viewport: li (tabindex=0 của reka) trước, rồi tới nút close.
    await userEvent.keyboard('{Tab}');
    await userEvent.keyboard('{Tab}');
    const active = document.activeElement as HTMLElement | null;
    await expect(active?.closest('li') === null, 'keyboard-tab-in-toast').toBe(
      false,
    );
    await expect(active, 'keyboard-close-name').toHaveAccessibleName('Close');
    await userEvent.keyboard('{Enter}');
    await waitGone(() => [...canvasElement.querySelectorAll('li')]);
    await expect(canvasElement.querySelectorAll('li')).toHaveLength(0);
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const AutoDismiss: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <!-- duration ngắn hơn mặc định để story không kéo dài. -->
          <AddButton title="Auto dismissed" :duration="1500" />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('add'));
    await expect(canvas.getAllByRole('listitem').length >= 1).toBe(true);
    // Tự tắt sau 1500ms + exit animation ~150ms + biên event loop.
    await waitGone(() => [...canvasElement.querySelectorAll('li')], 400);
    await expect(canvasElement.querySelectorAll('li')).toHaveLength(0);
  },
};

export const HoverPausesDismiss: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton title="Paused while reading" :duration="1500" />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { userEvent: realUserEvent } = await import('vitest/browser');
    await realUserEvent.click(canvas.getByTestId('add'));
    const toast = firstToast(canvasElement);

    // Giữ pointer trên toast: timer pause, sau 2.2x duration vẫn còn mở.
    // force bỏ actionability wait: toast hết hạn đúng 1.5s, dưới tải
    // full-suite bước chờ ổn định thị giác có thể vượt mức đó và toast
    // detach giữa hover, loop retry không bao giờ ăn lại.
    await realUserEvent.hover(toast, { force: true });
    await new Promise((resolve) => {
      setTimeout(resolve, 2300);
    });
    await expect(canvasElement.querySelectorAll('li').length >= 1).toBe(true);

    // Rời pointer: timer resume, toast đóng trong ~duration + exit + biên.
    await realUserEvent.click(canvas.getByTestId('add'), {
      // click lại nút để di chuyển pointer ra khỏi toast (unhover).
    });
    await waitGone(() => [...canvasElement.querySelectorAll('li')], 400);
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const StackingOrder: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton
            title="Đã lưu cấu hình"
            description="Mô tả localization dài: bản dịch tiếng Việt của thông báo này có thể tràn thẻ toast nếu layout không wrap đúng — toast phải giữ mô tả đầy đủ trong khối card."
          />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const { userEvent: realUserEvent } = await import('vitest/browser');
    // Bắn 3 toast liên tiếp, store prepend (mới nhất trên cùng).
    await realUserEvent.click(canvas.getByTestId('add'));
    await realUserEvent.click(canvas.getByTestId('add'));
    await realUserEvent.click(canvas.getByTestId('add'));
    const toasts = canvas.getAllByRole('listitem');
    await expect(toasts).toHaveLength(3);
    // Newest-first: toast hiển thị đầu là lần bắn CUỐI (cùng title nên so
    // vị trí y tăng dần xuống dưới).
    const ys = toasts.map((toast) => toast.getBoundingClientRect().y);
    for (let index = 1; index < ys.length; index += 1) {
      const previous = ys[index - 1];
      const current = ys[index];
      if (previous === undefined || current === undefined) {
        throw new Error('unexpected toast rect index');
      }
      await expect(current >= previous).toBe(true);
    }
    // Toast dài nhất không tràn chiều rộng màn hình (wrap trong max-w-sm).
    const widest = Math.max(
      ...toasts.map((toast) => toast.getBoundingClientRect().width),
    );
    await expect(widest <= window.innerWidth, `widest ${widest}`).toBe(true);
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

export const FadeInFadeOutMotion: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton title="Motion contract" status="success" />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // ENTER: fade-in đúng token (name + duration + easing ease-enter).
    await userEvent.click(canvas.getByTestId('add'));
    const toast = firstToast(canvasElement);
    const enterStyles = getComputedStyle(toast);
    await expect(enterStyles.animationName).toBe('ecoma-fade-in');
    await expect(ms(enterStyles.animationDuration)).toBe(
      ms(token('--ecoma-duration-standard')),
    );
    await expect(enterStyles.animationTimingFunction).toBe(
      token('--ecoma-ease-enter'),
    );

    // EXIT: click close → data-state=closed, animation ĐỔI sang fade-out
    // (ease-exit) và item VẪN mounted trong lúc exit chạy (reka Presence
    // giữ tới animationend, anti-unmountSuspended là hướng ngược lại).
    await userEvent.click(toast.querySelector('button') as HTMLElement);
    let exitStyles: CSSStyleDeclaration | null = null;
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      const current = canvasElement.querySelector('li');
      if (
        current &&
        getComputedStyle(current).animationName === 'ecoma-fade-out'
      ) {
        exitStyles = getComputedStyle(current);
        break;
      }
      await raf();
    }
    if (!exitStyles) {
      throw new Error('exit fade-out animation never observed');
    }
    await expect(exitStyles.animationName).toBe('ecoma-fade-out');
    await expect(ms(exitStyles.animationDuration)).toBe(
      ms(token('--ecoma-duration-standard')),
    );
    await expect(exitStyles.animationTimingFunction).toBe(
      token('--ecoma-ease-exit'),
    );
    await expect(firstToast(canvasElement).getAttribute('data-state')).toBe(
      'closed',
    );

    // Sau exit: item gỡ khỏi DOM.
    await waitGone(() => [...canvasElement.querySelectorAll('li')]);
    await expect(canvasElement.querySelectorAll('li')).toHaveLength(0);
  },
};

export const ReducedMotionInstant: Story = {
  render: () => ({
    components: { ToastProvider, AddButton },
    template: `
      <div class="bg-background text-foreground p-4">
        <ToastProvider>
          <AddButton title="Motion reduced" status="success" />
        </ToastProvider>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await setReducedMotion('reduce');
    try {
      await waitReducedMotion();
      // Mở: KHÔNG có enter animation (gate motion-safe chặn).
      await userEvent.click(canvas.getByTestId('add'));
      const toast = firstToast(canvasElement);
      await expect(getComputedStyle(toast).animationName).toBe('none');

      // Đóng: tức thời, không fade-out, item gỡ trong vài frame.
      await userEvent.click(toast.querySelector('button') as HTMLElement);
      for (let frameIndex = 0; frameIndex < 6; frameIndex += 1) {
        const remaining = canvasElement.querySelectorAll('li');
        if (remaining.length === 0) {
          break;
        }
        // Không được bắt thấy fade-out đang chạy.
        const remainingItem = remaining[0];
        if (remainingItem) {
          await expect(getComputedStyle(remainingItem).animationName).not.toBe(
            'ecoma-fade-out',
          );
        }
        await raf();
      }
      await expect(canvasElement.querySelectorAll('li')).toHaveLength(0);
    } finally {
      await setReducedMotion('');
    }
  },
};
