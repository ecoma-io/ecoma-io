/**
 * Toán học WCAG 2.1/2.2 cho tương phản màu: parse chuỗi màu CSS trả về từ
 * `getComputedStyle` (Chromium giữ nguyên dạng `oklch()`) rồi tính relative
 * luminance và contrast ratio trên sRGB tuyến tính. Thuần túy, không DOM,
 * nên unit test được ở môi trường node; story ContrastMatrix cùng lib import
 * trực tiếp (module nội bộ), primitives ngoài import qua export công khai
 * của Foundation (không nhân bản giá trị token vào test).
 *
 * Alpha: `parseCssColor` trả về đúng alpha của màu (không bỏ qua). Màu bán
 * trong suốt KHÔNG được đưa thẳng vào `contrastRatio`, vì WCAG quy định tương
 * phản tính trên màu ĐÃ composite với nền thực tế, nên caller phải gọi
 * `compositeOver` trước; `contrastRatio` ném lỗi khi nhận màu translucent
 * thay vì âm thầm coi nó đặc.
 */

/** Màu sRGB gamma-encoded, từng kênh trong khoảng [0, 1]. */
export interface RgbColor {
  r: number;
  g: number;
  b: number;
  /**
   * Alpha trong khoảng [0, 1]; 1 là đặc. Không mặc định: caller parse được
   * giá trị nào thì giữ nguyên giá trị đó, tránh âm thầm "làm đặc" màu.
   */
  alpha: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

// Guard chung các nhánh parse: NaN lẫn Infinity (ví dụ '1e400') đều là màu
// không hợp lệ, nên reject thay vì trả object NaN xuyên suốt về contrastRatio.
const allFinite = (...values: number[]) => values.every(Number.isFinite);

// Ma trận OKLab → sRGB tuyến tính (Björn Ottosson); LMS đã là tuyến tính nên
// chuyển thẳng, không qua gamma encode/decode.
const oklabToLinearSrgb = (L: number, a: number, b: number): RgbColor => {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.291485548 * b;
  const l3 = l * l * l;
  const m3 = m * m * m;
  const s3 = s * s * s;
  return {
    r: clamp01(4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3),
    g: clamp01(-1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3),
    b: clamp01(-0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3),
    alpha: 1,
  };
};

const linearToGamma = (c: number) =>
  c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;

const gammaToLinear = (c: number) =>
  c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);

/**
 * Kênh số-thập-phân: số, phần trăm (quy về [0, 1]) hoặc `none` (= 0 theo
 * CSS Color 4). Trả về NaN khi không parse được; caller quyết định reject.
 * @param raw - Chuỗi kênh thô.
 * @param percentScale - `true` cho phép phần trăm (chia 100); `false` để
 * REJECT `%` (kênh không có cú pháp phần trăm trong spec, nên reject tường
 * minh thay vì `parseFloat('50%')` âm thầm ra 50).
 * @returns Giá trị kênh, hoặc NaN khi không parse được.
 */
const component = (raw: string, percentScale: boolean): number => {
  if (raw === 'none') return 0;
  if (raw.endsWith('%')) {
    if (!percentScale) return Number.NaN;
    return parseFloat(raw) / 100;
  }
  return parseFloat(raw);
};

/**
 * Parse alpha sau dấu `/`: số, phần trăm hoặc `none`; mặc định 1 khi vắng.
 * @returns Alpha trong khoảng [0, 1], hoặc NaN khi không parse được.
 */
const parseAlpha = (raw: string | undefined): number => {
  if (raw === undefined || raw === '') return 1;
  const value = component(raw, true);
  return Number.isNaN(value) ? Number.NaN : clamp01(value);
};

/**
 * Hue theo CSS Color 4: `<number>` (đơn vị mặc định deg) hoặc `<angle>`
 * (deg/grad/rad/turn, quy về độ); `%` và rác khác → NaN để caller reject.
 * @returns Góc tính bằng độ, hoặc NaN khi không parse được.
 */
const hueAngle = (raw: string): number => {
  if (raw === 'none') return 0;
  const match = raw.match(/^(-?\d*\.?\d+(?:e[+-]?\d+)?)(deg|grad|rad|turn)?$/);
  if (!match) return Number.NaN;
  const value = parseFloat(match[1] ?? '');
  if (Number.isNaN(value)) return Number.NaN;
  switch (match[2]) {
    case 'grad':
      return value * 0.9;
    case 'rad':
      return (value * 180) / Math.PI;
    case 'turn':
      return value * 360;
    // `deg` hoặc số trần (đơn vị mặc định của `<angle>`/`<number>`);
    // `match[2]` có type `string | undefined` nên default vẫn cần cho TS
    // (exhaustiveness của rule lint thì case tường minh mới đủ).
    case 'deg':
    case undefined:
      return value;
    default:
      return value;
  }
};

/**
 * Tách phần thân của `rgb(...)`/`oklch(...)` thành các kênh + alpha: mọi thứ
 * sau dấu `/` là alpha, phần trước là các kênh.
 * @returns Các kênh tách riêng kèm alpha đã parse.
 */
const splitComponents = (
  value: string,
): { channels: string[]; alpha: number } => {
  const open = value.indexOf('(');
  const body = open >= 0 ? value.slice(open + 1) : '';
  const closed = body.endsWith(')') ? body.slice(0, -1) : body;
  const slash = closed.indexOf('/');
  const head = (slash >= 0 ? closed.slice(0, slash) : closed).trim();
  const alpha = parseAlpha((slash >= 0 ? closed.slice(slash + 1) : '').trim());
  return {
    channels: head.split(/[\s,]+/).filter(Boolean),
    alpha,
  };
};

const hexChannel = (digits: string) => parseInt(digits, 16) / 255;

/**
 * Parse chuỗi màu CSS (định dạng `getComputedStyle` trả về trong Chromium,
 * hoặc chuỗi viết tay của caller).
 * @param css - Chuỗi màu CSS.
 * @returns sRGB gamma-encoded kèm alpha, hoặc `null` với màu không parse
 * được (ví dụ `transparent`, tên màu hệ thống, gamut không hỗ trợ), để caller
 * quyết định xử lý; không bao giờ trả về giá trị "trông giống như màu".
 */
export function parseCssColor(css: string): RgbColor | null {
  const value = css.trim().toLowerCase();
  if (value.startsWith('#')) {
    const hex = value.slice(1);
    if (
      hex.length !== 3 &&
      hex.length !== 4 &&
      hex.length !== 6 &&
      hex.length !== 8
    ) {
      return null;
    }
    const size = hex.length <= 4 ? 1 : 2;
    const channels = [0, 1, 2].map((index) => {
      const digits = hex.slice(index * size, index * size + size);
      return hexChannel(size === 1 ? digits + digits : digits);
    });
    const alphaDigits =
      hex.length === 4
        ? hex.slice(3, 4)
        : hex.length === 8
          ? hex.slice(6, 8)
          : null;
    // Hex 3/4/6/8 chữ số luôn đủ 3 kênh, nên destructure với default thay cho
    // non-null assertion.
    const [r = 0, g = 0, b = 0] = channels;
    return {
      r,
      g,
      b,
      alpha:
        alphaDigits === null
          ? 1
          : hexChannel(size === 1 ? alphaDigits + alphaDigits : alphaDigits),
    };
  }
  if (
    !value.startsWith('oklch(') &&
    !value.startsWith('oklab(') &&
    !value.startsWith('rgb(') &&
    !value.startsWith('rgba(') &&
    !value.startsWith('color(')
  ) {
    return null;
  }
  if (value.startsWith('oklch(')) {
    const { channels, alpha } = splitComponents(value);
    const [L, C, hue] = channels;
    // Lightness cho `%` (100% = 1); chroma cũng cho `%` (100% = 0.4 theo
    // CSS Color 4, scale riêng, không dùng /100 của component); hue là
    // <number>|<angle> (deg/grad/rad/turn) qua hueAngle, không có `%`.
    const lightness = component(L ?? '', true);
    const rawChroma = component(C ?? '', true);
    const chroma = C?.endsWith('%') ? rawChroma * 0.4 : rawChroma;
    const h = hueAngle(hue ?? '');
    if (!allFinite(lightness, chroma, alpha, h)) return null;
    // oklch chroma 0: hue rác nhưng nhân với 0 nên vô hại.
    const rad = ((h % 360) * Math.PI) / 180;
    const color = oklabToLinearSrgb(
      lightness,
      chroma * Math.cos(rad),
      chroma * Math.sin(rad),
    );
    // oklabToLinearSrgb trả về sRGB TUYẾN TÍNH, nên chuẩn hóa về gamma-encoded
    // như mọi nhánh parse khác, vì relativeLuminance nhận gamma-encoded.
    return { ...toGamma(color), alpha };
  }
  if (value.startsWith('oklab(')) {
    const { channels, alpha } = splitComponents(value);
    const [L, a, b] = channels;
    // Cả L và a/b đều có `%` trong spec (100% = 1).
    const lightness = component(L ?? '', true);
    const A = component(a ?? '', true);
    const B = component(b ?? '', true);
    if (!allFinite(lightness, A, B, alpha)) return null;
    return { ...toGamma(oklabToLinearSrgb(lightness, A, B)), alpha };
  }
  if (value.startsWith('color(')) {
    // Chỉ hỗ trợ gamut srgb (giá trị theo transfer function sRGB).
    const { channels, alpha } = splitComponents(value);
    const [space, r, g, b] = channels;
    if (space !== 'srgb') return null;
    const R = component(r ?? '', true);
    const G = component(g ?? '', true);
    const B = component(b ?? '', true);
    if (!allFinite(R, G, B, alpha)) return null;
    return { r: clamp01(R), g: clamp01(G), b: clamp01(B), alpha };
  }
  const { channels, alpha: slashAlpha } = splitComponents(value);
  // rgb()/rgba(): 0-255 hoặc phần trăm, chuẩn hóa về [0, 1] gamma-encoded.
  const channel = (raw: string) => {
    // Kênh nhận số thường lẫn `%`; chia % cho 100, số thường cho /255.
    const c = component(raw, true);
    return Number.isNaN(c)
      ? Number.NaN
      : clamp01(raw.endsWith('%') ? c : c / 255);
  };
  // Cú pháp legacy `rgba(255, 0, 0, 0.5)`: alpha ở kênh thứ 4 sau dấu phẩy,
  // không có `/`; `<alpha-value> = <number> | <percentage>` cho cả hai cú pháp.
  const [r, g, b, legacyAlpha] = channels;
  const R = channel(r ?? '');
  const G = channel(g ?? '');
  const B = channel(b ?? '');
  const alpha =
    legacyAlpha === undefined
      ? slashAlpha
      : clamp01(component(legacyAlpha, true));
  if (!allFinite(R, G, B, alpha)) return null;
  return { r: R, g: G, b: B, alpha };
}

const toGamma = (linear: RgbColor): RgbColor => ({
  r: clamp01(linearToGamma(linear.r)),
  g: clamp01(linearToGamma(linear.g)),
  b: clamp01(linearToGamma(linear.b)),
  alpha: linear.alpha,
});

/**
 * Composite nguồn LÊN NỀN theo phép "source over" của CSS compositing,
 * bắt buộc trước khi tính contrast cho màu bán trong suốt, vì WCAG contrast
 * là tương phản của màu ĐÃ hiển thị trên nền thực tế của nó.
 * @param source - Màu (có thể translucent) nằm trên.
 * @param backdrop - Nền nằm dưới.
 * @returns Màu đã composite; alpha kết quả = a₁ + a₂·(1 − a₁), nên vẫn có
 * thể translucent nếu nền cũng translucent, nên composite đủ lớp tới nền đặc
 * trước khi đưa vào `contrastRatio`.
 */
export function compositeOver(source: RgbColor, backdrop: RgbColor): RgbColor {
  const outAlpha = source.alpha + backdrop.alpha * (1 - source.alpha);
  const blend = (fg: number, bg: number) =>
    outAlpha === 0
      ? 0
      : (fg * source.alpha + bg * backdrop.alpha * (1 - source.alpha)) /
        outAlpha;
  return {
    r: blend(source.r, backdrop.r),
    g: blend(source.g, backdrop.g),
    b: blend(source.b, backdrop.b),
    alpha: outAlpha,
  };
}

/**
 * Relative luminance theo WCAG (từ sRGB gamma-encoded sang tuyến tính).
 * @param color - Màu sRGB gamma-encoded.
 * @returns Giá trị luminance trong khoảng [0, 1].
 */
export function relativeLuminance(color: RgbColor): number {
  return (
    0.2126 * gammaToLinear(color.r) +
    0.7152 * gammaToLinear(color.g) +
    0.0722 * gammaToLinear(color.b)
  );
}

/**
 * Contrast ratio WCAG giữa hai màu, độ chính xác FULL float, KHÔNG làm tròn
 * trước khi so ngưỡng (4.4986 phải là "dưới 4.5", không phải 4.5). Khi cần
 * hiển thị, caller tự format (ví dụ `toFixed(2)`).
 * @param a - Màu thứ nhất (sRGB gamma-encoded, ĐẶC).
 * @param b - Màu thứ hai (sRGB gamma-encoded, ĐẶT).
 * @returns Tỉ lệ tương phản trong khoảng [1, 21], không làm tròn.
 * @throws Khi một trong hai màu translucent, hãy composite qua `compositeOver`
 * với nền thực tế trước; so ngưỡng trên màu chưa composite là con số misleading.
 */
export function contrastRatio(a: RgbColor, b: RgbColor): number {
  if (a.alpha < 1 || b.alpha < 1) {
    throw new Error(
      'contrastRatio requires opaque colors: composite translucent colors over their actual backdrop with compositeOver() first',
    );
  }
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [lighter, darker] = la >= lb ? [la, lb] : [lb, la];
  return (lighter + 0.05) / (darker + 0.05);
}
