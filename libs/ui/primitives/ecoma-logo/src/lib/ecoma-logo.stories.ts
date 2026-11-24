// Stories tiêu thụ public API qua tên package đúng như một app thật,
// chứng minh consumer không cần chạm vào source path nội bộ.
//
// Tổ chức theo 4 nhóm accessibility (quy chuẩn trong
// storybook/docs/accessibility.md):
//   A. Render & màu theo token      : inline SVG, mark/wordmark đúng token.
//   B. WCAG 1.4.11 non-text contrast : mark/wordmark ≥3:1 với nền, light + dark.
//   C. Semantic & accessible names  : aria-label thay alt, override theo ngữ cảnh.
//   D. Consumer usage               : sizing qua CSS, logo trong brand link.
import { expect, userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import {
  contrastRatio,
  darkThemeClassName,
  lightThemeClassName,
  parseCssColor,
} from '@ecoma-io/ui-foundation';
import { EcomaLogo } from '@ecoma-io/ui-ecoma-logo';

const meta = {
  title: 'Primitives/EcomaLogo',
  component: EcomaLogo,
  tags: ['autodocs'],
  argTypes: {
    alt: {
      control: 'text',
      description: 'Văn bản thay thế (accessible name qua aria-label).',
    },
  },
} satisfies Meta<typeof EcomaLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Đo contrast giữa màu fill của một path và màu nền của phần tử bao, rồi
 * assert ≥3:1, ngưỡng WCAG 1.4.11 (non-text contrast) cho graphics có ý
 * nghĩa. `getComputedStyle` resolve được `var(--color-*)` vì preview import
 * foundation.css qua pipeline Tailwind thật (xem storybook main.ts).
 */
async function expectNonTextContrast(
  canvasElement: HTMLElement,
): Promise<void> {
  const canvas = within(canvasElement);
  const svg = canvas.getByRole('img');
  const background = svg.closest('[data-logo-surface]');
  if (!background) {
    throw new Error('Logo must render a [data-logo-surface] wrapper');
  }
  const parts = svg.querySelectorAll('path');

  for (const [index, path] of parts.entries()) {
    const fillStyle = getComputedStyle(path).fill;
    const fill = parseCssColor(fillStyle);
    const surfaceStyle = getComputedStyle(background).backgroundColor;
    const surface = parseCssColor(surfaceStyle);
    if (!fill || !surface) {
      throw new Error(
        `Logo colors unparseable: fill=${fillStyle} background=${surfaceStyle}`,
      );
    }
    const ratio = contrastRatio(fill, surface);
    await expect(
      ratio,
      `path[${index}] contrast ${ratio} >= 3`,
    ).toBeGreaterThanOrEqual(3);
  }
}

/**
 * Thứ tự đọc mark → wordmark theo hướng: LTR mark ở mép trái trước wordmark,
 * RTL đảo ngược. Đo trên bounding rect của hai `<g>` (sau transform CSS);
 * regression trực quan cho story `RtlDirection`.
 * @param svg - Phần tử `<svg>` của logo.
 * @param direction - Hướng văn bản của subtree chứa logo.
 */
async function expectLogoOrder(
  svg: Element,
  direction: 'ltr' | 'rtl',
): Promise<void> {
  const mark = svg.querySelector('.ecoma-logo-mark');
  const wordmark = svg.querySelector('.ecoma-logo-wordmark');
  if (!mark || !wordmark) {
    throw new Error('Logo must render mark and wordmark groups');
  }
  const markLeft = mark.getBoundingClientRect().left;
  const wordmarkLeft = wordmark.getBoundingClientRect().left;
  if (direction === 'ltr') {
    await expect(markLeft, 'LTR: mark precedes wordmark').toBeLessThan(
      wordmarkLeft,
    );
  } else {
    await expect(markLeft, 'RTL: mark follows wordmark').toBeGreaterThan(
      wordmarkLeft,
    );
  }
}

// ─── A. Render & màu theo token ──────────────────────────────────────────────

export const Default: Story = {
  render: () => ({
    components: { EcomaLogo },
    template:
      '<div data-logo-surface class="bg-background p-4"><EcomaLogo /></div>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const svg = canvas.getByRole('img');

    // Render inline `<svg>` (không `<img>`), điều kiện để fill đi theo token.
    await expect(svg.tagName).toBe('svg');
    await expect(svg.querySelectorAll('path')).toHaveLength(2);
    // Accessible name mặc định là brand name; `role="img"` để AT nhìn thấy.
    await expect(svg).toHaveAccessibleName('ecoma.io');
    // LTR là hướng mặc định: mark ở mép trái, wordmark sau nó; regression
    // cho story RTL phía dưới.
    await expectLogoOrder(svg, 'ltr');
  },
};

// ─── B. WCAG 1.4.11 non-text contrast ────────────────────────────────────────

export const ContrastLightTheme: Story = {
  render: () => ({
    components: { EcomaLogo },
    setup: () => ({ lightThemeClassName }),
    template: `<div
      data-logo-surface
      class="bg-background text-foreground p-4"
      :class="lightThemeClassName"
    >
      <EcomaLogo />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    // Mark (brand-primary) và wordmark (foreground) đều phải đạt ≥3:1 với nền
    // light; wordmark dùng đúng màu chữ nên kế thừa độ tương phản của body.
    await expectNonTextContrast(canvasElement);
  },
};

export const ContrastDarkTheme: Story = {
  render: () => ({
    components: { EcomaLogo },
    setup: () => ({ darkThemeClassName }),
    template: `<div
      data-logo-surface
      class="bg-background text-foreground p-4"
      :class="darkThemeClassName"
    >
      <EcomaLogo />
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    // Điểm cốt lõi của việc render inline: wordmark đảo sang màu sáng theo
    // token (thay vì `#161616` của artwork gốc) nên vẫn ≥3:1 trên nền dark,
    // không cần bọc plate nền phụ.
    await expectNonTextContrast(canvasElement);
  },
};

// ─── C. Semantic & accessible names ──────────────────────────────────────────

export const CustomAccessibleName: Story = {
  render: () => ({
    components: { EcomaLogo },
    template: '<EcomaLogo alt="Về trang chủ ecoma.io" />',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const svg = canvas.getByRole('img');

    // `alt` map sang aria-label: consumer đặt name theo ngữ cảnh sử dụng
    // (link "về trang chủ", footer,…) thay vì mặc định brand name.
    await expect(svg).toHaveAccessibleName('Về trang chủ ecoma.io');
    // `focusable="false"`: không thêm tab stop khi logo nằm trong link.
    await expect(svg).toHaveAttribute('focusable', 'false');
  },
};

// ─── D. Consumer usage ───────────────────────────────────────────────────────

export const ConsumerSizing: Story = {
  render: () => ({
    components: { EcomaLogo },
    template:
      '<div data-logo-surface class="bg-background p-4"><EcomaLogo class="h-6 w-auto" /></div>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const svg = canvas.getByRole('img');

    // Sizing chỉ qua CSS class fallthrough: width/height attribute của
    // consumer bị filter; svg giữ kích thước nội tại 160×46 của artwork.
    await expect(svg.getAttribute('width')).toBe('160');
    await expect(svg.getAttribute('height')).toBe('45.91928251121076');

    // CSS thắng presentation attribute: `h-6` render thật 24px, `w-auto`
    // giữ đúng tỉ lệ nội tại của viewBox (không méo); đo trên layout thật,
    // không chỉ trên attribute.
    const rect = svg.getBoundingClientRect();
    await expect(rect.height).toBeCloseTo(24, 0);
    const intrinsicRatio =
      Number(svg.getAttribute('width')) / Number(svg.getAttribute('height'));
    await expect(rect.width / rect.height).toBeCloseTo(intrinsicRatio, 2);
  },
};

// Logo trong brand link: link nhận focus như MỘT tab stop duy nhất, accessible
// name của link lấy từ alt của logo (SVG không tham gia tab order, đúng cái
// `focusable="false"` hứa), và click điều hướng qua anchor thật.
export const BrandLink: Story = {
  render: () => ({
    components: { EcomaLogo },
    template:
      '<a href="#brand-link" class="inline-block rounded p-1"><EcomaLogo alt="ecoma.io — về trang chủ" /></a>',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const link = canvas.getByRole('link');

    await expect(link).toHaveAccessibleName('ecoma.io — về trang chủ');
    await expect(link).toHaveAttribute('href', '#brand-link');

    await userEvent.tab();
    await expect(document.activeElement).toBe(link);
  },
};

// ─── E. RTL ──────────────────────────────────────────────────────────────────

// RTL thật trên trình duyệt: hai `<g>` nhận transform qua CSS scoped (khoanh
// vùng qua computed style + DOMMatrix), thứ tự mark ↔ wordmark ĐẢO qua hình
// học rendered, và phép phản chiếu qua tâm viewBox đúng công thức
// `t = W − min − max` của logo-artwork.ts; verify không nhân bản hằng số:
// mỗi mép RTL phải khớp mép LTR phản chiếu qua width của chính svg đó.
export const RtlDirection: Story = {
  render: () => ({
    components: { EcomaLogo },
    template: `<div class="flex gap-6">
      <div data-logo-ltr data-logo-surface class="bg-background p-2">
        <EcomaLogo />
      </div>
      <div data-logo-rtl data-logo-surface dir="rtl" class="bg-background p-2">
        <EcomaLogo />
      </div>
    </div>`,
  }),
  play: async ({ canvasElement }) => {
    const ltr = canvasElement.querySelector<SVGSVGElement>(
      '[data-logo-ltr] svg',
    );
    const rtl = canvasElement.querySelector<SVGSVGElement>(
      '[data-logo-rtl] svg',
    );
    if (!ltr || !rtl) {
      throw new Error('RtlDirection story must render an LTR and an RTL logo');
    }

    // 1. Computed transform: LTR không dịch, RTL dịch đúng chiều trên từng
    //    `<g>` (mark sang phải, wordmark sang trái) qua CSS scoped.
    // computed style của một `<g>` trong scope svg cho trước.
    const groupStyle = (
      scope: SVGSVGElement,
      group: string,
    ): CSSStyleDeclaration => {
      const el = scope.querySelector(`.ecoma-logo-${group}`);
      if (!el) {
        throw new Error(`Logo must render .ecoma-logo-${group}`);
      }
      return getComputedStyle(el);
    };
    for (const group of ['mark', 'wordmark'] as const) {
      const ltrMatrix = new DOMMatrix(groupStyle(ltr, group).transform);
      await expect(
        ltrMatrix.e === 0 && ltrMatrix.f === 0,
        `LTR ${group} has no translate`,
      ).toBe(true);
    }
    const rtlMarkMatrix = new DOMMatrix(groupStyle(rtl, 'mark').transform);
    const rtlWordmarkMatrix = new DOMMatrix(
      groupStyle(rtl, 'wordmark').transform,
    );
    await expect(rtlMarkMatrix.e, 'RTL mark moves right').toBeGreaterThan(0);
    await expect(rtlWordmarkMatrix.e, 'RTL wordmark moves left').toBeLessThan(
      0,
    );

    // 2. Hình học rendered: phản chiếu qua tâm svg (`x' = W − x` đúng công
    //    thức của logo-artwork.ts); mỗi mép của nhóm RTL khớp mép phản
    //    chiếu của nhóm LTR cùng loại, đo trên bounding rect thật. Không
    //    nhân bản hằng dịch: sai số CSS (3 chữ số thập phân) << 0.01px ở
    //    kích thước render 160px.
    const svgWidth = rtl.getBoundingClientRect().width;
    const groups = [
      ['mark', '.ecoma-logo-mark'],
      ['wordmark', '.ecoma-logo-wordmark'],
    ] as const;
    for (const [label, selector] of groups) {
      const ltrGroup = ltr.querySelector(selector);
      const rtlGroup = rtl.querySelector(selector);
      if (!ltrGroup || !rtlGroup) {
        throw new Error(`RtlDirection story missing group ${label}`);
      }
      const ltrRect = ltrGroup.getBoundingClientRect();
      const rtlRect = rtlGroup.getBoundingClientRect();
      const ltrLeft = ltrRect.left - ltr.getBoundingClientRect().left;
      const ltrRight = ltrRect.right - ltr.getBoundingClientRect().left;
      const rtlLeft = rtlRect.left - rtl.getBoundingClientRect().left;
      const rtlRight = rtlRect.right - rtl.getBoundingClientRect().left;
      await expect(
        rtlLeft,
        `${label} RTL left edge mirrors LTR right edge`,
      ).toBeCloseTo(svgWidth - ltrRight, 1);
      await expect(
        rtlRight,
        `${label} RTL right edge mirrors LTR left edge`,
      ).toBeCloseTo(svgWidth - ltrLeft, 1);
    }

    // 3. Thứ tự đọc: LTR mark trước wordmark; RTL wordmark trước mark.
    await expectLogoOrder(ltr, 'ltr');
    await expectLogoOrder(rtl, 'rtl');
  },
};
