// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            — token content, dark.
//   B. Semantic & accessible names — aria-describedby trigger → content.
//   C. Keyboard & focus            — focus mở, Esc dismiss, không trap.
//   D. Native behavior             — hover mở/đóng (kết thúc story phải
//                                    hover phần tử trung tính).
//   E. Accessibility edge cases    — nội dung dài wrap, không focusable
//                                    trong content (1.4.13).
//
// Mọi story kết thúc với tooltip ĐÃ ĐÓNG (blur/Esc/hover ra wrapper trung
// tính), reka set aria-describedby/aria-hidden theo trạng thái, content
// còn mở cuối story sẽ sai trạng thái khi axe chạy.
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
} from '@ecoma-io/ui-foundation';

import { Tooltip } from '@ecoma-io/ui-tooltip';

const meta = {
  title: 'Primitives/Tooltip',
  component: Tooltip,
  tags: ['autodocs'],
  argTypes: {
    side: {
      control: 'select',
      options: ['top', 'right', 'bottom', 'left'],
      description: 'Vị trí content so với trigger.',
    },
    delayDuration: {
      control: 'number',
      description: 'Độ trễ mở khi hover (ms). Focus mở tức thời.',
    },
  },
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

// Tooltip portal ra body: lấy content qua aria-describedby của trigger.
const describedContent = (trigger: Element): Element | null => {
  const id = trigger.getAttribute('aria-describedby');
  return id ? document.getElementById(id) : null;
};

// Sau khi mở, content phải tồn tại: throw thay vì dùng toán tử ! (cấm bởi
// lint) và cho TS narrow về Element ở các assertion phía sau.
const requireContent = (trigger: Element): Element => {
  const found = describedContent(trigger);
  if (!found) {
    throw new Error('hover/focus must open the tooltip content');
  }
  return found;
};

const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 20);
  });

const closeSettle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 400);
  });

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const ContentTokens: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <span class="bg-primary text-primary-foreground" aria-hidden="true"></span>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('ContentTokens story must render a wrapper <div>');
    }
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });
    await userEvent.hover(trigger);
    // waitFor thay cho sleep cố định: dưới tải full-suite 20ms không đủ.
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    const content = requireContent(trigger);
    const container = content.parentElement;
    if (!container) {
      throw new Error('tooltip content must have a styled container');
    }
    const reference = canvasElement.querySelectorAll('span')[0];
    if (!reference) {
      throw new Error('ContentTokens story must render a token reference');
    }
    // Content dùng đúng cặp primary/primary-foreground đã enforce.
    await expect(getComputedStyle(container).backgroundColor).toBe(
      getComputedStyle(reference).backgroundColor,
    );
    await expect(getComputedStyle(container).color).toBe(
      getComputedStyle(reference).color,
    );
    // Content nằm trên nền wrapper: đo non-text 3:1 của nền tooltip so nền
    // trang (1.4.11, nền primary trên background).
    const fg = parseCssColor(getComputedStyle(container).backgroundColor);
    const bg = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!fg || !bg) {
      throw new Error('ContentTokens colors unparseable');
    }
    await expect(
      contrastRatio(fg, bg) >= 3,
      `tooltip background contrast ${contrastRatio(fg, bg)} >= 3`,
    ).toBe(true);
    // userEvent.hover của storybook là dispatch-based: KHÔNG phát
    // pointerleave trên phần tử trước đó nên không thể đóng tooltip bằng
    // hover-out. Đóng bằng Esc; hover wrapper chỉ để hạ pointer về chỗ
    // trung tính cuối story.
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(describedContent(trigger)).toBeNull();
    await userEvent.hover(wrapper);
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Tooltip },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-8']">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <span class="bg-primary text-primary-foreground" aria-hidden="true"></span>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Portal gắn ra body nên class theme đặt ở body, đúng hợp đồng app
    // thật (class .dark trên app shell chứa portal).
    document.body.classList.add(darkThemeClassName);
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DarkTheme story must render a wrapper <div>');
    }
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });
    await userEvent.hover(trigger);
    // waitFor thay cho sleep cố định: dưới tải full-suite 20ms không đủ.
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    const content = requireContent(trigger);
    const container = content.parentElement;
    const reference = canvasElement.querySelectorAll('span')[0];
    if (!container || !reference) {
      throw new Error('DarkTheme story must render a token reference');
    }
    // Trong dark, content chuyển đúng giá trị dark của token (so tham chiếu
    // trong cùng wrapper dark).
    await expect(getComputedStyle(container).backgroundColor).toBe(
      getComputedStyle(reference).backgroundColor,
    );
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(describedContent(trigger)).toBeNull();
    await userEvent.hover(wrapper);
    document.body.classList.remove(darkThemeClassName);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const DescribedByAssociation: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });
    // Đóng: trigger KHÔNG mang aria-describedby (không reference treo).
    await expect(trigger.getAttribute('aria-describedby')).toBeNull();
    await userEvent.hover(trigger);
    await settle();
    const content = requireContent(trigger);
    await expect(content.getAttribute('role')).toBe('tooltip');
    await expect(content.textContent).toBe('Nội dung mẹo bổ sung');
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DescribedByAssociation story must render a wrapper');
    }
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(describedContent(trigger)).toBeNull();
    await userEvent.hover(wrapper);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const FocusOpensAndEscapeDismisses: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8 flex flex-col gap-2">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <button type="button">Sau tooltip</button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });
    const after = canvas.getByRole('button', { name: 'Sau tooltip' });

    // Focus bằng bàn phím (Tab) mở tooltip NGAY không qua delay hover.
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    const content = requireContent(trigger);

    // 1.4.13 không pointer-content trap: content KHÔNG chứa focusable nào
    // (không button/link/input), Tab không bao giờ đi vào tooltip.
    const focusables = content.parentElement?.querySelectorAll(
      'button, a, input, select, textarea, [tabindex]',
    );
    await expect(focusables?.length ?? 0).toBe(0);

    // Esc dismiss trong khi focus vẫn ở trigger (dismissible).
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(describedContent(trigger)).toBeNull();
    await expect(trigger).toHaveFocus();

    await userEvent.tab();
    await expect(after).toHaveFocus();

    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await settle();
    await expect(describedContent(trigger)).not.toBeNull();
    await userEvent.click(after);
    await settle();
    await expect(describedContent(trigger)).toBeNull();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const HoverOpensAndCloses: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8 flex flex-col gap-2">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <button type="button">Nút khác</button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('HoverOpensAndCloses story must render a wrapper');
    }
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });
    await userEvent.hover(trigger);
    // waitFor thay cho sleep cố định: dưới tải full-suite 20ms không đủ.
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    // Đóng bằng chuột rời trigger: userEvent.hover của storybook là
    // dispatch-based, KHÔNG phát pointerleave trên phần tử cũ. Phát tay
    // đúng cơ chế grace-area của reka: pointerleave trên trigger (tạo
    // hull) rồi pointermove ngoài hull trên document.body.
    const rect = trigger.getBoundingClientRect();
    trigger.dispatchEvent(
      new PointerEvent('pointerleave', {
        clientX: rect.left,
        clientY: rect.top,
      }),
    );
    // Grace-area tracker gắn listener pointermove qua watchEffect
    // (microtask sau khi pointerleave tạo hull), phải nhường nhót trước
    // khi phát pointermove ngoài hull.
    await settle();
    document.body.dispatchEvent(
      new PointerEvent('pointermove', {
        clientX: rect.right + 60,
        clientY: rect.bottom + 60,
        bubbles: true,
      }),
    );
    await settle();
    await expect(
      describedContent(trigger),
      'close after grace-area dispatch',
    ).toBeNull();
    // Hover lại mở tiếp (đóng/mở lặp ổn định); chờ quá autoReset 300ms của
    // grace-area transit để pointermove trên trigger không bị bỏ qua.
    await closeSettle();
    await userEvent.hover(trigger);
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(
      describedContent(trigger),
      'close by Escape at end',
    ).toBeNull();
    await userEvent.hover(wrapper);
  },
};

export const SidePosition: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8 flex gap-8">
        <Tooltip :delay-duration="0" side="top">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <Tooltip :delay-duration="0" side="bottom">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <Tooltip :delay-duration="0" side="right">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const triggers = canvas.getAllByRole('button', { name: 'Mẹo hay' });
    if (triggers.length !== 3) {
      throw new Error('SidePosition story must render three triggers');
    }
    const expectations = ['top', 'bottom', 'right'];
    for (let i = 0; i < triggers.length; i += 1) {
      const trigger = triggers[i];
      if (!trigger) {
        throw new Error('trigger missing');
      }
      await userEvent.hover(trigger);
      await settle();
      const content = requireContent(trigger);
      const container = content.parentElement;
      const side = expectations[i];
      await expect(container?.getAttribute('data-side')).toBe(side);
      await userEvent.keyboard('{Escape}');
      await settle();
      await expect(describedContent(trigger)).toBeNull();
      const wrapper = canvasElement.querySelector('div');
      if (!wrapper) {
        throw new Error('SidePosition story must render a wrapper');
      }
      await userEvent.hover(wrapper);
    }
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const LongContentWraps: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo dài: tooltip phải wrap theo max-width theo rem thay vì tràn ngang màn hình khi người dùng phóng chữ.</span>
          </template>
        </Tooltip>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('LongContentWraps story must render a wrapper');
    }
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });
    await userEvent.hover(trigger);
    // waitFor thay cho sleep cố định: dưới tải full-suite 20ms không đủ.
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    const content = requireContent(trigger);
    const container = content.parentElement;
    if (!container) {
      throw new Error('tooltip content must have a styled container');
    }
    // Wrap trong max-w-64: không tràn ngang (1.4.10).
    await expect(container.scrollWidth <= container.clientWidth + 1).toBe(true);
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(describedContent(trigger)).toBeNull();
    await userEvent.hover(wrapper);
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

// Preset CDPSession.send của vitest/browser (chưa được khai báo kiểu).
type CdpLike = {
  send: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// Enter-only fade: mở có animation theo token, đóng phải tức thời (không có
// exit animation, tooltip đóng rồi mở lại trên trigger khác không được kẹt),
// và reduced motion tắt animation nhưng content vẫn xuất hiện đầy đủ.
export const FadeInMotion: Story = {
  render: () => ({
    components: { Tooltip },
    template: `
      <div class="bg-background p-8 flex flex-col gap-2">
        <Tooltip :delay-duration="0">
          <button type="button">Mẹo hay</button>
          <template #content>
            <span>Nội dung mẹo bổ sung</span>
          </template>
        </Tooltip>
        <button type="button">Sau tooltip</button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Mẹo hay' });

    // Mở bằng focus (không qua delay hover), computed animation đúng preset
    // và token standard/enter của Foundation.
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
    const content = requireContent(trigger);
    const container = content.parentElement;
    if (!container) {
      throw new Error('tooltip content must have a styled container');
    }
    const styles = getComputedStyle(container);
    await expect(styles.animationName).toBe('ecoma-fade-in');
    // So với biến token thay vì hardcode ms, retune token hợp lệ không được
    // làm story fail (cùng pattern với ThumbMotion của Switch).
    await expect(ms(styles.animationDuration)).toBe(
      ms(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--ecoma-duration-standard',
        ),
      ),
    );
    await expect(styles.animationTimingFunction).toBe(
      getComputedStyle(document.documentElement).getPropertyValue(
        '--ecoma-ease-enter',
      ),
    );

    // Close: unmount NGAY (enter-only, không exit animation giữ Presence).
    await userEvent.keyboard('{Escape}');
    await settle();
    await expect(describedContent(trigger)).toBeNull();

    // Reduced motion: animation none, content vẫn hiện (state vẫn truyền đạt).
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      // Trigger vẫn giữ focus sau Escape, mở lại bằng hover thay vì tab
      // (tab sẽ rời trigger sang nút kế).
      await userEvent.hover(trigger);
      await waitFor(() => expect(describedContent(trigger)).not.toBeNull());
      const reducedContainer = requireContent(trigger).parentElement;
      if (!reducedContainer) {
        throw new Error('tooltip content must have a styled container');
      }
      await expect(getComputedStyle(reducedContainer).animationName).toBe(
        'none',
      );
      await userEvent.keyboard('{Escape}');
      await settle();
      await expect(describedContent(trigger)).toBeNull();
      await userEvent.hover(canvasElement.querySelector('div') as Element);
    } finally {
      await setMedia('');
    }
    await userEvent.hover(canvasElement.querySelector('div') as Element);
  },
};
