// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 5 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Variants & sizes            : token overlay/content, dark.
//   B. Semantic & accessible names : title BẮT BUỘC (dialog không tên là
//                                    violation axe).
//   C. Keyboard & focus            : focus vào content, trap trong modal,
//                                    Esc đóng + trả focus về trigger.
//   D. Native behavior             : controlled v-model, đóng bằng overlay.
//   E. Accessibility edge cases    : title dài wrap, không description thì
//                                    không aria-describedby treo.
//
// Mọi story kết thúc với dialog ĐÃ ĐÓNG: khi mở, reka đặt aria-hidden lên
// gốc story, nên để dialog mở cuối story sẽ vi phạm axe aria-hidden-focus
// (trigger ngoài vẫn focusable).
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { darkThemeClassName } from '@ecoma-io/ui-foundation';
import { ref } from 'vue';

import { Dialog, DialogClose } from '@ecoma-io/ui-dialog';

const meta = {
  title: 'Primitives/Dialog',
  component: Dialog,
  tags: ['autodocs'],
  argTypes: {
    title: {
      control: 'text',
      description: 'Tiêu đề — BẮT BUỘC: dialog không tên bị axe chặn.',
    },
    description: {
      control: 'text',
      description: 'Mô tả bổ sung, gắn qua aria-describedby.',
    },
    open: {
      control: 'boolean',
      description: 'v-model trạng thái mở (controlled).',
    },
  },
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

// Đợi portal render xong (presence của reka là async).
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 20);
  });

const raf = () =>
  new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(null);
    });
  });

// Chờ reka Presence nhả element: đóng dialog giờ giữ element trong DOM
// suốt exit animation (ecoma-fade-out/overlay-out ~150ms) rồi mới unmount.
// Poll theo frame, không fixed sleep, và vẫn pass khi reduced-motion bỏ
// animation (unmount tức thời).
const waitForDialogGone = async () => {
  for (let frameIndex = 0; frameIndex < 200; frameIndex += 1) {
    if (!within(document.body).queryByRole('dialog')) {
      await raf();
      return;
    }
    await raf();
  }
  throw new Error('dialog did not unmount after close');
};

const openDialog = async (canvasElement: HTMLElement) => {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByText('Xoá tài khoản'));
  await settle();
  return within(document.body).getByRole('dialog');
};

// ─── A. Variants & sizes ─────────────────────────────────────────────────────

export const ContentTokens: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog, DialogClose },
    template: `
      <div class="bg-background p-4">
        <Dialog title="Xoá tài khoản">
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
          <template #footer>
            <DialogClose as-child>
              <button type="button" data-testid="dialog-close">Huỷ bỏ</button>
            </DialogClose>
          </template>
        </Dialog>
        <span class="bg-card text-card-foreground border-input" aria-hidden="true"></span>
        <span class="bg-foreground/40 dark:bg-background/40" aria-hidden="true"></span>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    const reference = canvasElement.querySelectorAll('span');
    const contentRef = reference[0];
    const overlayRef = reference[1];
    if (!contentRef || !overlayRef) {
      throw new Error('ContentTokens story must render token references');
    }
    const overlayByClass = dialog.previousElementSibling;
    if (!overlayByClass) {
      throw new Error('Dialog must render an overlay before content');
    }
    // Content dùng đúng token card/card-foreground/border-input; overlay
    // dùng đúng scrim token của cả hai theme.
    const contentStyle = getComputedStyle(dialog);
    const contentTokenStyle = getComputedStyle(contentRef);
    await expect(contentStyle.backgroundColor).toBe(
      contentTokenStyle.backgroundColor,
    );
    await expect(contentStyle.color).toBe(contentTokenStyle.color);
    await expect(contentStyle.borderColor).toBe(contentTokenStyle.borderColor);
    const overlayStyle = getComputedStyle(overlayByClass);
    const overlayTokenStyle = getComputedStyle(overlayRef);
    await expect(overlayStyle.backgroundColor).toBe(
      overlayTokenStyle.backgroundColor,
    );
    // motion-safe gate phải có mặt trên overlay và content (animation của
    // dialog phải tôn trọng prefers-reduced-motion). Assert tên class ở đây
    // chỉ là kiểm dự phòng; enforcement computed nằm ở MotionContract
    // (Foundation/Motion) và các story EnterExitMotion/ReducedMotion.
    await expect(
      Array.from(dialog.classList).includes(
        'motion-safe:data-[state=open]:animate-ecoma-overlay-in',
      ),
    ).toBe(true);
    await expect(
      Array.from(overlayByClass.classList).includes(
        'motion-safe:data-[state=open]:animate-ecoma-fade-in',
      ),
    ).toBe(true);
    await userEvent.keyboard('{Escape}');
    await waitForDialogGone();
  },
};

export const DarkTheme: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog, DialogClose },
    setup: () => ({ darkThemeClassName }),
    template: `
      <div :class="[darkThemeClassName, 'bg-background', 'text-foreground', 'p-4']">
        <Dialog title="Xoá tài khoản">
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
          <template #footer>
            <DialogClose as-child>
              <button type="button" data-testid="dialog-close">Huỷ bỏ</button>
            </DialogClose>
          </template>
        </Dialog>
        <span class="bg-card text-card-foreground" aria-hidden="true"></span>
        <span class="bg-foreground/40 dark:bg-background/40" aria-hidden="true"></span>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    // Portal gắn ra document.body nên class theme phải đặt ở cấp chứa
    // portal, đúng hợp đồng app thật (class .dark trên app shell). Trong
    // iframe story, body là gốc đó.
    document.body.classList.add(darkThemeClassName);
    const dialog = await openDialog(canvasElement);
    const reference = canvasElement.querySelectorAll('span');
    const contentRef = reference[0];
    const overlayRef = reference[1];
    if (!contentRef || !overlayRef) {
      throw new Error('DarkTheme story must render token references');
    }
    // Trong dark, content phải chuyển đúng giá trị dark của token (so với
    // tham chiếu bg-card trong wrapper dark), không còn màu light.
    await expect(getComputedStyle(dialog).backgroundColor).toBe(
      getComputedStyle(contentRef).backgroundColor,
    );
    const overlay = dialog.previousElementSibling;
    if (!overlay) {
      throw new Error('Dialog must render an overlay before content');
    }
    await expect(getComputedStyle(overlay).backgroundColor).toBe(
      getComputedStyle(overlayRef).backgroundColor,
    );
    await userEvent.keyboard('{Escape}');
    await waitForDialogGone();
    document.body.classList.remove(darkThemeClassName);
  },
};

// ─── B. Semantic & accessible names ──────────────────────────────────────────

export const AccessibleNameAndDescription: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog },
    template: `
      <div class="bg-background p-4">
        <Dialog
          title="Xoá tài khoản"
          description="Hành động này không thể hoàn tác."
        >
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
        </Dialog>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    // Accessible name từ DialogTitle qua aria-labelledby; dialog không tên
    // là violation axe, title prop BẮT BUỘC.
    await expect(
      within(document.body).getByRole('dialog', { name: 'Xoá tài khoản' }),
    ).toBeInTheDocument();
    const labelledBy = dialog.getAttribute('aria-labelledby');
    if (!labelledBy) {
      throw new Error('dialog must reference its title via aria-labelledby');
    }
    await expect(document.getElementById(labelledBy)?.textContent).toBe(
      'Xoá tài khoản',
    );
    const describedBy = dialog.getAttribute('aria-describedby');
    if (!describedBy) {
      throw new Error('dialog must reference its description');
    }
    await expect(document.getElementById(describedBy)?.textContent).toBe(
      'Hành động này không thể hoàn tác.',
    );
    await userEvent.keyboard('{Escape}');
    await raf();
  },
};

// ─── C. Keyboard & focus ─────────────────────────────────────────────────────

export const FocusTrapAndEscape: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog, DialogClose },
    template: `
      <div class="bg-background p-4 flex flex-col gap-2">
        <Dialog title="Xoá tài khoản">
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
          <template #footer>
            <DialogClose as-child>
              <button type="button" data-testid="dialog-close">Huỷ bỏ</button>
            </DialogClose>
          </template>
        </Dialog>
        <button type="button">Ngoài dialog</button>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const dialog = await openDialog(canvasElement);
    const close = dialog.querySelector('[data-testid="dialog-close"]');
    if (!close) {
      throw new Error('dialog must render the close button');
    }

    // Mở dialog: reka FocusScope chuyển focus VÀO content (modal nhận focus
    // trước, Tab mới đi tới control).
    const active = document.activeElement;
    await expect(dialog.contains(active)).toBe(true);

    // Trap trong modal là CHỦ ĐÍCH (2.1.2 cho phép với lối thoát Esc):
    // Tab hết control cuối phải quay vòng lại trong dialog, không lọt ra
    // button "Ngoài dialog".
    await userEvent.tab();
    await expect(close).toHaveFocus();
    await userEvent.tab();
    await expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.tab();
    await expect(dialog.contains(document.activeElement)).toBe(true);

    // Esc đóng và trả focus về trigger (FocusScope unmount auto-focus).
    await userEvent.keyboard('{Escape}');
    await waitForDialogGone();
    await expect(canvas.getByText('Xoá tài khoản')).toHaveFocus();

    // Sau khi đóng, điều hướng tiếp tục ra ngoài: Tab rời trigger tới phần
    // tử sau nó; chứng minh không còn trap nào sau khi đóng.
    await userEvent.tab();
    await expect(canvas.getByText('Ngoài dialog')).toHaveFocus();
  },
};

// ─── D. Native behavior ──────────────────────────────────────────────────────

export const ControlledOpen: Story = {
  args: { title: 'Xoá tài khoản' },
  // setup của template render cấp reactive scope: v-model cập nhật state và
  // re-render; không cần bọc component ngoài như khi dùng h().
  render: () => ({
    components: { Dialog, DialogClose },
    setup() {
      const open = ref(false);
      return { open };
    },
    template: `
        <div class="bg-background p-4 flex flex-col gap-2">
          <button
            type="button"
            data-testid="open-toggle"
            @click="open = !open"
          >
            Bật/tắt hộp thoại
          </button>
          <Dialog v-model:open="open" title="Xoá tài khoản">
            <template #trigger>
              <button type="button">Xoá tài khoản</button>
            </template>
            <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
            <template #footer>
              <DialogClose as-child>
                <button type="button" data-testid="dialog-close">Huỷ bỏ</button>
              </DialogClose>
            </template>
          </Dialog>
        </div>
      `,
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Controlled: mở bằng state bên ngoài, KHÔNG click trigger.
    await userEvent.click(canvas.getByTestId('open-toggle'));
    await settle();
    const dialog = within(document.body).getByRole('dialog');
    await expect(dialog).toBeInTheDocument();
    // Đóng bằng DialogClose trong footer: model cập nhật ngược state ngoài.
    await userEvent.click(within(dialog).getByTestId('dialog-close'));
    await waitForDialogGone();
  },
};

export const OverlayClickCloses: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog },
    template: `
      <div class="bg-background p-4">
        <Dialog title="Xoá tài khoản">
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
        </Dialog>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    const overlay = dialog.previousElementSibling;
    if (!overlay) {
      throw new Error('Dialog must render an overlay before content');
    }
    // Click overlay (bên ngoài content) đóng dialog, dismissable layer.
    await userEvent.click(overlay);
    await waitForDialogGone();
  },
};

// ─── E. Accessibility edge cases ─────────────────────────────────────────────

export const LongTitleAndDescription: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog },
    template: `
      <div class="bg-background p-4">
        <Dialog
          title="Xoá tài khoản và toàn bộ dữ liệu kèm theo gồm dự án, hoá đơn và lịch sử thanh toán"
          description="Hành động này không thể hoàn tác. Mọi dữ liệu liên quan tới tài khoản sẽ bị xoá vĩnh viễn khỏi hệ thống trong vòng 30 ngày."
        >
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
          <!-- Nội dung dài hơn viewport: modal scroll-lock khoá body, panel
               phải tự cuộn dọc trong cap max-h; không có cap thì phần dưới
               không thể với tới. -->
          <p v-for="index in 20" :key="index">
            Mục dữ liệu thứ {{ index }} sẽ bị xoá.
          </p>
        </Dialog>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    // Title/description dài phải wrap trong content, không tràn ngang
    // (reflow 1.4.10 ở cấp component: không cuộn ngang hai chiều).
    await expect(dialog.scrollWidth <= dialog.clientWidth + 1).toBe(true);
    // Cuộn dọc trong panel: overflow-y auto + cap max-h, nội dung cuối
    // với tới được bằng cuộn nội bộ.
    await expect(getComputedStyle(dialog).overflowY).toBe('auto');
    await expect(dialog.scrollHeight).toBeGreaterThan(dialog.clientHeight);
    const lastParagraph = dialog.querySelector('p:last-of-type');
    if (!lastParagraph) {
      throw new Error('LongTitle story must render trailing paragraphs');
    }
    dialog.scrollTop = dialog.scrollHeight;
    await expect(
      lastParagraph.getBoundingClientRect().top < window.innerHeight,
      'last paragraph reachable by scrolling inside the panel',
    ).toBe(true);
    await userEvent.keyboard('{Escape}');
    await waitForDialogGone();
  },
};

export const DescriptionOmitted: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog },
    template: `
      <div class="bg-background p-4">
        <Dialog title="Xoá tài khoản">
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
        </Dialog>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const dialog = await openDialog(canvasElement);
    // Không description thì KHÔNG được để lại aria-describedby treo (id
    // không tồn tại); reka gắn sẵn, component phải xoá đi.
    await expect(dialog.getAttribute('aria-describedby')).toBeNull();
    await userEvent.keyboard('{Escape}');
    await waitForDialogGone();
  },
};

// ─── F. Motion contract ──────────────────────────────────────────────────────

// Preset CDPSession.send của vitest/browser (chưa được khai báo kiểu).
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

const ms = (raw: string) => {
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Unparseable duration: ${raw}`);
  }
  return raw.endsWith('ms') ? value : value * 1000;
};

// Enter/exit lifecycle: computed animation theo data-state của reka, exit
// giữ nội dung trong accessibility tree cho đến animationend (Presence của
// reka), panel vẫn căn giữa trong lúc scale (translate độc lập transform),
// và interrupt GIỮA exit animation (mở lại khi Presence đang
// unmountSuspended) phải hồi sinh dialog thay vì kẹt.
export const EnterExitMotion: Story = {
  args: { title: 'Xoá tài khoản' },
  // Dialog controlled qua nút toggle: interrupt giữa exit mô phỏng consumer
  // flip `open` trở lại; kịch bản thật là state flip (v-model), không phải
  // click xuyên scrim (overlay chặn pointer thật khi còn mount).
  render: () => ({
    components: { Dialog },
    setup() {
      const open = ref(false);
      return { open };
    },
    template: `
        <div class="bg-background p-4">
          <button
            type="button"
            data-testid="motion-toggle"
            @click="open = !open"
          >
            Bật/tắt hộp thoại
          </button>
          <Dialog v-model:open="open" title="Xoá tài khoản">
            <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
          </Dialog>
        </div>
      `,
  }),
  play: async ({ canvasElement }) => {
    const toggle = canvasElement.querySelector('[data-testid="motion-toggle"]');
    if (!toggle) {
      throw new Error('EnterExitMotion story must render a toggle button');
    }
    await userEvent.click(toggle);
    await settle();
    const dialog = within(document.body).getByRole('dialog');
    const overlay = dialog.previousElementSibling;
    if (!overlay) {
      throw new Error('Dialog must render an overlay before content');
    }
    // Enter: đúng preset + duration token (overlay fade standard, content
    // fade+scale deliberate; so với biến token thay vì hardcode ms; retune
    // token hợp lệ không được làm story fail).
    const rootStyles = getComputedStyle(document.documentElement);
    const contentStyle = getComputedStyle(dialog);
    const overlayStyle = getComputedStyle(overlay);
    await expect(contentStyle.animationName).toBe('ecoma-overlay-in');
    await expect(ms(contentStyle.animationDuration)).toBe(
      ms(rootStyles.getPropertyValue('--ecoma-duration-deliberate')),
    );
    await expect(overlayStyle.animationName).toBe('ecoma-fade-in');
    await expect(ms(overlayStyle.animationDuration)).toBe(
      ms(rootStyles.getPropertyValue('--ecoma-duration-standard')),
    );

    // Panel căn giữa ngay cả khi animation transform đang chạy (Tailwind v4
    // centering dùng property `translate`, không bị keyframe `transform` ghi đè).
    const viewport = document.documentElement;
    await expect(
      Math.abs(
        dialog.getBoundingClientRect().left +
          dialog.getBoundingClientRect().width / 2 -
          viewport.clientWidth / 2,
      ) < 2,
    ).toBe(true);

    // Interrupt khi ENTER đang chạy: đóng trong cửa sổ overlay-in 250ms;
    // exit preset nhận quyền từ trạng thái opacity hiện tại (keyframe chỉ
    // khai báo `to`, không khai `from`), đóng sạch không kẹt Presence.
    await userEvent.keyboard('{Escape}');
    for (let frameIndex = 0; frameIndex < 100; frameIndex += 1) {
      if (dialog.getAttribute('data-state') === 'closed') {
        break;
      }
      await raf();
    }
    await expect(dialog.getAttribute('data-state')).toBe('closed');
    await expect(getComputedStyle(dialog).animationName).toBe(
      'ecoma-overlay-out',
    );
    await waitForDialogGone();

    // Mở lại cho phần exit đầy đủ phía dưới (ref cũ đã detach sau unmount).
    await userEvent.click(toggle);
    await settle();
    const exitDialog = within(document.body).getByRole('dialog');
    const exitOverlay = exitDialog.previousElementSibling;
    if (!exitOverlay) {
      throw new Error('Dialog must render an overlay before content');
    }

    // Exit: data-state=closed đổi animation sang preset out TRƯỚC khi
    // unmount; nội dung không biến mất khỏi a11y tree giữa chừng. Poll theo
    // frame cho tới khi data-state đổi (settle 20ms có thể trôi qua cả cửa
    // sổ exit 150ms dưới tải full-suite).
    await userEvent.keyboard('{Escape}');
    for (let frameIndex = 0; frameIndex < 100; frameIndex += 1) {
      if (exitDialog.getAttribute('data-state') === 'closed') {
        break;
      }
      await raf();
    }
    await expect(exitDialog.getAttribute('data-state')).toBe('closed');
    await expect(getComputedStyle(exitDialog).animationName).toBe(
      'ecoma-overlay-out',
    );
    await expect(getComputedStyle(exitOverlay).animationName).toBe(
      'ecoma-fade-out',
    );
    await expect(
      within(document.body).queryByRole('dialog'),
    ).toBeInTheDocument();

    // Interrupt giữa exit: flip open trở lại khi Presence đang
    // unmountSuspended; nhánh MOUNT phải hồi sinh dialog thay vì kẹt chờ
    // animationend của exit không bao giờ tới. Click tổng hợp (element.click,
    // không phải pointer thật) vì overlay đang chặn pointer.
    (toggle as HTMLElement).click();
    for (let frameIndex = 0; frameIndex < 100; frameIndex += 1) {
      const candidate = within(document.body).queryByRole('dialog');
      if (
        candidate?.getAttribute('data-state') === 'open' &&
        getComputedStyle(candidate).animationName === 'ecoma-overlay-in'
      ) {
        break;
      }
      await raf();
    }
    const revived = within(document.body).getByRole('dialog');
    await expect(revived.getAttribute('data-state')).toBe('open');
    await expect(getComputedStyle(revived).animationName).toBe(
      'ecoma-overlay-in',
    );

    // Dọn: đóng hẳn; story phải kết thúc với dialog đã đóng (axe aria-hidden
    // focus rule của các element ngoài dialog khi mở).
    await userEvent.keyboard('{Escape}');
    await waitForDialogGone();
  },
};

// Reduced motion: animation bị tắt ở property (motion-reduce:animate-none),
// mở/đóng vẫn hoạt động và unmount tức thời (Presence thấy animation none).
export const ReducedMotion: Story = {
  args: { title: 'Xoá tài khoản' },
  render: () => ({
    components: { Dialog },
    template: `
      <div class="bg-background p-4">
        <Dialog title="Xoá tài khoản">
          <template #trigger>
            <button type="button">Xoá tài khoản</button>
          </template>
          <p>Tài khoản sẽ bị xoá vĩnh viễn.</p>
        </Dialog>
      </div>
    `,
  }),
  play: async ({ canvasElement }) => {
    const emulate = await reducedMotionEmulator();
    try {
      await emulate.set('reduce');
      const dialog = await openDialog(canvasElement);
      const overlay = dialog.previousElementSibling;
      if (!overlay) {
        throw new Error('Dialog must render an overlay before content');
      }
      await expect(getComputedStyle(dialog).animationName).toBe('none');
      await expect(getComputedStyle(overlay).animationName).toBe('none');
      await userEvent.keyboard('{Escape}');
      await waitForDialogGone();
    } finally {
      await emulate.set('');
    }
  },
};
