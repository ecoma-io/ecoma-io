// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            — size (target size), dark.
//   B. Semantic & accessible names — label/for mỗi item (reka tự đọc).
//   C. Keyboard & focus            — mũi tên roving focus, focus-visible, trap.
//   D. Native behavior             — form hidden input, disabled, v-model.
//   E. Accessibility edge cases    — checked phân biệt thật, nhãn dài.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { RadioGroup, RadioGroupItem } from '@ecoma-io/ui-radio-group';

const meta = {
  title: 'Primitives/RadioGroup',
  component: RadioGroup,
  tags: ['autodocs'],
  argTypes: {
    disabled: {
      control: 'boolean',
      description: 'Vô hiệu toàn nhóm.',
    },
    name: {
      control: 'text',
      description: 'Forward vào hidden input của reka-ui khi tham gia form.',
    },
  },
} satisfies Meta<typeof RadioGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Sizes: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    template: `<div class="flex flex-col gap-2">
      <RadioGroup aria-label="Nhóm nhỏ">
        <RadioGroupItem size="sm" value="sm" aria-label="Kích thước nhỏ" />
      </RadioGroup>
      <RadioGroup aria-label="Nhóm mặc định">
        <RadioGroupItem value="default" aria-label="Kích thước mặc định" />
      </RadioGroup>
      <RadioGroup aria-label="Nhóm lớn">
        <RadioGroupItem size="lg" value="lg" aria-label="Kích thước lớn" />
      </RadioGroup>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const items = canvas.getAllByRole('radio');
    await expect(items.length).toBe(3);
    // Target size 2.5.8: item nhỏ nhất cũng ≥24 CSS px cả hai chiều (size-6).
    for (const item of items) {
      const { width, height } = item.getBoundingClientRect();
      await expect(width >= 24, `width ${width}`).toBe(true);
      await expect(height >= 24, `height ${height}`).toBe(true);
    }
    const small = items[0];
    const medium = items[1];
    const large = items[2];
    if (!small || !medium || !large) {
      throw new Error('Sizes story must render exactly three radio items');
    }
    await expect(large.getBoundingClientRect().width).toBeGreaterThan(
      medium.getBoundingClientRect().width,
    );
    await expect(medium.getBoundingClientRect().width).toBeGreaterThan(
      small.getBoundingClientRect().width,
    );
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    setup: () => ({ darkThemeClassName }),
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <RadioGroup aria-label="Giao thức">
        <RadioGroupItem value="http" id="dark-http" />
        <label for="dark-http">HTTP</label>
        <RadioGroupItem value="grpc" id="dark-grpc" />
        <label for="dark-grpc">gRPC</label>
      </RadioGroup>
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
    components: { RadioGroup, RadioGroupItem },
    template: `<RadioGroup aria-label="Phương thức giao hàng">
      <div class="flex items-center gap-2">
        <RadioGroupItem value="standard" id="ship-standard" />
        <label for="ship-standard">Tiêu chuẩn</label>
      </div>
      <div class="flex items-center gap-2">
        <RadioGroupItem value="express" id="ship-express" />
        <label for="ship-express">Hoả tốc</label>
      </div>
    </RadioGroup>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Mỗi item có accessible name từ label[for=id] của nó, association qua
    // composition, primitive không tự sinh id.
    await expect(
      canvas.getByRole('radio', { name: 'Tiêu chuẩn' }),
    ).toBeDefined();
    await expect(canvas.getByRole('radio', { name: 'Hoả tốc' })).toBeDefined();
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardNavigation: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    template: `<div class="flex flex-col gap-2 bg-background p-4">
      <RadioGroup aria-label="Màu chủ đạo">
        <RadioGroupItem value="red" id="kb-red" aria-label="Đỏ" />
        <RadioGroupItem value="green" id="kb-green" aria-label="Xanh lá" />
        <RadioGroupItem value="blue" id="kb-blue" aria-label="Xanh dương" />
      </RadioGroup>
      <button type="button" id="after-group">Sau nhóm</button>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const group = canvasElement.querySelector('div');
    if (!group) {
      throw new Error('KeyboardNavigation story must render a group <div>');
    }
    const red = canvas.getByRole('radio', { name: 'Đỏ' });
    const green = canvas.getByRole('radio', { name: 'Xanh lá' });
    const blue = canvas.getByRole('radio', { name: 'Xanh dương' });
    const after = canvasElement.querySelector('#after-group');
    if (!after) {
      throw new Error('KeyboardNavigation story must render an exit button');
    }

    // Tab vào nhóm: roving focus tới item đầu.
    await userEvent.tab();
    await expect(red).toHaveFocus();
    // Focus-visible thật khi điều hướng bàn phím. Assert NGHIÊM như Button:
    // outline UA default của Chromium cũng tính `auto`/`1px`, phải đúng
    // pattern 2px solid và màu ring đạt non-text 3:1 trên nền.
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    await Promise.all(red.getAnimations().map((a) => a.finished));
    const style = getComputedStyle(red);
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

    // Mũi tên di chuyển focus VÀ chọn (roving tabindex của reka-ui).
    await userEvent.keyboard('{ArrowDown}');
    await expect(green).toHaveFocus();
    await expect(green).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{ArrowDown}');
    await expect(blue).toHaveFocus();
    await expect(blue).toHaveAttribute('aria-checked', 'true');
    // Tab từ nhóm ra ngoài: chỉ MỘT tab stop cho cả nhóm (radiogroup),
    // focus RỜI nhóm, không keyboard trap (2.1.2).
    await userEvent.tab();
    await expect(document.activeElement).toBe(after);
    // Shift+Tab quay lại đúng item đang chọn trong nhóm (2.4.3).
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(blue).toHaveFocus();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const FormSubmission: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    setup() {
      const submitted = ref<string | null>(null);
      const size = ref('');
      const onSubmit = () => {
        // Không chọn gì: hidden input không gửi giá trị, chuẩn hoá về chuỗi
        // rỗng, đúng như FormData.get trả null khi trống.
        submitted.value = size.value;
      };
      return { onSubmit, submitted, size };
    },
    template: `<form class="flex flex-col gap-2" @submit.prevent="onSubmit">
      <RadioGroup v-model="size" name="size" aria-label="Cỡ cà phê">
        <div class="flex items-center gap-2">
          <RadioGroupItem value="m" id="size-m" />
          <label for="size-m">Vừa</label>
        </div>
        <div class="flex items-center gap-2">
          <RadioGroupItem value="l" id="size-l" />
          <label for="size-l">Lớn</label>
        </div>
      </RadioGroup>
      <button type="submit">Đặt hàng</button>
      <output v-if="submitted !== null" data-testid="form-result">{{ submitted }}</output>
    </form>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const result = () => canvas.getByTestId('form-result').textContent;
    // Không chọn gì: hidden input không gửi giá trị. Handler hiển thị kết quả
    // ra <output> để play quan sát mà không cần spy mức module.
    await userEvent.click(canvas.getByText('Đặt hàng'));
    await expect(result()).toBe('');
    await userEvent.click(canvas.getByRole('radio', { name: 'Lớn' }));
    await userEvent.click(canvas.getByText('Đặt hàng'));
    await expect(result()).toBe('l');
  },
};

export const Disabled: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    template: `<RadioGroup disabled aria-label="Nhóm bị vô hiệu">
      <RadioGroupItem value="a" id="dis-a" aria-label="Phương án A" />
    </RadioGroup>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const item = canvas.getByRole('radio', { name: 'Phương án A' });
    await expect(item).toBeDisabled();
    await userEvent.click(item);
    await expect(item).toHaveAttribute('aria-checked', 'false');
    await userEvent.keyboard(' ');
    await expect(item).toHaveAttribute('aria-checked', 'false');
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai nhóm: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    setup: () => {
      const shared = ref('');
      return { shared };
    },
    template: `<div class="flex flex-col gap-2">
      <RadioGroup aria-label="Nguồn" v-model="shared">
        <RadioGroupItem value="yes" id="Nguồn-yes" aria-label="Nguồn: có" />
      </RadioGroup>
      <RadioGroup aria-label="Phản chiếu" v-model="shared">
        <RadioGroupItem
          value="yes"
          id="Phản chiếu-yes"
          aria-label="Phản chiếu: có"
        />
      </RadioGroup>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const source = canvas.getByRole('radio', { name: 'Nguồn: có' });
    const mirror = canvas.getByRole('radio', { name: 'Phản chiếu: có' });
    await userEvent.click(source);
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    await expect(mirror).toHaveAttribute('aria-checked', 'true');
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const CheckedStateVisual: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    template: `<RadioGroup model-value="on" aria-label="Trạng thái">
      <RadioGroupItem value="off" id="vis-off" aria-label="Trạng thái tắt" />
      <RadioGroupItem value="on" id="vis-on" aria-label="Trạng thái bật" />
    </RadioGroup>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const off = canvas.getByRole('radio', { name: 'Trạng thái tắt' });
    const on = canvas.getByRole('radio', { name: 'Trạng thái bật' });
    // Trạng thái chọn phải phân biệt thật trên DOM: data-state + đốt tròn
    // chỉ render khi checked (axe không kiểm tra màu, pin bằng assertion).
    await expect(off.getAttribute('data-state')).toBe('unchecked');
    await expect(on.getAttribute('data-state')).toBe('checked');
    await expect(off.querySelector('span')).toBeNull();
    // Đốt tròn là span LỒNG trong span wrapper của Indicator.
    const dot = on.querySelector('span > span');
    if (!dot) {
      throw new Error('CheckedStateVisual story must render a checked dot');
    }
    const dotBg = getComputedStyle(dot).backgroundColor;
    const onBg = getComputedStyle(on).backgroundColor;
    await expect(dotBg).not.toBe(onBg);
  },
};

export const LongLabelAssociation: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    template: `<RadioGroup aria-label="Chính sách dữ liệu">
      <div class="flex items-center gap-2">
        <RadioGroupItem value="full" id="policy-full" />
        <label for="policy-full">
          Chia sẻ đầy đủ dữ liệu phân tích ẩn danh với đối tác
        </label>
      </div>
    </RadioGroup>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Nhãn localization dài vẫn association đầy đủ: name không cắt cụt.
    await expect(canvas.getByRole('radio')).toHaveAccessibleName(
      'Chia sẻ đầy đủ dữ liệu phân tích ẩn danh với đối tác',
    );
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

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

// Dot fade-in enter-only: item mới được chọn có animation theo token, đốt
// item cũ biến mất TỨC THỜI khi chuyển chọn (data-state unmatch → Presence
// unmount ngay, chống kẹt unmountSuspended), reduced motion vẫn đổi selection
// tức thời.
export const IndicatorMotion: Story = {
  render: () => ({
    components: { RadioGroup, RadioGroupItem },
    template: `<RadioGroup aria-label="Tần suất">
      <RadioGroupItem
        value="weekly"
        id="motion-weekly"
        aria-label="Hàng tuần"
      />
      <RadioGroupItem
        value="monthly"
        id="motion-monthly"
        aria-label="Hàng tháng"
      />
    </RadioGroup>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const weekly = canvas.getByRole('radio', { name: 'Hàng tuần' });
    const monthly = canvas.getByRole('radio', { name: 'Hàng tháng' });
    const indicatorOf = (item: HTMLElement) => item.querySelector('span');

    await expect(indicatorOf(weekly)).toBeNull();
    await expect(indicatorOf(monthly)).toBeNull();
    await userEvent.click(monthly);
    await expect(monthly).toHaveAttribute('data-state', 'checked');
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      if (indicatorOf(monthly)) {
        break;
      }
      await raf();
    }
    const dot = indicatorOf(monthly);
    if (!dot) {
      throw new Error('checked radio must render its dot indicator');
    }
    await expect(getComputedStyle(dot).animationName).toBe('ecoma-fade-in');

    await userEvent.click(weekly);
    await expect(weekly).toHaveAttribute('data-state', 'checked');
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      if (!indicatorOf(monthly)) {
        break;
      }
      await raf();
    }
    await expect(indicatorOf(monthly)).toBeNull();

    // Reduced motion: animation none, selection vẫn đổi tức thời.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      await userEvent.click(monthly);
      await expect(monthly).toHaveAttribute('aria-checked', 'true');
      const reducedDot = indicatorOf(monthly);
      if (!reducedDot) {
        throw new Error('checked radio must render its dot indicator');
      }
      await expect(getComputedStyle(reducedDot).animationName).toBe('none');
    } finally {
      await setMedia('');
    }
  },
};
