// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md) + nhóm F motion contract:
//   A. Variants & sizes            — layout chuẩn, dark.
//   B. Semantic & accessible names — tablist label, tên trigger, panel.
//   C. Keyboard & focus            — mũi tên roving, Tab vào panel, ring.
//   D. Native behavior             — v-model, disabled, uncontrolled.
//   E. Accessibility edge cases    — nhãn dài, panel đổi theo selection.
//   F. Motion contract             — fade-in content, transition-colors.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  parseCssColor,
  relativeLuminance,
} from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@ecoma-io/ui-tabs';

const meta = {
  title: 'Primitives/Tabs',
  component: Tabs,
  tags: ['autodocs'],
} satisfies Meta<typeof Tabs>;

export default meta;
type Story = StoryObj<typeof meta>;

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// Axe quét NGAY SAU khi play kết thúc (addon-a11y afterEach): panel đang
// fade-in (opacity < 1) khiến foreground blend với background → color-contrast
// ảo (CI đã thấy #ababab trên trắng, #595959 trên đen). reka gỡ inline
// animation-duration:0s (chống flash lúc mount) ở frame kế → fade 150ms thật
// chạy SAU khi opacity đã đọc là 1 lần đầu; vì vậy ngoài check opacity còn
// phải đợi đủ một fade duration trước khi play kết thúc.
const waitForPanelsSettled = async (canvasElement: HTMLElement) => {
  const duration = Number.parseFloat(
    getComputedStyle(document.documentElement)
      .getPropertyValue('--ecoma-duration-standard')
      .trim(),
  );
  const settleMs = Number.isNaN(duration) ? 200 : duration + 100;
  await new Promise((resolve) => {
    setTimeout(resolve, settleMs);
  });
  for (let frame = 0; frame < 40; frame += 1) {
    const panels = [
      ...canvasElement.querySelectorAll<HTMLElement>('[role="tabpanel"]'),
    ].filter((panel) => !panel.hasAttribute('hidden'));
    if (
      panels.length > 0 &&
      panels.every((panel) => getComputedStyle(panel).opacity === '1')
    ) {
      return;
    }
    await raf();
  }
  throw new Error('tab panel fade-in did not settle');
};

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const Default: Story = {
  // defaultValue tường minh: reka KHÔNG tự chọn tab đầu khi không có
  // default/model, không truyền thì không tab nào selected (mọi panel ẩn).
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const triggers = canvas.getAllByRole('tab');
    await expect(triggers).toHaveLength(3);
    // Track list nền muted; trigger active nổi trên track bằng bg-background
    // (assert phân biệt màu thật, axe không kiểm tra tab visual state).
    const activeTrigger = canvas.getByRole('tab', { selected: true });
    const list = canvasElement.querySelector('[role="tablist"]');
    if (!list) {
      throw new Error('Default story must render a tablist');
    }
    const activeBg = getComputedStyle(activeTrigger).backgroundColor;
    const trackBg = getComputedStyle(list).backgroundColor;
    await expect(activeBg).not.toBe(trackBg);
    // Trigger tối thiểu đủ vùng chạm 24px chiều cao (2.5.8 target size).
    const { height } = activeTrigger.getBoundingClientRect();
    await expect(height >= 24, `trigger height ${height}`).toBe(true);
    // Chỉ một panel trong DOM tại một thời điểm (Presence unmount).
    await expect(canvas.getAllByRole('tabpanel')).toHaveLength(1);
    await waitForPanelsSettled(canvasElement);
  },
};

export const DarkTheme: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    setup: () => ({ darkThemeClassName }),
    template: `<div class="bg-background text-foreground p-4" :class="darkThemeClassName">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt trong dark theme">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    // Guard chống wrapper hỏng: nền story phải thật sự là giá trị DARK,
    // nếu class `.dark` không áp dụng, coverage dark mất lặng lẽ.
    const wrapper = canvasElement.querySelector('div');
    if (!wrapper) {
      throw new Error('DarkTheme story must render a wrapper <div>');
    }
    const background = parseCssColor(getComputedStyle(wrapper).backgroundColor);
    if (!background) {
      throw new Error('DarkTheme wrapper background unparseable');
    }
    await expect(relativeLuminance(background) < 0.25).toBe(true);
    const canvas = within(canvasElement);
    const activeTrigger = canvas.getByRole('tab', { selected: true });
    const list = canvasElement.querySelector('[role="tablist"]');
    if (!list) {
      throw new Error('DarkTheme story must render a tablist');
    }
    await expect(getComputedStyle(activeTrigger).backgroundColor).not.toBe(
      getComputedStyle(list).backgroundColor,
    );
    await waitForPanelsSettled(canvasElement);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const SemanticRoles: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const list = canvas.getByRole('tablist', { name: 'Phần cài đặt' });
    await expect(list).toBeDefined();
    await expect(
      canvas.getByRole('tab', { name: 'Tài khoản' }),
    ).toHaveAttribute('aria-selected', 'true');
    // Panel active có tên qua aria-labelledby trỏ về trigger (name liên kết
    // hai chiều tab↔panel, axe kiểm tra-required).
    const panel = canvas.getByRole('tabpanel');
    const labelledby = panel.getAttribute('aria-labelledby');
    await expect(labelledby).toBeTruthy();
    const owner = document.getElementById(labelledby ?? '');
    if (!owner) {
      throw new Error('tabpanel aria-labelledby must point to a trigger');
    }
    await expect(owner.getAttribute('role')).toBe('tab');
    await expect(panel).toHaveAccessibleName('Tài khoản');
    // Trigger active trỏ ngược về panel qua aria-controls (axe required).
    await expect(canvas.getByRole('tab', { selected: true })).toHaveAttribute(
      'aria-controls',
      panel.id,
    );
    await waitForPanelsSettled(canvasElement);
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const KeyboardNavigation: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const triggerOf = (value: string) => canvas.getByTestId(`trigger-${value}`);
    const list = canvasElement.querySelector('[role="tablist"]');
    if (!list) {
      throw new Error('KeyboardNavigation story must render a tablist');
    }

    // Tab vào tablist: focus chạm trigger đầu (roving tabindex).
    await userEvent.tab();
    const first = triggerOf('account');
    await expect(first).toHaveFocus();
    // Focus-visible thật: outline 2px solid, màu ring đạt non-text 3:1 trên
    // nền track muted (chú ý: nền focus là TRACK, không phải panel).
    await new Promise((resolve) => {
      requestAnimationFrame(resolve);
    });
    const style = getComputedStyle(first);
    await expect(style.outlineStyle).toBe('solid');
    await expect(style.outlineWidth).toBe('2px');
    const ring = parseCssColor(style.outlineColor);
    const trackBg = parseCssColor(getComputedStyle(list).backgroundColor);
    if (!ring || !trackBg) {
      throw new Error(
        `Focus ring colors unparseable: ${style.outlineColor} / ${getComputedStyle(list).backgroundColor}`,
      );
    }
    await expect(
      contrastRatio(ring, trackBg) >= 3,
      `focus ring contrast ${contrastRatio(ring, trackBg)} >= 3`,
    ).toBe(true);

    // Mũi tên: roving focus + automatic activation (reka mặc định), focus
    // đến đâu selection đến đó, aria-selected cập nhật đồng bộ.
    await userEvent.keyboard('{ArrowRight}');
    await expect(triggerOf('notifications')).toHaveFocus();
    await expect(triggerOf('notifications')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(first).toHaveAttribute('aria-selected', 'false');
    await expect(canvas.getAllByRole('tabpanel')).toHaveLength(1);
    await expect(canvas.getByRole('tabpanel')).toHaveAccessibleName(
      'Thông báo',
    );

    await userEvent.keyboard('{ArrowRight}');
    await expect(triggerOf('billing')).toHaveFocus();
    await userEvent.keyboard('{Home}');
    await expect(first).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(triggerOf('billing')).toHaveFocus();
    await userEvent.keyboard('{End}');
    await expect(triggerOf('billing')).toHaveFocus();

    // Tab rời tablist vào panel active (tabpanel focusable theo APG), rồi
    // Shift+Tab quay lại đúng trigger active.
    await userEvent.tab();
    await expect(canvas.getByRole('tabpanel')).toHaveFocus();
    await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
    await expect(triggerOf('billing')).toHaveFocus();
    await waitForPanelsSettled(canvasElement);
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const DisabledTrigger: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing" disabled>
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const billing = canvas.getByTestId('trigger-billing');
    await expect(billing).toBeDisabled();
    await userEvent.click(billing);
    await expect(billing).toHaveAttribute('aria-selected', 'false');
    await userEvent.keyboard(' ');
    await expect(billing).toHaveAttribute('aria-selected', 'false');
    // Điều hướng mũi tên NHẢY QUA trigger disabled (không dừng focus).
    await userEvent.click(canvas.getByTestId('trigger-notifications'));
    await userEvent.keyboard('{ArrowRight}');
    await expect(billing).not.toHaveFocus();
    await expect(canvas.getByTestId('trigger-account')).toHaveFocus();
    await waitForPanelsSettled(canvasElement);
  },
};

export const ModelBinding: Story = {
  // v-model chia sẻ một ref giữa hai nhóm: setup của render-object cho
  // reactive scope thật (ref ngoài component tĩnh không re-render mirror).
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    setup: () => {
      const shared = ref('account');
      return { shared };
    },
    template: `<div class="flex flex-col gap-6">
      <div class="p-4">
        <div class="p-4">
          <Tabs v-model="shared" aria-label="Nhóm nguồn">
            <TabsList aria-label="Nhóm nguồn">
              <TabsTrigger value="account" data-testid="trigger-account">
                Tài khoản
              </TabsTrigger>
              <TabsTrigger
                value="notifications"
                data-testid="trigger-notifications"
              >
                Thông báo
              </TabsTrigger>
              <TabsTrigger value="billing" data-testid="trigger-billing">
                Thanh toán
              </TabsTrigger>
            </TabsList>
            <TabsContent value="account" data-testid="panel-account">
              <p>Nội dung tài khoản</p>
            </TabsContent>
            <TabsContent
              value="notifications"
              data-testid="panel-notifications"
            >
              <p>Nội dung thông báo</p>
            </TabsContent>
            <TabsContent value="billing" data-testid="panel-billing">
              <p>Nội dung thanh toán</p>
            </TabsContent>
          </Tabs>
        </div>
      </div>
      <div class="p-4">
        <div class="p-4">
          <Tabs v-model="shared" aria-label="Nhóm phản chiếu">
            <TabsList aria-label="Nhóm phản chiếu">
              <TabsTrigger value="account" data-testid="trigger-account">
                Tài khoản
              </TabsTrigger>
              <TabsTrigger
                value="notifications"
                data-testid="trigger-notifications"
              >
                Thông báo
              </TabsTrigger>
              <TabsTrigger value="billing" data-testid="trigger-billing">
                Thanh toán
              </TabsTrigger>
            </TabsList>
            <TabsContent value="account" data-testid="panel-account">
              <p>Nội dung tài khoản</p>
            </TabsContent>
            <TabsContent
              value="notifications"
              data-testid="panel-notifications"
            >
              <p>Nội dung thông báo</p>
            </TabsContent>
            <TabsContent value="billing" data-testid="panel-billing">
              <p>Nội dung thanh toán</p>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const source = canvas.getAllByRole('tablist')[0];
    const mirror = canvas.getAllByRole('tablist')[1];
    if (!source || !mirror) {
      throw new Error('ModelBinding story must render two tab groups');
    }
    const sourceBilling = within(
      source.parentElement as HTMLElement,
    ).getByTestId('trigger-billing');
    await userEvent.click(sourceBilling);
    await new Promise((resolve) => {
      requestAnimationFrame(() => {
        resolve(null);
      });
    });
    const mirrorBilling = within(
      mirror.parentElement as HTMLElement,
    ).getByTestId('trigger-billing');
    await expect(mirrorBilling).toHaveAttribute('aria-selected', 'true');
    await expect(
      within(mirror.parentElement as HTMLElement).getByTestId(
        'trigger-account',
      ),
    ).toHaveAttribute('aria-selected', 'false');
    await waitForPanelsSettled(canvasElement);
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const UncontrolledDefault: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="billing">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('trigger-billing')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(canvas.getByRole('tabpanel')).toHaveAccessibleName(
      'Thanh toán',
    );
    await userEvent.click(canvas.getByTestId('trigger-account'));
    await expect(canvas.getByTestId('trigger-account')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(canvas.getByRole('tabpanel')).toHaveAccessibleName(
      'Tài khoản',
    );
    await waitForPanelsSettled(canvasElement);
  },
};

export const LongTriggerLabels: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Cài đặt tài khoản và hồ sơ cá nhân
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Quản lý thông báo qua email và SMS
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Lịch sử thanh toán và hóa đơn
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Nhãn localization dài: accessible name đầy đủ, không cắt cụt; các
    // trigger cùng chiều cao (whitespace-nowrap giữ layout list đều nhau).
    const triggers = canvas.getAllByRole('tab');
    await expect(triggers).toHaveLength(3);
    await expect(
      canvas.getByRole('tab', { name: 'Cài đặt tài khoản và hồ sơ cá nhân' }),
    ).toBeDefined();
    const heights = triggers.map((t) => t.getBoundingClientRect().height);
    await expect(new Set(heights).size).toBe(1);
    await waitForPanelsSettled(canvasElement);
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

// Preset CDPSession.send của vitest/browser (chưa được khai báo kiểu).
type CdpLike = {
  send: (method: string, params: Record<string, unknown>) => Promise<unknown>;
};

// '150ms' từ token var → '0.15s' như Chrome serialize computed duration
// (Number→String, không toFixed: '100ms' phải ra '0.1s' chứ không '0.10s').
const ms = (value: string): string => {
  const numeric = Number.parseFloat(value);
  return value.endsWith('ms') ? `${numeric / 1000}s` : value;
};

// Content fade-in ENTER-ONLY. Chi tiết DOM reka (đã verify trong source
// TabsContent/usePresence): (1) mọi panel force-mount, panel inactive vẫn ở
// DOM với hidden + slot rỗng; (2) slot content v-if theo `present` nên nội
// dung panel cũ unmount TỨC THỜI khi đổi tab, không có exit animation, không
// kẹt unmountSuspended; (3) panel active NGAY TỪ MOUNT bị reka chặn animation
// 1 frame (inline animation-duration: 0s) chống flash, vì vậy duration token
// chỉ assert được trên panel gia nhập SAU TƯƠNG TÁC; reduced motion thì
// selection vẫn tức thời, animationName none.
export const FadeInMotion: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tokenStandard = getComputedStyle(document.documentElement)
      .getPropertyValue('--ecoma-duration-standard')
      .trim();

    // Panel mount đầu: class fade-in gắn trên DOM (hợp đồng class), nhưng
    // KHÔNG assert duration tại đây, reka giữ inline animation-duration:0s
    // trong frame đầu để chặn fade lúc mount.
    const initialPanel = canvas.getByRole('tabpanel');
    await expect(initialPanel).toHaveAccessibleName('Tài khoản');
    await expect(getComputedStyle(initialPanel).animationName).toBe(
      'ecoma-fade-in',
    );

    // Đổi tab: panel mới gia nhập với fade-in CHẠY THẬT, name + duration
    // từ token var (không hardcode ms).
    await userEvent.click(canvas.getByTestId('trigger-notifications'));
    let nextPanel: HTMLElement | null = null;
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      nextPanel = canvasElement.querySelector<HTMLElement>(
        '[role="tabpanel"]:not([hidden])',
      );
      if (nextPanel?.getAttribute('data-testid') === 'panel-notifications') {
        break;
      }
      await raf();
    }
    if (nextPanel?.getAttribute('data-testid') !== 'panel-notifications') {
      throw new Error('switching tabs must reveal the notifications panel');
    }
    await expect(getComputedStyle(nextPanel).animationName).toBe(
      'ecoma-fade-in',
    );
    await expect(getComputedStyle(nextPanel).animationDuration).toBe(
      ms(tokenStandard),
    );

    // Panel cũ: div vẫn nằm trong DOM (force-mount) nhưng content rỗng +
    // hidden NGAY TRONG VÀI FRAME, không chờ exit animation nào.
    for (let frameIndex = 0; frameIndex < 20; frameIndex += 1) {
      const old = canvasElement.querySelector<HTMLElement>(
        '[data-testid="panel-account"]',
      );
      if (old?.hasAttribute('hidden') && old.textContent === '') {
        break;
      }
      await raf();
    }
    const oldPanel = canvasElement.querySelector<HTMLElement>(
      '[data-testid="panel-account"]',
    );
    if (!oldPanel) {
      throw new Error('old panel div must stay mounted (hidden) per reka');
    }
    await expect(oldPanel.hasAttribute('hidden')).toBe(true);
    await expect(oldPanel.textContent).toBe('');

    // Reduced motion: animation none, selection feedback vẫn tức thời.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      await userEvent.click(canvas.getByTestId('trigger-account'));
      const reducedPanel = canvasElement.querySelector<HTMLElement>(
        '[role="tabpanel"]:not([hidden])',
      );
      if (!reducedPanel) {
        throw new Error('reduced motion tab switch must reveal a panel');
      }
      await expect(reducedPanel.getAttribute('data-testid')).toBe(
        'panel-account',
      );
      await expect(getComputedStyle(reducedPanel).animationName).toBe('none');
    } finally {
      await setMedia('');
    }
    await waitForPanelsSettled(canvasElement);
  },
};

// Trigger transition-colors: property gồm màu, duration từ token micro;
// reduced motion thì transition none hoàn toàn (motion-reduce:transition-none).
export const TriggerColorTransition: Story = {
  render: () => ({
    components: { Tabs, TabsContent, TabsList, TabsTrigger },
    template: `<div class="p-4">
      <div class="p-4">
        <Tabs default-value="account">
          <TabsList aria-label="Phần cài đặt">
            <TabsTrigger value="account" data-testid="trigger-account">
              Tài khoản
            </TabsTrigger>
            <TabsTrigger
              value="notifications"
              data-testid="trigger-notifications"
            >
              Thông báo
            </TabsTrigger>
            <TabsTrigger value="billing" data-testid="trigger-billing">
              Thanh toán
            </TabsTrigger>
          </TabsList>
          <TabsContent value="account" data-testid="panel-account">
            <p>Nội dung tài khoản</p>
          </TabsContent>
          <TabsContent value="notifications" data-testid="panel-notifications">
            <p>Nội dung thông báo</p>
          </TabsContent>
          <TabsContent value="billing" data-testid="panel-billing">
            <p>Nội dung thanh toán</p>
          </TabsContent>
        </Tabs>
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const tokenMicro = getComputedStyle(document.documentElement)
      .getPropertyValue('--ecoma-duration-micro')
      .trim();
    const trigger = canvas.getByTestId('trigger-billing');
    const style = getComputedStyle(trigger);

    await expect(style.transitionProperty).toContain('color');
    await expect(style.transitionProperty).toContain('background-color');
    const durations = style.transitionDuration.split(',').map((d) => d.trim());
    for (const duration of durations) {
      await expect(duration).toBe(ms(tokenMicro));
    }

    const before = style.backgroundColor;
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute('data-state', 'active');
    await expect(getComputedStyle(trigger).backgroundColor).not.toBe(before);

    // Reduced motion: transition gỡ sạch, property none, duration 0s.
    const { cdp } = await import('vitest/browser');
    const send = (cdp() as unknown as CdpLike).send.bind(cdp());
    const setMedia = (value: string) =>
      send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value }],
      });
    try {
      await setMedia('reduce');
      await raf();
      const reduced = getComputedStyle(trigger);
      await expect(reduced.transitionProperty).toBe('none');
    } finally {
      await setMedia('');
    }
    await waitForPanelsSettled(canvasElement);
  },
};
