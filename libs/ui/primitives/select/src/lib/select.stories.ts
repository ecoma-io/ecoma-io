// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            — size (target size), dark.
//   B. Semantic & accessible names — label/for trigger (reka tự đọc).
//   C. Keyboard & focus            — Enter mở, mũi tên chọn, Esc đóng, trap.
//   D. Native behavior             — form bubble select, disabled, v-model.
//   E. Accessibility edge cases    — placeholder contrast, item disabled.
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Select } from '@ecoma-io/ui-select';

const channelItems = [
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
  { value: 'push', label: 'Thông báo đẩy' },
];

const meta = {
  title: 'Primitives/Select',
  component: Select,
  tags: ['autodocs'],
  argTypes: {
    size: {
      control: 'select',
      options: ['sm', 'default', 'lg'],
      description: 'Kích thước trigger.',
    },
    disabled: {
      control: 'boolean',
      description: 'Vô hiệu tương tác.',
    },
    name: {
      control: 'text',
      description: 'Forward vào bubble select của reka-ui khi tham gia form.',
    },
  },
  // items là prop bắt buộc của component nên StoryObj yêu cầu args đủ;
  // render của từng story tự dựng Select, args chỉ thoả kiểu, không chạy.
  args: {
    items: channelItems,
  },
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      return { channelItems };
    },
    template: `<div class="flex flex-col gap-2">
      <Select :items="channelItems" size="sm" placeholder="Nhỏ" aria-label="Kênh nhỏ" />
      <Select :items="channelItems" placeholder="Mặc định" aria-label="Kênh mặc định" />
      <Select :items="channelItems" size="lg" placeholder="Lớn" aria-label="Kênh lớn" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const triggers = canvas.getAllByRole('combobox');
    await expect(triggers.length).toBe(3);
    // Target size 2.5.8: trigger nhỏ nhất ≥24 CSS px cả hai chiều (h-8).
    for (const trigger of triggers) {
      const { width, height } = trigger.getBoundingClientRect();
      await expect(height >= 24, `height ${height}`).toBe(true);
      await expect(width >= 24, `width ${width}`).toBe(true);
    }
    const small = triggers[0];
    const medium = triggers[1];
    const large = triggers[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three triggers');
    }
    await expect(large.getBoundingClientRect().height).toBeGreaterThan(
      medium.getBoundingClientRect().height,
    );
    await expect(medium.getBoundingClientRect().height).toBeGreaterThan(
      small.getBoundingClientRect().height,
    );
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      return { channelItems, darkThemeClassName };
    },
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <Select :items="channelItems" placeholder="Chọn kênh" aria-label="Kênh liên hệ" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền story phải thật sự là giá trị DARK
    // (luminance thấp), nếu class `.dark` không áp dụng, coverage dark mất
    // lặng lẽ. So luminance, không hardcode giá trị token.
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DarkTheme story must render a wrapper <div>');
    }
    const background = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!background) {
      throw new Error('DarkTheme wrapper background unparseable');
    }
    await expect(relativeLuminance(background) < 0.25).toBe(true);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const LabelAssociation: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      return { channelItems };
    },
    template: `<div class="flex flex-col gap-1">
      <label for="ecoma-channel">Kênh liên hệ</label>
      <Select id="ecoma-channel" :items="channelItems" placeholder="Chọn kênh" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Accessible name của trigger lấy từ label[for], association qua
    // composition, primitive không tự sinh id.
    await expect(canvas.getByRole('combobox')).toHaveAccessibleName(
      'Kênh liên hệ',
    );
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardNavigation: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      return { channelItems };
    },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <label for="kb-channel" class="text-sm">Kênh</label>
      <Select id="kb-channel" :items="channelItems" placeholder="Chọn" />
      <button type="button">Sau select</button>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardNavigation story must render a group <div>');
    }
    const trigger = canvas.getByRole('combobox');
    const after = canvas.getByRole('button', { name: 'Sau select' });

    // Tab tới trigger, focus-visible NGHIÊM (outline 2px solid ring, ≥3:1).
    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    await Promise.all(trigger.getAnimations().map((a) => a.finished));
    const style = getComputedStyle(trigger);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    const ring = parseCssColor(style.outlineColor);
    const groupBackground = parseCssColor(
      getComputedStyle(group).backgroundColor,
    );
    if (!ring || !groupBackground) {
      throw new Error(
        `Focus ring colors unparseable: ${style.outlineColor} / ${getComputedStyle(group).backgroundColor}`,
      );
    }
    await expect(
      contrastRatio(ring, groupBackground) >= 3,
      `focus ring contrast ${contrastRatio(ring, groupBackground)} >= 3`,
    ).toBe(true);

    // Enter mở listbox; mũi tên highlight item; Enter chọn và đóng.
    // Listbox render qua Portal ra ngoài canvasElement, khoanh vùng qua body.
    await userEvent.keyboard('{Enter}');
    const body = within(document.body);
    const listbox = body.getByRole('listbox');
    await expect(trigger, 'first Enter must open the listbox').toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{ArrowDown}');
    // Highlight bàn phím là data-highlighted (aria-selected phản chiếu GIÁ TRỊ
    // được chọn, chưa có gì được chọn trước Enter).
    const highlighted = listbox.querySelector('[data-highlighted]');
    if (!highlighted) {
      throw new Error('ArrowDown must highlight an option');
    }
    await expect(highlighted.getAttribute('data-highlighted')).toBe('');
    await userEvent.keyboard('{Enter}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(
      trigger,
      'selecting via Enter must close the listbox',
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger.textContent).toContain('Thông báo đẩy');

    // Tab vượt trigger phải rời control (không keyboard trap, 2.1.2);
    // Shift+Tab quay lại đúng trigger.
    await userEvent.tab();
    await expect(after).toHaveFocus();
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(trigger).toHaveFocus();

    // Esc đóng listbox đang mở (1.4.13 dismissible).
    await userEvent.keyboard('{Enter}');
    await expect(body.getByRole('listbox')).toBeDefined();
    await userEvent.keyboard('{Escape}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(
      trigger,
      'Escape must close the reopened listbox',
    ).toHaveAttribute('aria-expanded', 'false');
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

const submitSpy = fn();

export const FormSubmission: Story = {
  render: () => ({
    components: { Select },
    setup: () => ({
      channelItems,
      submitSpy,
      onSubmit: (event: Event) => {
        event.preventDefault();
        const data = new FormData(event.target as HTMLFormElement);
        const value = data.get('channel');
        submitSpy(typeof value === 'string' ? value : '');
      },
    }),
    template: `<form class="flex flex-col gap-2" @submit.prevent="onSubmit">
      <label for="form-channel" class="text-sm">Kênh</label>
      <Select
        id="form-channel"
        :items="channelItems"
        name="channel"
        placeholder="Chọn kênh"
      />
      <button type="submit">Gửi</button>
    </form>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    submitSpy.mockClear();
    // Chưa chọn: bubble select vẫn gửi giá trị rỗng (placeholder option).
    await userEvent.click(canvas.getByText('Gửi'));
    await expect(submitSpy).toHaveBeenCalledWith('');
    // Chọn qua bàn phím rồi submit: giá trị vào FormData qua bubble select.
    const trigger = canvas.getByRole('combobox');
    await userEvent.click(trigger);
    // Mở listbox: highlight bắt đầu ở item đầu (Email); một ArrowDown chuyển
    // sang SMS rồi Enter chọn.
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(trigger.textContent).toContain('SMS');
    submitSpy.mockClear();
    await userEvent.click(canvas.getByText('Gửi'));
    await expect(submitSpy).toHaveBeenCalledWith('sms');
  },
};

export const Disabled: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      return { channelItems };
    },
    template:
      '<Select :items="channelItems" disabled placeholder="Bị vô hiệu" aria-label="Kênh bị vô hiệu" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('combobox');
    // Disabled không mở được listbox.
    await expect(trigger).toBeDisabled();
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai select: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      const shared = ref('');
      return { shared, channelItems };
    },
    template: `<div class="flex flex-col gap-2">
      <label for="bind-source" class="text-sm">Nguồn</label>
      <Select
        id="bind-source"
        :items="channelItems"
        v-model="shared"
        placeholder="Chọn kênh"
      />
      <label for="bind-mirror" class="text-sm">Phản chiếu</label>
      <Select
        id="bind-mirror"
        :items="channelItems"
        v-model="shared"
        placeholder="Chọn kênh"
      />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const source = canvas.getByLabelText('Nguồn');
    await userEvent.click(source);
    // Highlight bắt đầu ở item đầu; một ArrowDown sang SMS rồi Enter chọn.
    await userEvent.keyboard('{ArrowDown}');
    await userEvent.keyboard('{Enter}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(source.textContent).toContain('SMS');
    // Listbox của mirror nằm ngoài canvas (portal), khoanh vùng qua body;
    // mở mirror và assert item SMS được đánh dấu chọn qua model chung.
    const mirror = canvas.getByLabelText('Phản chiếu');
    await userEvent.click(mirror);
    const listbox = within(document.body).getByRole('listbox');
    const checked = listbox.querySelector('[aria-selected="true"]');
    await expect(checked?.textContent).toContain('SMS');
    // Đóng popup trước khi kết thúc story: khi mở, reka đặt aria-hidden lên
    // gốc story, để popup mở cuối story sẽ vi phạm axe aria-hidden-focus.
    await userEvent.keyboard('{Escape}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const PlaceholderContrast: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const channelItems = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
        { value: 'push', label: 'Thông báo đẩy' },
      ];
      return { channelItems };
    },
    template: `<div class="bg-background p-4">
      <Select :items="channelItems" placeholder="Chọn kênh liên hệ" aria-label="Kênh" />
      <span class="text-muted-foreground" data-token-ref>ref</span>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('combobox');
    const triggerText = trigger.querySelector('span');
    if (!triggerText) {
      throw new Error('PlaceholderContrast story must render a value span');
    }
    const ref = canvasElement.querySelector('[data-token-ref]');
    if (!ref) {
      throw new Error(
        'PlaceholderContrast story must render a token reference',
      );
    }
    // Pin DANH TÍNH token: placeholder phải dùng đúng màu muted-foreground
    // (axe không kiểm attr-based variants).
    await expect(getComputedStyle(triggerText).color).toBe(
      getComputedStyle(ref).color,
    );
    // Đảm bảo màu đó thực sự đạt ≥4.5 trên nền (giá trị token có thể drift).
    const fg = parseCssColor(getComputedStyle(triggerText).color);
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('PlaceholderContrast story must render a wrapper <div>');
    }
    const bg = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!fg || !bg) {
      throw new Error('PlaceholderContrast colors unparseable');
    }
    const ratio = contrastRatio(bg, fg);
    await expect(
      ratio,
      `placeholder contrast >= 4.5:1 (measured ${ratio.toFixed(3)})`,
    ).toBeGreaterThanOrEqual(4.5);
  },
};

export const DisabledItem: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const items = [
        { value: 'email', label: 'Email' },
        { value: 'fax', label: 'Fax (ngừng hỗ trợ)', disabled: true },
      ];
      return { items };
    },
    template:
      '<Select :items="items" placeholder="Chọn kênh" aria-label="Kênh" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('combobox');
    await userEvent.click(trigger);
    const listbox = within(document.body).getByRole('listbox');
    // Item disabled có aria-disabled đúng và KHÔNG chọn được qua click.
    const disabled = Array.from(
      listbox.querySelectorAll('[role="option"]'),
    ).find((option) => option.textContent.includes('Fax'));
    if (!disabled) {
      throw new Error('DisabledItem story must render a Fax option');
    }
    await expect(disabled.getAttribute('aria-disabled')).toBe('true');
    // Item disabled có pointer-events:none nên userEvent click bị chặn,
    // điều hướng bàn phím phải SKIP item disabled: ArrowDown từ đầu highlight
    // Email (bỏ qua Fax), Enter chọn Email, Fax không bao giờ được chọn.
    await userEvent.keyboard('{ArrowDown}');
    const highlighted = listbox.querySelector('[data-highlighted]');
    await expect(highlighted?.textContent).toContain('Email');
    await userEvent.keyboard('{Enter}');
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(trigger.textContent).not.toContain('Fax');
  },
};

export const LongLabelAssociation: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const items = [
        {
          value: 'sg',
          label: 'Trung tâm phân phối phía Nam — Thủ Đức',
        },
      ];
      return { items };
    },
    template: `<div class="flex flex-col gap-1">
      <label for="ecoma-long-select">Điểm giao hàng theo vùng miền</label>
      <Select
        id="ecoma-long-select"
        :items="items"
        placeholder="Chọn điểm giao"
      />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Nhãn localization dài vẫn association đầy đủ: name không cắt cụt.
    await expect(canvas.getByRole('combobox')).toHaveAccessibleName(
      'Điểm giao hàng theo vùng miền',
    );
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

// Listbox enter-only fade: mở có animation theo token, đóng phải tức thời
// (không exit animation, chọn xong mở lại không được đợi), reduced motion
// tắt animation nhưng listbox vẫn mở và chọn được.
export const FadeInMotion: Story = {
  render: () => ({
    components: { Select },
    setup: () => {
      const items = [
        { value: 'email', label: 'Email' },
        { value: 'sms', label: 'SMS' },
      ];
      return { items };
    },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <label for="motion-channel" class="text-sm">Kênh</label>
      <Select id="motion-channel" :items="items" placeholder="Chọn kênh" />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('combobox');

    await userEvent.tab();
    await expect(trigger).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    const listbox = within(document.body).getByRole('listbox');
    // Class motion nằm trên chính phần tử listbox (SelectContentImpl).
    const styles = getComputedStyle(listbox);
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

    // Chevron xoay 180° theo data-state của trigger (group-data),
    // duration-micro, poll theo frame: transition micro đang chạy thì
    // computed rotate là giá trị trung gian, đọc cuối sau khi xong.
    const chevron = trigger.querySelector('svg');
    if (!chevron) {
      throw new Error('select trigger must render a chevron icon');
    }
    for (let frameIndex = 0; frameIndex < 40; frameIndex += 1) {
      if (getComputedStyle(chevron).rotate === '180deg') {
        break;
      }
      await raf();
    }
    await expect(getComputedStyle(chevron).rotate).toBe('180deg');

    // Close: tức thời, aria-expanded false trong vài frame, không đợi
    // exit animation (enter-only).
    await userEvent.keyboard('{Escape}');
    for (let frameIndex = 0; frameIndex < 10; frameIndex += 1) {
      await raf();
      if (trigger.getAttribute('aria-expanded') === 'false') {
        break;
      }
    }
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // Chevron về hướng ban đầu: class rotate-180 ngừng match khi đóng,
    // computed về 'none' (serialize của unset), transition đang chảy thì là
    // '0deg'.
    for (let frameIndex = 0; frameIndex < 40; frameIndex += 1) {
      const rotate = getComputedStyle(chevron).rotate;
      if (rotate === 'none' || rotate === '0deg') {
        break;
      }
      await raf();
    }
    const closedRotate = getComputedStyle(chevron).rotate;
    await expect(closedRotate === 'none' || closedRotate === '0deg').toBe(true);

    // Reduced motion: animation none, listbox vẫn mở và chọn được bằng
    // bàn phím (state change không bị mất khi tắt motion).
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      await userEvent.keyboard('{Enter}');
      const reducedListbox = within(document.body).getByRole('listbox');
      await expect(getComputedStyle(reducedListbox).animationName).toBe('none');
      await userEvent.keyboard('{ArrowDown}');
      await userEvent.keyboard('{Enter}');
      await expect(trigger).toHaveAttribute('aria-expanded', 'false');
      await expect(canvas.getByRole('combobox').textContent).toContain('SMS');
    } finally {
      await setMedia('');
    }
  },
};
