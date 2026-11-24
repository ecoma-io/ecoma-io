import {
  compositeOver,
  contrastRatio,
  parseCssColor,
  relativeLuminance,
  type RgbColor,
} from './contrast';

// Fixture của test là giá trị toán học WCAG (vector tham chiếu độc lập, tính
// bằng implementation riêng theo công thức WCAG + ma trận Ottosson), không
// phải giá trị token trong tokens.css, để tokens.css không được nhân bản vào
// assertion nào (xem docs/accessibility.md).

const WHITE: RgbColor = { r: 1, g: 1, b: 1, alpha: 1 };
const BLACK: RgbColor = { r: 0, g: 0, b: 0, alpha: 1 };

// Parse fixture: ném lỗi thay vì non-null assertion (eslint cấm `!`).
const color = (css: string): RgbColor => {
  const parsed = parseCssColor(css);
  if (!parsed) {
    throw new Error(`unparseable test fixture: ${css}`);
  }
  return parsed;
};

describe('contrastRatio (WCAG math)', () => {
  it('gives 21:1 for white on black', () => {
    expect(contrastRatio(WHITE, BLACK)).toBe(21);
  });

  it('gives 1:1 for identical colors', () => {
    expect(contrastRatio(WHITE, WHITE)).toBe(1);
  });

  it('matches the independent reference vector #767676 on white to full precision', () => {
    // 4.542225…; assert 5 chữ số thập phân chứng minh KHÔNG làm tròn 2 chữ
    // số: giá trị làm tròn (4.54) sẽ fail matcher precision này.
    expect(contrastRatio(color('#767676'), WHITE)).toBeCloseTo(4.542225, 5);
  });

  it('keeps boundary pairs unrounded so threshold checks decide correctly', () => {
    // Cặp kề ngưỡng 4.5:1 từ vector tham chiếu; #777777 phải NỞI khỏi 4.5.
    // Ratio làm tròn 2 chữ số của 4.478089 là 4.48 (vẫn dưới), nên assert
    // chính xác giá trị chưa tròn, không chỉ thứ nguyên.
    expect(contrastRatio(color('#777777'), WHITE)).toBeCloseTo(4.478089, 5);
    expect(contrastRatio(color('#777777'), WHITE)).toBeLessThan(4.5);
    expect(contrastRatio(color('#767676'), WHITE)).toBeGreaterThan(4.5);

    // Cặp kề ngưỡng 3:1 (non-text): #949494 trên white 3.0334698…, #959595
    // 2.995346…; hai phía của ngưỡng phải quyết định đúng.
    expect(contrastRatio(color('#949494'), WHITE)).toBeGreaterThan(3);
    expect(contrastRatio(color('#959595'), WHITE)).toBeLessThan(3);
    expect(contrastRatio(color('#949494'), WHITE)).toBeCloseTo(3.0334698, 5);
    expect(contrastRatio(color('#959595'), WHITE)).toBeCloseTo(2.995346, 5);
  });

  it('gives pure red on white about 4:1 via rgb() input', () => {
    expect(contrastRatio(color('rgb(255, 0, 0)'), WHITE)).toBeCloseTo(
      3.998477,
      3,
    );
  });

  it('parses an oklch gray correctly: L=0.5 vs L=1 is 6:1', () => {
    // 6 với sai số 1 ulp do round-trip gamma (giống nhánh oklab).
    expect(
      contrastRatio(color('oklch(0.5 0 0)'), color('oklch(1 0 0)')),
    ).toBeCloseTo(6, 10);
  });

  it('exposes alpha instead of silently treating translucent colors as opaque', () => {
    const translucent = color('oklch(0.5 0.1 200 / 0.5)');
    expect(translucent.alpha).toBe(0.5);
    expect(() => contrastRatio(translucent, WHITE)).toThrow(/opaque/i);
  });

  it('composites translucent colors over their actual backdrop', () => {
    // Vector tham chiếu: đỏ 50% trên trắng = rgb(255, 127.5, 127.5), ratio
    // 2.435426 với trắng, khác hẳn đỏ đặc trên trắng (3.998), nên so ngưỡng
    // trên màu chưa composite sẽ sai lệch nghiêm trọng.
    const red = color('rgb(255 0 0 / 0.5)');
    const overWhite = compositeOver(red, WHITE);
    expect(overWhite.alpha).toBe(1);
    expect(overWhite.r).toBeCloseTo(1, 10);
    expect(overWhite.g).toBeCloseTo(0.5, 10);
    expect(contrastRatio(overWhite, WHITE)).toBeCloseTo(2.435426, 5);
    // Nền cũng translucent: alpha kết quả = a₁ + a₂(1 − a₁) = 0.75.
    const halfWhite: RgbColor = { r: 1, g: 1, b: 1, alpha: 0.5 };
    const stacked = compositeOver(red, halfWhite);
    expect(stacked.alpha).toBeCloseTo(0.75, 10);
    expect(() => contrastRatio(stacked, WHITE)).toThrow(/opaque/i);
  });

  it('parses oklab the same way as chroma-free oklch', () => {
    const viaOklab = color('oklab(0.5 0 0)');
    const viaOklch = color('oklch(0.5 0 0)');
    // 6 với sai số 1 ulp do round-trip gamma, nên precision 10 đủ bắt lỗi logic.
    expect(contrastRatio(viaOklab, WHITE)).toBeCloseTo(6, 10);
    expect(contrastRatio(viaOklab, viaOklch)).toBe(1);
  });

  it('parses color(srgb) like rgb()', () => {
    expect(contrastRatio(color('color(srgb 1 0 0)'), WHITE)).toBe(
      contrastRatio(color('rgb(255 0 0)'), WHITE),
    );
  });

  it('returns null for unparseable colors', () => {
    expect(parseCssColor('transparent')).toBeNull();
    expect(parseCssColor('color(display-p3 1 0 0)')).toBeNull();
    expect(parseCssColor('not-a-color')).toBeNull();
    expect(parseCssColor('#12345')).toBeNull();
  });

  it('returns null for malformed function components', () => {
    // Thiếu thành phần bắt buộc (destructuring ra undefined → ?? '').
    expect(parseCssColor('oklch(0.5)')).toBeNull();
    expect(parseCssColor('rgb(255 0)')).toBeNull();
    // Kênh không phải số (parseFloat → NaN).
    expect(parseCssColor('rgb(a, b, c)')).toBeNull();
    expect(parseCssColor('color(srgb x y z)')).toBeNull();
    // Alpha không parse được cũng reject.
    expect(parseCssColor('rgb(255 0 0 / x)')).toBeNull();
  });

  it('clamps out-of-range color(srgb) channels', () => {
    expect(
      contrastRatio(color('color(srgb 2 -1 0)'), color('color(srgb 1 0 0)')),
    ).toBe(1);
  });

  it('linearizes near-black colors through the low-gamma branch', () => {
    expect(contrastRatio(color('#000'), WHITE)).toBe(21);
  });

  it('computes relative luminance within the WCAG range', () => {
    expect(relativeLuminance(WHITE)).toBeCloseTo(1, 5);
    expect(relativeLuminance(BLACK)).toBe(0);
  });
});

describe('parseCssColor syntax coverage', () => {
  it('is case- and whitespace-insensitive', () => {
    expect(
      contrastRatio(color('oklch(0.5 0 0)'), color('  OKLCH(0.5  0 0) ')),
    ).toBe(1);
  });

  it('parses rgb() percent syntax', () => {
    expect(
      contrastRatio(color('rgb(100% 0% 0%)'), color('rgb(255, 0, 0)')),
    ).toBe(1);
  });

  it('parses percentage oklch lightness as 100% = 1, not the bare number', () => {
    // `parseFloat('50%')` âm thầm ra 50, biến 'oklch(50% 0 0)' thành trắng
    // chói; 50% phải đúng bằng 0.5.
    expect(
      contrastRatio(color('oklch(50% 0 0)'), color('oklch(0.5 0 0)')),
    ).toBe(1);
    expect(contrastRatio(color('oklch(50% 0 0)'), WHITE)).toBeCloseTo(6, 10);
  });

  it('parses percentage chroma as 100% = 0.4 and rejects percentage hue', () => {
    // CSS Color 4: chroma nhận `<percentage>` (100% = 0.4), hue chỉ nhận
    // `<number>|<angle>`, nên % hue phải reject thay vì parseFloat âm thầm ra 50°.
    expect(
      contrastRatio(color('oklch(0.5 10% 200)'), color('oklch(0.5 0.04 200)')),
    ).toBe(1);
    expect(parseCssColor('oklch(0.5 0.1 50%)')).toBeNull();
  });

  it('parses hue angle units equivalently to degrees', () => {
    const deg = color('oklch(0.5 0.1 180)');
    expect(contrastRatio(color('oklch(0.5 0.1 0.5turn)'), deg)).toBe(1);
    expect(contrastRatio(color('oklch(0.5 0.1 200grad)'), deg)).toBe(1);
    // π rad ≈ 180° với sai số ulp qua round-trip gamma, nên precision 10 đủ bắt lỗi logic.
    expect(
      contrastRatio(color('oklch(0.5 0.1 3.141592653589793rad)'), deg),
    ).toBeCloseTo(1, 10);
  });

  it('parses alpha in every supported syntax', () => {
    expect(color('rgba(255, 0, 0, 0.5)').alpha).toBe(0.5);
    // `<alpha-value> = <number> | <percentage>` cho cả cú pháp legacy.
    expect(color('rgba(255, 0, 0, 50%)').alpha).toBe(0.5);
    expect(color('rgb(255 0 0 / 0.5)').alpha).toBe(0.5);
    expect(color('rgb(255 0 0 / 50%)').alpha).toBe(0.5);
    expect(color('color(srgb 1 0 0 / 0.5)').alpha).toBe(0.5);
    expect(color('oklab(0.5 0 0 / 0.25)').alpha).toBe(0.25);
    expect(color('#ff000080').alpha).toBeCloseTo(0x80 / 255, 10);
    expect(color('#f008').alpha).toBeCloseTo(8 / 15, 10);
    // Không khai alpha = đặc.
    expect(color('#ff0000').alpha).toBe(1);
    expect(color('rgb(255 0 0)').alpha).toBe(1);
  });

  it('treats the none keyword as 0 per CSS Color 4', () => {
    expect(color('rgb(none 0 0)')).toEqual(color('rgb(0 0 0)'));
    expect(contrastRatio(color('oklch(none 0 0)'), BLACK)).toBe(1);
  });

  it('rejects colors whose alpha fails to parse', () => {
    expect(parseCssColor('rgb(255 0 0 / none)')).not.toBeNull();
    expect(parseCssColor('rgb(255 0 0 / abc)')).toBeNull();
  });

  it('rejects non-finite channel values instead of returning NaN objects', () => {
    // '1e400' parse ra Infinity, giá trị này lọt qua guard Number.isNaN và làm
    // contrastRatio trả NaN về sau. oklch/oklab/color: reject ngay tại parse;
    // rgb(): CSS cho clamp kênh out-of-range nên Infinity clamp về đỏ đặc.
    expect(parseCssColor('oklch(0.5 0.1 1e400)')).toBeNull();
    expect(parseCssColor('oklab(1e400 0 0)')).toBeNull();
    expect(parseCssColor('color(srgb 1e400 0 0)')).toBeNull();
    expect(color('rgb(1e400 0 0)')).toEqual(color('rgb(255 0 0)'));
  });
});
