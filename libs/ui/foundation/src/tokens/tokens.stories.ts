// Story tham chiếu trực quan của design tokens: render đúng biến CSS được
// định nghĩa trong styles/tokens.css, không nhân bản giá trị để khi đổi token
// trong Foundation thì story phản ánh theo. Chuyển sang dark theme qua toolbar để xem
// token ngữ nghĩa đổi giá trị light/dark.
//
// Story ContrastMatrix là enforcement: tính contrast ratio theo WCAG trên màu
// computed của DOM (getComputedStyle + parseCssColor), cả light và dark;
// viền ngưỡng AA là fail test (a11y.test 'error' toàn cục trong storybook).
// Hai section tự cô lập theme: light bọc `.light`, dark bọc `.dark` (xem
// theme-modes.ts), nên toolbar chọn theme nào thì kết quả assert của từng
// section cũng không đổi; play còn guard thêm rằng hai section phải cho giá
// trị nền khác nhau và mọi token đều resolve được.
import type { Meta, StoryObj } from '@storybook/vue3-vite';
import { expect } from 'storybook/test';
import { h } from 'vue';
import { contrastRatio, parseCssColor } from './contrast';
import { darkThemeClassName, lightThemeClassName } from '../themes/theme-modes';
import { brandTokenNames } from './brand-tokens';
import { semanticTokenNames } from './semantic-tokens';

const swatch = (variable: string, name: string) =>
  h('div', { class: 'flex items-center gap-2' }, [
    h('span', {
      class: 'inline-block size-6 rounded-md border border-border',
      style: { background: `var(${variable})` },
      'aria-hidden': 'true',
    }),
    h('code', { class: 'text-xs' }, name),
  ]);

const grid = (variables: Array<[string, string]>) =>
  h(
    'div',
    { class: 'grid grid-cols-2 gap-2 p-2 sm:grid-cols-3 lg:grid-cols-4' },
    variables.map(([variable, name]) => swatch(variable, name)),
  );

const meta = {
  title: 'Foundation/Tokens',
  parameters: { layout: 'padded' },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const SemanticColors: Story = {
  render: () =>
    grid(
      semanticTokenNames.map(
        (name) => [`--ecoma-color-${name}`, name] as const,
      ),
    ),
};

export const BrandColors: Story = {
  render: () =>
    grid(
      brandTokenNames.map((name) => [`--ecoma-brand-${name}`, name] as const),
    ),
};

// Cặp semantic foreground/background bắt buộc đạt AA text 4.5:1 (ngầm đảm
// bảo large text 3:1). Brand tokens không có trong danh sách: chỉ có giá trị
// đơn, không có bản dark, chưa phải token ngữ nghĩa truy cập được.
const textPairs: Array<[background: string, foreground: string]> = [
  ['background', 'foreground'],
  ['primary', 'primary-foreground'],
  ['secondary', 'secondary-foreground'],
  ['destructive', 'destructive-foreground'],
  ['accent', 'accent-foreground'],
  ['card', 'card-foreground'],
  ['muted', 'muted-foreground'],
];

// Nền kề mà focus ring phải phân biệt được (non-text ≥3:1, 1.4.11).
const ringAdjacentFills = [
  'background',
  'card',
  'primary',
  'secondary',
  'accent',
  'muted',
];

const AA_NORMAL_TEXT = 4.5;
const AA_NON_TEXT = 3;

const pairRow = (background: string, foreground: string, theme: string) =>
  h(
    'p',
    {
      'data-a11y-pair': `${theme}:${background}`,
      class: 'm-0 px-3 py-2 text-sm',
      style: {
        background: `var(--ecoma-color-${background})`,
        color: `var(--ecoma-color-${foreground})`,
      },
    },
    `Aa — ${background} / ${foreground}`,
  );

const ringSwatch = (fill: string, theme: string) =>
  h('div', {
    'data-a11y-ring': `${theme}:${fill}`,
    style: {
      background: `var(--ecoma-color-${fill})`,
      outline: '2px solid var(--ecoma-color-ring)',
      'outline-offset': '2px',
      width: '32px',
      height: '32px',
      margin: '4px',
    },
  });

// Swatch viền destructive trên nền background: destructive được dùng làm
// border trạng thái lỗi (aria-invalid:border-destructive của Input) nên phải
// đạt non-text ≥3:1, để chặn drift token phá tín hiệu viền mà không phá cặp
// text destructive/destructive-foreground.
const borderSwatch = (theme: string) =>
  h('div', {
    'data-a11y-border': `${theme}:destructive`,
    style: {
      background: 'var(--ecoma-color-background)',
      border: '2px solid var(--ecoma-color-destructive)',
      width: '32px',
      height: '32px',
      margin: '4px',
    },
  });

const themeSection = (theme: string, themeClassName: string) => {
  const children = [
    h('p', { class: 'm-0 text-xs font-semibold' }, theme),
    ...textPairs.map(([background, foreground]) =>
      pairRow(background, foreground, theme),
    ),
    h(
      'div',
      { class: 'flex flex-wrap items-center' },
      ringAdjacentFills.map((fill) => ringSwatch(fill, theme)),
    ),
    borderSwatch(theme),
  ];
  // bg-background + text-foreground tường minh: label không lệ thuộc màu mặc
  // định của body (khớp cách story DarkTheme của Button đang làm). Class theme
  // tường minh giúp section tự cô lập khỏi theme của <html> (toolbar).
  return h(
    'div',
    {
      'data-a11y-theme': theme,
      class: [themeClassName, 'bg-background', 'text-foreground', 'p-2'],
    },
    children,
  );
};

const readColors = (element: Element) => {
  const styles = getComputedStyle(element);
  const background = parseCssColor(styles.backgroundColor);
  const foreground = parseCssColor(styles.color);
  if (!background || !foreground) {
    throw new Error(
      `Computed colors unparseable on ${element.getAttribute('data-a11y-pair') ?? 'element'}: ${styles.backgroundColor} / ${styles.color}`,
    );
  }
  return { background, foreground };
};

const assertTextPairs = async (root: Element, theme: string) => {
  for (const [background] of textPairs) {
    const element = root.querySelector(
      `[data-a11y-pair="${theme}:${background}"]`,
    );
    if (!element) {
      throw new Error(`Missing pair row ${theme}:${background}`);
    }
    const { background: bg, foreground: fg } = readColors(element);
    const ratio = contrastRatio(fg, bg);
    await expect(
      ratio >= AA_NORMAL_TEXT,
      `${theme} ${background} contrast ${ratio} >= ${AA_NORMAL_TEXT}`,
    ).toBe(true);
  }
};

const assertRingContrast = async (root: Element, theme: string) => {
  const sectionBackground = parseCssColor(
    getComputedStyle(root).backgroundColor,
  );
  if (!sectionBackground) {
    throw new Error(`Section background unparseable for theme ${theme}`);
  }
  for (const fill of ringAdjacentFills) {
    const element = root.querySelector(`[data-a11y-ring="${theme}:${fill}"]`);
    if (!element) {
      throw new Error(`Missing ring swatch ${theme}:${fill}`);
    }
    const styles = getComputedStyle(element);
    const ring = parseCssColor(styles.outlineColor);
    const fillBackground = parseCssColor(styles.backgroundColor);
    if (!ring || !fillBackground) {
      throw new Error(`Ring colors unparseable for ${theme}:${fill}`);
    }
    // Outline cách fill 2px (outline-offset) nên khoảng hở lộ cả nền section;
    // kiểm tra hai nền kề: chính fill và nền section.
    await expect(
      contrastRatio(ring, fillBackground) >= AA_NON_TEXT,
      `${theme} ring on ${fill} fill >= ${AA_NON_TEXT}`,
    ).toBe(true);
    await expect(
      contrastRatio(ring, sectionBackground) >= AA_NON_TEXT,
      `${theme} ring on section background >= ${AA_NON_TEXT}`,
    ).toBe(true);
  }
};

export const ContrastMatrix: Story = {
  render: () =>
    h('div', [
      themeSection('light', lightThemeClassName),
      themeSection('dark', darkThemeClassName),
    ]),
  play: async ({ canvasElement }) => {
    const light = canvasElement.querySelector('[data-a11y-theme="light"]');
    const dark = canvasElement.querySelector('[data-a11y-theme="dark"]');
    if (!light || !dark) {
      throw new Error('ContrastMatrix story must render both theme sections');
    }
    await assertTokensResolve(light);
    await assertTokensResolve(dark);
    await assertTextPairs(light, 'light');
    await assertTextPairs(dark, 'dark');
    await assertRingContrast(light, 'light');
    await assertRingContrast(dark, 'dark');
    await assertBorderContrast(light, 'light');
    await assertBorderContrast(dark, 'dark');
    await assertSectionsDiffer(light, dark);
  },
};

// Viền destructive trên nền background: ≥3:1 non-text (1.4.11), dùng cho
// tín hiệu trạng thái lỗi của Input qua aria-invalid:border-destructive.
const assertBorderContrast = async (root: Element, theme: string) => {
  const element = root.querySelector(
    `[data-a11y-border="${theme}:destructive"]`,
  );
  if (!element) {
    throw new Error(`Missing border swatch ${theme}:destructive`);
  }
  const styles = getComputedStyle(element);
  const border = parseCssColor(styles.borderTopColor);
  const backdrop = parseCssColor(styles.backgroundColor);
  if (!border || !backdrop) {
    throw new Error(`Border colors unparseable for ${theme}:destructive`);
  }
  await expect(
    contrastRatio(border, backdrop) >= AA_NON_TEXT,
    `${theme} destructive border on background >= ${AA_NON_TEXT}`,
  ).toBe(true);
};

// Token không resolve (var() rỗng hoặc giá trị parse không ra màu) phải fail
// rõ ràng thay vì rơi vào ratio ngẫu nhiên; đọc từng biến trên chính section.
const assertTokensResolve = async (root: Element) => {
  const theme = root.getAttribute('data-a11y-theme') ?? '';
  for (const name of semanticTokenNames) {
    const raw = getComputedStyle(root)
      .getPropertyValue(`--ecoma-color-${name}`)
      .trim();
    await expect(
      raw.length > 0 && parseCssColor(raw) !== null,
      `${theme} --ecoma-color-${name} resolves to a parseable color`,
    ).toBe(true);
  }
};

// Hai section phải cho giá trị nền khác nhau: nếu light tính nhầm giá trị
// dark (hoặc ngược lại) thì mọi cặp ratio phía trên "đạt" nhưng coverage
// light đã mất lặng lẽ; guard này biến việc đó thành fail.
const assertSectionsDiffer = async (light: Element, dark: Element) => {
  const lightBackground = parseCssColor(
    getComputedStyle(light).backgroundColor,
  );
  const darkBackground = parseCssColor(getComputedStyle(dark).backgroundColor);
  if (!lightBackground || !darkBackground) {
    throw new Error('Section backgrounds unparseable');
  }
  await expect(
    contrastRatio(lightBackground, darkBackground) > 1,
    'light and dark sections must render different backgrounds',
  ).toBe(true);
};
