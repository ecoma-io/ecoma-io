#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { inflateSync } from 'node:zlib';

import { chromium } from 'playwright';

/**
 * Viewport chốt cho mọi golden: kể cả artifact scroll, kích thước bitmap phải
 * bất biến giữa hai lần chụp trên cùng máy.
 */
export const VIEWPORT = { width: 1440, height: 900 };
export const DEVICE_SCALE_FACTOR = 1;
export const DEFAULT_CHANNEL_TOLERANCE = 8;
export const DEFAULT_MAX_DIFF_RATIO = 0.001;
export const DEFAULT_SNAPSHOTS_DIR = resolve(
  import.meta.dirname,
  '../tests/.snapshots',
);
/**
 * Artifact dạng văn bản phải có đúng một h1; artifact dạng ứng dụng toàn màn
 * hình (codebase-map) chỉ nhận advisory vì nội dung chính là graph SVG có
 * accessible name. Loại mới dạng văn bản cần thêm vào set này.
 */
export const REQUIRE_H1_ARTIFACT_TYPES = new Set([
  'report',
  'design-tokens',
  'research-report',
  'investigation-report',
  'security-report',
  'audit-report',
  'architecture-assessment',
  'dependency-audit',
  'code-quality-report',
  'pr-walkthrough',
]);

const DETERMINISM_LAUNCH_ARGS = [
  '--force-color-profile=srgb',
  '--font-render-hinting=none',
  '--hide-scrollbars',
  '--disable-lcd-text',
];
const PINNED_FONTS_DIR = resolve(
  import.meta.dirname,
  '../tests/.fixtures/va-fonts',
);
const FONTCONFIG_STATE_DIR = join(tmpdir(), 'va-pinned-fontconfig');
const PINNED_FONTS_CONF = join(FONTCONFIG_STATE_DIR, 'fonts.conf');
const PINNED_FONTS_CACHE = join(FONTCONFIG_STATE_DIR, 'cache');
const ISOLATED_XDG_CONFIG_DIR = join(FONTCONFIG_STATE_DIR, 'xdg-config');
/**
 * Sinh fonts.conf lúc chạy thay vì commit file tĩnh: fontconfig không mở rộng
 * biến môi trường trong <dir> (DB font rỗng → chromium crash ở font lookup
 * của form control), và renderer đã nêu tên font tường minh nên exact-family
 * match không phụ thuộc rule vendor theo distro. XDG_CONFIG_HOME riêng chặn
 * config fontconfig của user máy chạy.
 */
function ensurePinnedFontconfig() {
  mkdirSync(PINNED_FONTS_CACHE, { recursive: true });
  mkdirSync(ISOLATED_XDG_CONFIG_DIR, { recursive: true });
  writeFileSync(
    PINNED_FONTS_CONF,
    `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
  <dir>${PINNED_FONTS_DIR}</dir>
  <cachedir>${PINNED_FONTS_CACHE}</cachedir>
  <match target="pattern">
    <test qual="any" name="family"><string>sans-serif</string></test>
    <edit name="family" mode="prepend" binding="strong"><string>Noto Sans</string></edit>
  </match>
  <match target="pattern">
    <test qual="any" name="family"><string>sans</string></test>
    <edit name="family" mode="prepend" binding="strong"><string>Noto Sans</string></edit>
  </match>
  <match target="pattern">
    <test qual="any" name="family"><string>monospace</string></test>
    <edit name="family" mode="prepend" binding="strong"><string>DejaVu Sans Mono</string></edit>
  </match>
  <alias binding="strong"><family>system-ui</family><prefer><family>Noto Sans</family></prefer></alias>
  <alias binding="strong"><family>ui-monospace</family><prefer><family>DejaVu Sans Mono</family></prefer></alias>
  <alias binding="strong"><family>Arial</family><prefer><family>Noto Sans</family></prefer></alias>
  <alias binding="strong"><family>Helvetica</family><prefer><family>Noto Sans</family></prefer></alias>
  <alias binding="strong"><family>Times New Roman</family><prefer><family>Noto Sans</family></prefer></alias>
  <alias binding="strong"><family>Courier New</family><prefer><family>DejaVu Sans Mono</family></prefer></alias>
  <alias binding="strong"><family>Ubuntu</family><prefer><family>Noto Sans</family></prefer></alias>
</fontconfig>
`,
  );
}
const DETERMINISM_CSS =
  '*, *::before, *::after { animation: none !important; transition: none !important; }';
const CONTEXT_OPTIONS = {
  viewport: VIEWPORT,
  deviceScaleFactor: DEVICE_SCALE_FACTOR,
  timezoneId: 'UTC',
  locale: 'en-US',
  reducedMotion: 'reduce',
  colorScheme: 'light',
};
const ALLOWED_URL_PREFIXES = ['file:', 'data:', 'blob:'];
const INTERACTIVE_SELECTOR =
  'a[href], button, input, select, textarea, summary, [tabindex], [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="option"], [role="menuitem"]';
const INTERACTIVE_TAGS = new Set([
  'a',
  'button',
  'input',
  'select',
  'textarea',
  'summary',
]);
const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'option',
  'menuitem',
]);
const FOCUS_INDICATOR_PROPERTIES = [
  'outline-style',
  'outline-width',
  'outline-color',
  'outline-offset',
  'box-shadow',
  'border-top-width',
  'border-top-color',
  'background-color',
  'color',
  'stroke',
  'stroke-width',
  'fill',
];
const KNOWN_ROLES = new Set([
  'alert',
  'alertdialog',
  'application',
  'article',
  'banner',
  'button',
  'cell',
  'checkbox',
  'columnheader',
  'combobox',
  'complementary',
  'contentinfo',
  'definition',
  'dialog',
  'document',
  'feed',
  'figure',
  'form',
  'grid',
  'gridcell',
  'group',
  'heading',
  'img',
  'link',
  'list',
  'listbox',
  'listitem',
  'log',
  'main',
  'marquee',
  'math',
  'menu',
  'menubar',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'navigation',
  'none',
  'note',
  'option',
  'presentation',
  'progressbar',
  'radio',
  'radiogroup',
  'region',
  'row',
  'rowgroup',
  'rowheader',
  'scrollbar',
  'search',
  'searchbox',
  'separator',
  'slider',
  'spinbutton',
  'status',
  'switch',
  'tab',
  'table',
  'tablist',
  'tabpanel',
  'term',
  'textbox',
  'timer',
  'toolbar',
  'tooltip',
  'tree',
  'treegrid',
  'treeitem',
]);
const NAMED_ROLES = new Set([
  'button',
  'checkbox',
  'combobox',
  'gridcell',
  'link',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'radio',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'textbox',
  'treeitem',
]);

export function decodePng(buffer) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buffer.subarray(0, 8).equals(signature)) {
    throw new Error('not a PNG buffer');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (offset + 8 <= buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      const compression = data[10];
      const filterMethod = data[11];
      const interlace = data[12];
      if (compression !== 0 || filterMethod !== 0 || interlace !== 0) {
        throw new Error(
          'unsupported PNG compression, filter method or interlace',
        );
      }
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  if (bitDepth !== 8) {
    throw new Error(`unsupported PNG bit depth ${bitDepth}`);
  }
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (channels === undefined) {
    throw new Error(`unsupported PNG color type ${colorType}`);
  }
  const raw = inflateSync(Buffer.concat(idatChunks));
  const stride = width * channels;
  if (raw.length !== (stride + 1) * height) {
    throw new Error(
      `PNG scanline size mismatch: ${raw.length} bytes vs ${(stride + 1) * height} expected`,
    );
  }
  const pixels = new Uint8Array(width * height * 4);
  const previous = new Uint8Array(stride);
  const current = new Uint8Array(stride);
  const paethPredictor = (left, up, upLeft) => {
    const p = left + up - upLeft;
    const pa = Math.abs(p - left);
    const pb = Math.abs(p - up);
    const pc = Math.abs(p - upLeft);
    return pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
  };
  for (let y = 0; y < height; y += 1) {
    const filterType = raw[y * (stride + 1)];
    raw.copy(current, 0, y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x += 1) {
      const left = x >= channels ? current[x - channels] : 0;
      const up = previous[x];
      const upLeft = x >= channels ? previous[x - channels] : 0;
      let value = current[x];
      if (filterType === 1) {
        value += left;
      } else if (filterType === 2) {
        value += up;
      } else if (filterType === 3) {
        value += (left + up) >> 1;
      } else if (filterType === 4) {
        value += paethPredictor(left, up, upLeft);
      } else if (filterType !== 0) {
        throw new Error(`unsupported PNG scanline filter ${filterType}`);
      }
      current[x] = value & 0xff;
    }
    for (let x = 0; x < width; x += 1) {
      const sourceIndex = x * channels;
      const targetIndex = (y * width + x) * 4;
      pixels[targetIndex] = current[sourceIndex];
      pixels[targetIndex + 1] =
        channels >= 3 ? current[sourceIndex + 1] : current[sourceIndex];
      pixels[targetIndex + 2] =
        channels >= 3 ? current[sourceIndex + 2] : current[sourceIndex];
      pixels[targetIndex + 3] =
        channels === 4
          ? current[sourceIndex + 3]
          : colorType === 4
            ? current[sourceIndex + 1]
            : 255;
    }
    previous.set(current);
  }
  return { width, height, pixels };
}

/**
 * So khớp hai PNG theo pixel với dung sai nhỏ: một pixel chỉ tính là lệch khi
 * ít nhất một kênh R/G/B vượt `channelTolerance`; tổng pixel lệch phải dưới
 * `maxDiffRatio` của toàn ảnh. Alpha không tham gia so khớp vì golden không
 * trong suốt.
 * @returns Kết quả so khớp: `pass`, số pixel lệch, ratio, delta kênh lớn nhất,
 * bounding box của vùng lệch, hoặc lý do `dimension-mismatch` khi kích thước khác.
 */
export function comparePngs(goldenBuffer, actualBuffer, tolerance = {}) {
  const channelTolerance =
    tolerance.channelTolerance ?? DEFAULT_CHANNEL_TOLERANCE;
  const maxDiffRatio = tolerance.maxDiffRatio ?? DEFAULT_MAX_DIFF_RATIO;
  const golden = decodePng(goldenBuffer);
  const actual = decodePng(actualBuffer);
  if (golden.width !== actual.width || golden.height !== actual.height) {
    return {
      pass: false,
      reason: 'dimension-mismatch',
      golden: { width: golden.width, height: golden.height },
      actual: { width: actual.width, height: actual.height },
    };
  }
  const totalPixels = golden.width * golden.height;
  let diffPixels = 0;
  let maxChannelDelta = 0;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let index = 0; index < totalPixels; index += 1) {
    const offset = index * 4;
    let pixelExceeds = false;
    for (let channel = 0; channel < 3; channel += 1) {
      const delta = Math.abs(
        golden.pixels[offset + channel] - actual.pixels[offset + channel],
      );
      if (delta > maxChannelDelta) {
        maxChannelDelta = delta;
      }
      if (delta > channelTolerance) {
        pixelExceeds = true;
      }
    }
    if (pixelExceeds) {
      diffPixels += 1;
      const x = index % golden.width;
      const y = Math.floor(index / golden.width);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  const diffRatio = diffPixels / totalPixels;
  return {
    pass: diffPixels === 0 || diffRatio <= maxDiffRatio,
    totalPixels,
    diffPixels,
    diffRatio,
    maxChannelDelta,
    channelTolerance,
    maxDiffRatio,
    diffBounds:
      diffPixels === 0
        ? null
        : {
            x: minX,
            y: minY,
            width: maxX - minX + 1,
            height: maxY - minY + 1,
          },
  };
}

export async function isBrowserAvailable() {
  try {
    const browser = await launchDeterministicBrowser();
    await browser.close();
    return { available: true, error: '' };
  } catch (error) {
    return {
      available: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Khởi động chromium headless với bộ launch args phục vụ capture ổn định
 * (tắt hinting, LCD text, scrollbar, ép color profile srgb) cùng fontconfig
 * pin về 6 font trong fixtures.
 * @returns Browser instance đã cấu hình deterministic, caller phải `close()`.
 */
export function launchDeterministicBrowser() {
  ensurePinnedFontconfig();
  return chromium.launch({
    headless: true,
    args: DETERMINISM_LAUNCH_ARGS,
    env: {
      ...process.env,
      FONTCONFIG_FILE: PINNED_FONTS_CONF,
      XDG_CONFIG_HOME: ISOLATED_XDG_CONFIG_DIR,
    },
  });
}

/**
 * Mở artifact ở chế độ deterministic: timezone/locale/reduced-motion cố định,
 * CSS tắt animation, và ghi nhận mọi request ngoài file:/data:/blob: cùng mọi
 * lỗi script để caller fail closed.
 * @returns Context, page cùng danh sách external requests và script errors
 * để caller đóng context và fail closed khi cần.
 */
export async function openArtifactPage(browser, artifactPath) {
  const context = await browser.newContext(CONTEXT_OPTIONS);
  const page = await context.newPage();
  const externalRequests = [];
  const scriptErrors = [];
  page.on('request', (request) => {
    const url = request.url();
    if (!ALLOWED_URL_PREFIXES.some((prefix) => url.startsWith(prefix))) {
      externalRequests.push(url);
    }
  });
  page.on('pageerror', (error) => scriptErrors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') {
      scriptErrors.push(message.text());
    }
  });
  await page.goto(pathToFileURL(resolve(artifactPath)).href, {
    waitUntil: 'load',
  });
  await page.addStyleTag({ content: DETERMINISM_CSS });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise((resolveCallback) => {
        requestAnimationFrame(() => requestAnimationFrame(resolveCallback));
      }),
  );
  return { context, page, externalRequests, scriptErrors };
}

export async function captureArtifactScreenshot(
  browser,
  artifactPath,
  options = {},
) {
  const { context, page, externalRequests, scriptErrors } =
    await openArtifactPage(browser, artifactPath);
  try {
    const png = await page.screenshot({ fullPage: options.fullPage === true });
    return {
      png,
      externalRequests,
      scriptErrors,
      browserVersion: browser.version(),
    };
  } finally {
    await context.close();
  }
}

const AUDIT_HELPERS = `
const VA_INTERACTIVE_SELECTOR = ${JSON.stringify(INTERACTIVE_SELECTOR)};
const VA_INTERACTIVE_TAGS = new Set(${JSON.stringify([...INTERACTIVE_TAGS])});
const VA_INTERACTIVE_ROLES = new Set(${JSON.stringify([...INTERACTIVE_ROLES])});
const VA_KNOWN_ROLES = new Set(${JSON.stringify([...KNOWN_ROLES])});
const VA_NAMED_ROLES = new Set(${JSON.stringify([...NAMED_ROLES])});
const VA_FOCUS_PROPERTIES = ${JSON.stringify(FOCUS_INDICATOR_PROPERTIES)};
function vaIsRendered(element) {
  return (
    element.getClientRects().length > 0 &&
    !element.closest('[aria-hidden="true"]')
  );
}
function vaSnapshotFocusStyles(root) {
  const nodes = [root, ...root.querySelectorAll('*')];
  return nodes
    .map((node) => {
      const style = getComputedStyle(node);
      return VA_FOCUS_PROPERTIES.map((property) => style.getPropertyValue(property)).join('\\u0000');
    })
    .join('\\u0001');
}
function vaParseColor(value) {
  const match = value.match(/rgba?\\(([^)]+)\\)/u);
  if (match === null) {
    return null;
  }
  const parts = match[1].split(/[ ,/]+/u).filter(Boolean).map(Number);
  if (parts.length < 3 || parts.slice(0, 3).some((part) => Number.isNaN(part))) {
    return null;
  }
  return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
}
function vaDescribe(element) {
  const tag = element.tagName.toLowerCase();
  const id = element.id === '' ? '' : '#' + element.id;
  const classAttribute = element.getAttribute('class');
  const className =
    classAttribute === null ? '' : '.' + classAttribute.trim().split(/\\s+/u).join('.');
  const text = (element.textContent ?? '').trim().slice(0, 30);
  const suffix = text === '' ? '' : ' "' + text + '"';
  return '<' + tag + id + className + '>' + suffix;
}
function vaRelativeLuminance(color) {
  const channel = (value) => {
    const srgb = value / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}
function vaContrastRatio(foreground, background) {
  const first = vaRelativeLuminance(foreground);
  const second = vaRelativeLuminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return (lighter + 0.05) / (darker + 0.05);
}
function vaBlendOver(source, backdrop) {
  const alpha = source.a;
  return {
    r: source.r * alpha + backdrop.r * (1 - alpha),
    g: source.g * alpha + backdrop.g * (1 - alpha),
    b: source.b * alpha + backdrop.b * (1 - alpha),
    a: 1,
  };
}
function vaEffectiveBackground(element) {
  const white = { r: 255, g: 255, b: 255, a: 1 };
  const compositeOver = (backdrop, color) => vaBlendOver(color, backdrop);
  const stack = [];
  let node = element;
  while (node !== null && node !== document.documentElement) {
    if (typeof node.namespaceURI === 'string' && node.namespaceURI.includes('svg')) {
      if (node.tagName === 'g') {
        const rect = node.querySelector('rect');
        if (rect !== null) {
          const fill = vaParseColor(getComputedStyle(rect).fill);
          if (fill !== null && fill.a > 0) {
            return stack.reduceRight(compositeOver, fill);
          }
        }
      }
    } else {
      const background = vaParseColor(getComputedStyle(node).backgroundColor);
      if (background !== null && background.a > 0) {
        stack.push(background);
        if (background.a >= 1) {
          break;
        }
      }
    }
    node = node.parentElement;
  }
  return stack.reduceRight(compositeOver, white);
}
`;

function runAccessibilityAuditInPage() {
  const candidates = [];
  const interactive = Array.from(
    document.querySelectorAll(VA_INTERACTIVE_SELECTOR),
  );
  for (const element of interactive) {
    if (!vaIsRendered(element)) {
      continue;
    }
    if ('disabled' in element && element.disabled === true) {
      continue;
    }
    if (
      element.getAttribute('tabindex') === '-1' &&
      !VA_INTERACTIVE_TAGS.has(element.tagName.toLowerCase()) &&
      !VA_INTERACTIVE_ROLES.has(element.getAttribute('role') ?? '')
    ) {
      continue;
    }
    const index = String(candidates.length);
    element.setAttribute('data-va-a11y-index', index);
    candidates.push({
      index,
      tag: element.tagName.toLowerCase(),
      role: element.getAttribute('role'),
      label: element.getAttribute('aria-label'),
      text: (element.textContent ?? '').trim().slice(0, 60),
    });
  }
  const unfocused = {};
  for (const candidate of candidates) {
    const element = document.querySelector(
      `[data-va-a11y-index="${candidate.index}"]`,
    );
    unfocused[candidate.index] = vaSnapshotFocusStyles(element);
  }
  window.__vaAudit = {
    candidates,
    unfocused,
    reached: [],
    focusChanged: {},
    focusChecked: new Set(),
  };
  return candidates;
}

function recordTabStop() {
  const state = window.__vaAudit;
  const element = document.activeElement;
  const key =
    element instanceof Element
      ? element.getAttribute('data-va-a11y-index')
      : null;
  if (key === null) {
    return { key: null };
  }
  if (!state.reached.includes(key)) {
    state.reached.push(key);
  }
  if (!state.focusChecked.has(key)) {
    state.focusChecked.add(key);
    state.focusChanged[key] =
      vaSnapshotFocusStyles(element) !== state.unfocused[key];
  }
  return { key };
}

function activeCompositeKind() {
  const element = document.activeElement;
  if (!(element instanceof Element)) {
    return null;
  }
  if (element.getAttribute('role') === 'tab') {
    return 'tab';
  }
  if (element instanceof HTMLInputElement && element.type === 'radio') {
    return 'radio';
  }
  return null;
}

function collectTraversalResult() {
  const state = window.__vaAudit;
  return {
    candidates: state.candidates,
    reached: state.reached,
    focusChanged: state.focusChanged,
  };
}

function collectHeadings() {
  const headings = Array.from(
    document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'),
  ).filter(vaIsRendered);
  return headings.map((element) => {
    const implicit = element.tagName.match(/^H([1-6])$/u);
    const level = implicit
      ? Number(implicit[1])
      : Number.parseInt(element.getAttribute('aria-level') ?? '2', 10);
    return {
      level: Number.isFinite(level) ? level : 2,
      text: (element.textContent ?? '').trim().slice(0, 80),
    };
  });
}

function collectAriaViolations() {
  const violations = [];
  const described = (element) => {
    const label = (element.getAttribute('aria-label') ?? '').trim();
    if (label !== '') {
      return true;
    }
    const labelledBy = (element.getAttribute('aria-labelledby') ?? '').trim();
    if (labelledBy !== '') {
      return labelledBy
        .split(/\s+/u)
        .some(
          (id) =>
            (document.getElementById(id)?.textContent ?? '').trim() !== '',
        );
    }
    return (element.textContent ?? '').trim() !== '';
  };
  for (const element of Array.from(document.querySelectorAll('body *'))) {
    if (element.closest('[aria-hidden="true"]') !== null) {
      if (
        element.getAttribute('aria-hidden') === 'true' &&
        element.getClientRects().length > 0 &&
        element.querySelector(VA_INTERACTIVE_SELECTOR) !== null
      ) {
        violations.push({
          check: 'aria-hidden contains focusable content',
          target: vaDescribe(element),
        });
      }
      continue;
    }
    if (!vaIsRendered(element)) {
      continue;
    }
    const role = element.getAttribute('role');
    if (role !== null && !VA_KNOWN_ROLES.has(role)) {
      violations.push({
        check: 'unknown role',
        target: vaDescribe(element),
        detail: role,
      });
    }
    if (role !== null && VA_NAMED_ROLES.has(role) && !described(element)) {
      violations.push({
        check: 'role without accessible name',
        target: vaDescribe(element),
        detail: role,
      });
    }
    const tabIndex = Number.parseInt(
      element.getAttribute('tabindex') ?? '',
      10,
    );
    if (Number.isFinite(tabIndex) && tabIndex > 0) {
      violations.push({
        check: 'positive tabindex',
        target: vaDescribe(element),
        detail: String(tabIndex),
      });
    }
    const labelledByTarget = element.getAttribute('aria-labelledby');
    if (labelledByTarget !== null) {
      const missing = labelledByTarget
        .split(/\s+/u)
        .filter((id) => id !== '' && document.getElementById(id) === null);
      if (missing.length > 0) {
        violations.push({
          check: 'aria-labelledby points to missing ids',
          target: vaDescribe(element),
          detail: missing.join(' '),
        });
      }
    }
    const describedByTarget = element.getAttribute('aria-describedby');
    if (describedByTarget !== null) {
      const missing = describedByTarget
        .split(/\s+/u)
        .filter((id) => id !== '' && document.getElementById(id) === null);
      if (missing.length > 0) {
        violations.push({
          check: 'aria-describedby points to missing ids',
          target: vaDescribe(element),
          detail: missing.join(' '),
        });
      }
    }
    const cursor = getComputedStyle(element).cursor;
    const semanticAncestor = element.closest(
      '[role], [tabindex], [contenteditable], a, button, input, select, textarea, summary, label, details',
    );
    if (cursor === 'pointer' && semanticAncestor === null) {
      violations.push({
        check: 'clickable element without role or button semantics',
        target: vaDescribe(element),
      });
    }
    const isImage =
      element.tagName === 'IMG' ||
      role === 'img' ||
      (element.tagName === 'image' &&
        typeof element.namespaceURI === 'string' &&
        element.namespaceURI.includes('svg'));
    if (
      isImage &&
      (element.getAttribute('alt') ??
        element.getAttribute('aria-label') ??
        element.getAttribute('title')) === null
    ) {
      violations.push({
        check: 'image without accessible name',
        target: vaDescribe(element),
      });
    }
  }
  return violations;
}

function collectContrastViolations() {
  const violations = [];
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'TITLE']);
  for (const element of Array.from(document.querySelectorAll('body *'))) {
    if (skip.has(element.tagName.toUpperCase()) || !vaIsRendered(element)) {
      continue;
    }
    const directText = Array.from(element.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .trim();
    if (directText.replace(/\s+/gu, '').length < 2) {
      continue;
    }
    const style = getComputedStyle(element);
    const isSvgText =
      typeof element.namespaceURI === 'string' &&
      element.namespaceURI.includes('svg') &&
      element.tagName === 'text';
    const foregroundRaw = vaParseColor(isSvgText ? style.fill : style.color);
    if (foregroundRaw === null) {
      continue;
    }
    const background = vaEffectiveBackground(element);
    const foreground =
      foregroundRaw.a < 1
        ? vaBlendOver(foregroundRaw, background)
        : foregroundRaw;
    const ratio = vaContrastRatio(foreground, background);
    const fontSize = Number.parseFloat(style.fontSize);
    const bold = Number.parseInt(style.fontWeight, 10) >= 700;
    const largeText = fontSize >= 24 || (fontSize >= 18.66 && bold);
    const required = largeText ? 3 : 4.5;
    if (ratio + 1e-6 < required) {
      violations.push({
        check: 'contrast below WCAG AA',
        target: vaDescribe(element),
        detail: `ratio ${ratio.toFixed(2)} < ${required} for "${directText.slice(0, 40)}"`,
      });
    }
  }
  return violations;
}

export async function auditArtifactAccessibility(browser, artifactPath) {
  const { context, page, externalRequests, scriptErrors } =
    await openArtifactPage(browser, artifactPath);
  try {
    const artifactType = await page.evaluate(() => {
      const element = document.getElementById('va-metadata');
      if (element === null) {
        return null;
      }
      try {
        return JSON.parse(element.textContent).artifact_type ?? null;
      } catch {
        return null;
      }
    });

    await page.evaluate(`${AUDIT_HELPERS}
      (${runAccessibilityAuditInPage.toString()})();`);
    const candidateCount = await page.evaluate(
      () => window.__vaAudit.candidates.length,
    );
    let firstReachedKey = null;
    const maxPresses = candidateCount === 0 ? 0 : candidateCount * 4 + 24;
    let presses = 0;
    while (presses < maxPresses) {
      await page.keyboard.press('Tab');
      presses += 1;
      const stop = await page.evaluate(`(${recordTabStop.toString()})()`);
      if (stop.key === null) {
        continue;
      }
      if (firstReachedKey === null) {
        firstReachedKey = stop.key;
      } else if (stop.key === firstReachedKey) {
        break;
      }
      const compositeKind = await page.evaluate(
        `(${activeCompositeKind.toString()})()`,
      );
      if (compositeKind === null) {
        continue;
      }
      const visited = new Set([stop.key]);
      for (let step = 0; step < candidateCount + 8; step += 1) {
        await page.keyboard.press(
          compositeKind === 'tab' ? 'ArrowRight' : 'ArrowDown',
        );
        const groupStop = await page.evaluate(
          `(${recordTabStop.toString()})()`,
        );
        if (groupStop.key === null || visited.has(groupStop.key)) {
          break;
        }
        visited.add(groupStop.key);
      }
    }
    const traversal = await page.evaluate(
      `(${collectTraversalResult.toString()})()`,
    );
    const headings = await page.evaluate(`${AUDIT_HELPERS}
      (${collectHeadings.toString()})();`);
    const ariaViolations = await page.evaluate(`${AUDIT_HELPERS}
      (${collectAriaViolations.toString()})();`);
    const contrastViolations = await page.evaluate(`${AUDIT_HELPERS}
      (${collectContrastViolations.toString()})();`);

    const violations = [];
    const advisories = [];
    const unreachable = traversal.candidates.filter(
      (candidate) => !traversal.reached.includes(candidate.index),
    );
    for (const candidate of unreachable) {
      violations.push({
        severity: 'error',
        check: 'keyboard reachability',
        message: `interactive control is not reachable by Tab traversal (${candidate.tag}${candidate.label === null ? '' : ` aria-label="${candidate.label}"`}${candidate.text === '' ? '' : ` "${candidate.text}"`})`,
      });
    }
    for (const candidate of traversal.candidates) {
      if (traversal.focusChanged[candidate.index] === false) {
        violations.push({
          severity: 'error',
          check: 'focus visibility',
          message: `focus produces no computed style change on ${candidate.tag}${candidate.label === null ? '' : ` aria-label="${candidate.label}"`}${candidate.text === '' ? '' : ` "${candidate.text}"`}`,
        });
      }
    }
    const h1Count = headings.filter((heading) => heading.level === 1).length;
    if (h1Count > 1) {
      violations.push({
        severity: 'error',
        check: 'heading structure',
        message: `document has ${h1Count} h1 elements`,
      });
    }
    let previousLevel = 0;
    for (const heading of headings) {
      if (previousLevel >= 1 && heading.level > previousLevel + 1) {
        violations.push({
          severity: 'error',
          check: 'heading structure',
          message: `heading level jumps from h${previousLevel} to h${heading.level} ("${heading.text}")`,
        });
      }
      previousLevel = heading.level;
    }
    const requireH1 =
      artifactType !== null && REQUIRE_H1_ARTIFACT_TYPES.has(artifactType);
    if (h1Count === 0) {
      const entry = {
        check: 'heading structure',
        message:
          artifactType === null
            ? 'document has no h1 element and embeds no artifact metadata'
            : `artifact type "${artifactType}" has no h1 element`,
      };
      if (requireH1) {
        violations.push({ severity: 'error', ...entry });
      } else {
        advisories.push({
          ...entry,
          severity: 'advisory',
          message: `${entry.message} (interactive graph view; add "${artifactType ?? '<unknown>'}" to REQUIRE_H1_ARTIFACT_TYPES if this type becomes document-like)`,
        });
      }
    }
    for (const violation of ariaViolations) {
      violations.push({
        severity: 'error',
        check: 'aria semantics',
        message: `${violation.check} on ${violation.target}${violation.detail === undefined ? '' : ` (${violation.detail})`}`,
      });
    }
    for (const violation of contrastViolations) {
      violations.push({
        severity: 'error',
        check: 'color contrast',
        message: `${violation.check}: ${violation.detail} on ${violation.target}`,
      });
    }
    if (scriptErrors.length > 0) {
      violations.push({
        severity: 'error',
        check: 'runtime',
        message: `script errors during audit: ${scriptErrors.join(' | ')}`,
      });
    }
    if (externalRequests.length > 0) {
      violations.push({
        severity: 'error',
        check: 'network isolation',
        message: `external requests during audit: ${externalRequests.join(' | ')}`,
      });
    }

    return {
      artifactPath: resolve(artifactPath),
      artifactType,
      browserVersion: browser.version(),
      checks: {
        keyboardReachability: {
          candidates: traversal.candidates.length,
          reached: traversal.reached.length,
          unreachable: unreachable.map((candidate) => candidate.index),
        },
        focusVisibility: {
          checked: Object.keys(traversal.focusChanged).length,
          invisible: Object.entries(traversal.focusChanged)
            .filter(([, changed]) => changed === false)
            .map(([index]) => index),
        },
        headings: {
          count: headings.length,
          h1Count,
          levels: headings.map((heading) => heading.level),
          requireH1,
        },
        aria: { violations: ariaViolations.length },
        contrast: { violations: contrastViolations.length },
      },
      violations,
      advisories,
    };
  } finally {
    await context.close();
  }
}

function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function snapshotManifestPath(goldenPath) {
  return goldenPath.replace(/\.png$/u, '.json');
}

function parsePositiveNumber(value, label) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    console.error(`invalid --${label}: ${value}`);
    process.exit(2);
  }
  return parsed;
}

async function runScreenshotCommand(artifactPath, values) {
  const artifact = resolve(artifactPath);
  if (!existsSync(artifact)) {
    console.error(`screenshot: artifact not found: ${artifact}`);
    process.exit(2);
  }
  const caseName = values.case ?? basename(artifact, '.html');
  const snapshotsDir = resolve(
    values['snapshots-dir'] ?? DEFAULT_SNAPSHOTS_DIR,
  );
  const goldenPath = values.golden ?? join(snapshotsDir, `${caseName}.png`);
  const tolerance = {
    channelTolerance:
      values['channel-tolerance'] === undefined
        ? DEFAULT_CHANNEL_TOLERANCE
        : parsePositiveNumber(values['channel-tolerance'], 'channel-tolerance'),
    maxDiffRatio:
      values['max-diff-ratio'] === undefined
        ? DEFAULT_MAX_DIFF_RATIO
        : parsePositiveNumber(values['max-diff-ratio'], 'max-diff-ratio'),
  };
  const browser = await launchDeterministicBrowser();
  let capture;
  try {
    capture = await captureArtifactScreenshot(browser, artifact, {
      fullPage: values['full-page'] === true,
    });
  } finally {
    await browser.close();
  }
  let exitCode = 0;
  if (capture.scriptErrors.length > 0) {
    console.error(
      `screenshot: script errors: ${capture.scriptErrors.join(' | ')}`,
    );
    exitCode = 1;
  }
  if (capture.externalRequests.length > 0) {
    console.error(
      `screenshot: unexpected external requests: ${capture.externalRequests.join(' | ')}`,
    );
    exitCode = 1;
  }
  const dimensions = decodePng(capture.png);
  const manifest = {
    case: caseName,
    artifact,
    viewport: { ...VIEWPORT, deviceScaleFactor: DEVICE_SCALE_FACTOR },
    fullPage: values['full-page'] === true,
    png: {
      bytes: capture.png.length,
      sha256: sha256Hex(capture.png),
      width: dimensions.width,
      height: dimensions.height,
    },
    browser: { chromium: capture.browserVersion },
    tolerance,
  };
  if (values.update === true || !existsSync(goldenPath)) {
    if (values.update !== true) {
      console.error(
        `screenshot: golden missing at ${goldenPath}; rerun with --update to write it`,
      );
      process.exit(2);
    }
    mkdirSync(dirname(goldenPath), { recursive: true });
    writeFileSync(goldenPath, capture.png);
    writeFileSync(
      snapshotManifestPath(goldenPath),
      `${JSON.stringify(manifest, null, 2)}\n`,
    );
    if (values.json === true) {
      console.log(JSON.stringify({ action: 'written', goldenPath, manifest }));
    } else {
      console.log(`wrote golden ${goldenPath} (${capture.png.length} bytes)`);
    }
    return exitCode;
  }
  const goldenBuffer = readFileSync(goldenPath);
  const comparison = comparePngs(goldenBuffer, capture.png, tolerance);
  const result = {
    action: 'compared',
    goldenPath,
    goldenSha256: sha256Hex(goldenBuffer),
    actualSha256: manifest.png.sha256,
    ...comparison,
    externalRequests: capture.externalRequests,
    scriptErrors: capture.scriptErrors,
  };
  if (values.json === true) {
    console.log(JSON.stringify(result));
  } else if (comparison.pass) {
    console.log(
      `PASS ${caseName}: matches golden (${comparison.totalPixels} pixels, max channel delta ${comparison.maxChannelDelta})`,
    );
  } else {
    console.error(
      comparison.reason === 'dimension-mismatch'
        ? `FAIL ${caseName}: golden is ${comparison.golden.width}x${comparison.golden.height} but actual capture is ${comparison.actual.width}x${comparison.actual.height}`
        : `FAIL ${caseName}: ${comparison.diffPixels} of ${comparison.totalPixels} pixels exceed tolerance (ratio ${comparison.diffRatio.toFixed(6)} > ${tolerance.maxDiffRatio}, bounds ${JSON.stringify(comparison.diffBounds)}, max channel delta ${comparison.maxChannelDelta})`,
    );
  }
  if (!comparison.pass) {
    exitCode = 1;
  }
  return exitCode;
}

async function runAccessibilityCommand(artifactPath, values) {
  const artifact = resolve(artifactPath);
  if (!existsSync(artifact)) {
    console.error(`a11y: artifact not found: ${artifact}`);
    process.exit(2);
  }
  const browser = await launchDeterministicBrowser();
  let report;
  try {
    report = await auditArtifactAccessibility(browser, artifact);
  } finally {
    await browser.close();
  }
  if (values.json === true) {
    console.log(JSON.stringify(report));
  } else {
    const checks = report.checks;
    console.log(
      `a11y ${basename(artifact)} (type: ${report.artifactType ?? 'unknown'}, chromium ${report.browserVersion})`,
    );
    console.log(
      `  keyboard reachability: ${checks.keyboardReachability.reached}/${checks.keyboardReachability.candidates} interactive controls reached`,
    );
    console.log(
      `  focus visibility: ${checks.focusVisibility.checked} controls checked`,
    );
    console.log(
      `  headings: ${checks.headings.count} rendered, ${checks.headings.h1Count} h1 (requireH1: ${checks.headings.requireH1})`,
    );
    console.log(
      `  aria: ${checks.aria.violations} misuse findings, contrast: ${checks.contrast.violations} violations`,
    );
    for (const advisory of report.advisories) {
      console.warn(`  advisory: [${advisory.check}] ${advisory.message}`);
    }
    for (const violation of report.violations) {
      console.error(`  violation: [${violation.check}] ${violation.message}`);
    }
    console.log(
      `  ${report.violations.length} violations, ${report.advisories.length} advisories`,
    );
  }
  if (report.violations.length > 0) {
    return 1;
  }
  return 0;
}

function printUsage() {
  console.log(
    [
      'Usage:',
      '  visual-regression.mjs screenshot <artifact.html> [--case <name>] [--snapshots-dir <dir>] [--golden <path.png>]',
      '      [--update] [--full-page] [--channel-tolerance <n>] [--max-diff-ratio <ratio>] [--json]',
      '  visual-regression.mjs a11y <artifact.html> [--json]',
      '',
      'screenshot compares a fresh capture against tests/.snapshots/<case>.png by default;',
      '--update rewrites the golden and its <case>.json manifest.',
    ].join('\n'),
  );
}

async function main(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      case: { type: 'string' },
      golden: { type: 'string' },
      'snapshots-dir': { type: 'string' },
      update: { type: 'boolean', default: false },
      'full-page': { type: 'boolean', default: false },
      'channel-tolerance': { type: 'string' },
      'max-diff-ratio': { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  const [command, artifactPath] = positionals;
  if (values.help === true || command === undefined) {
    printUsage();
    process.exit(values.help === true ? 0 : 2);
  }
  if (command === 'screenshot') {
    if (artifactPath === undefined) {
      console.error('screenshot requires an artifact path');
      process.exit(2);
    }
    return runScreenshotCommand(artifactPath, values);
  }
  if (command === 'a11y') {
    if (artifactPath === undefined) {
      console.error('a11y requires an artifact path');
      process.exit(2);
    }
    return runAccessibilityCommand(artifactPath, values);
  }
  console.error(`unknown command: ${command} (expected: screenshot, a11y)`);
  process.exit(2);
}

if (
  process.argv[1] !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const exitCode = await main(process.argv.slice(2));
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}
