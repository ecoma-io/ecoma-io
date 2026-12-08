import { describe, expect, it } from 'vitest';

import { validateViEn } from '../src/validator';
import { classifyCharacters } from '../src/characters';
import { tokenize } from '../src/tokenize';
import {
  LATIN_STRONG,
  LATIN_WEAK,
  VIETNAMESE_STRONG,
  VIETNAMESE_WEAK,
} from '../../english-validator/index';

describe('validateViEn spec table', () => {
  const specTable: ReadonlyArray<readonly [string, string]> = [
    ['fix bug đăng nhập', 'ALLOW'],
    ['update hồ sơ người dùng', 'ALLOW'],
    ['cập nhật profile', 'ALLOW'],
    ['Đà Nẵng release plan', 'ALLOW'],
    ['deploy lên staging rồi chạy migration', 'ALLOW'],
    ['Ceci est une description française', 'REVIEW'],
    ['déjà réglé', 'REVIEW'],
    ["Le profil de l'utilisateur", 'BLOCK'],
    ['Actualizar perfil de usuario', 'BLOCK'],
    ['Diese Konfiguration ist erforderlich', 'BLOCK'],
    ['tidak bisa dihapus', 'BLOCK'],
    ['设置完成', 'BLOCK'],
  ];

  for (const [text, verdict] of specTable) {
    it(`returns ${verdict} for "${text}"`, () => {
      expect(validateViEn(text).verdict).toBe(verdict);
    });
  }
});

describe('validateViEn allows Vietnamese and English mixing', () => {
  it.each([
    'handle case này rồi chạy test',
    'không chạy được test trên CI',
    'review xong cho merge',
    'Ask Thanh to review this PR, thank em nhiều',
  ])('allows "%s"', (text) => {
    const result = validateViEn(text);
    expect(result.verdict).toBe('ALLOW');
    expect(result.findings).toEqual([]);
  });
});

describe('validateViEn character layer', () => {
  it('blocks non-Latin scripts inside otherwise allowed text', () => {
    const result = validateViEn('English text with настройки inside');
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]?.layer).toBe('script');
    expect(result.findings[0]?.detail).toContain('Cyrillic');
  });

  it('blocks Latin letters outside the Vietnamese and English alphabets', () => {
    expect(validateViEn('Zmiana została zapisana').verdict).toBe('BLOCK');
    expect(validateViEn('güncelleme yapıldı').verdict).toBe('BLOCK');
    expect(validateViEn('Straße update').verdict).toBe('BLOCK');
  });

  it('allows Vietnamese letters precomposed in Latin Extended-A', () => {
    expect(validateViEn('bác sĩ cũng cập nhật').verdict).toBe('ALLOW');
    expect(validateViEn('bác sĩ cũng cập nhật'.normalize('NFD')).verdict).toBe(
      'ALLOW',
    );
  });

  it('falls back to a letter finding for scripts outside the known list', () => {
    const result = validateViEn('განახლება update');
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]?.layer).toBe('letter');
  });

  it('allows shared accented letters and defers them to the token layer', () => {
    expect(validateViEn('café latte').findings).toEqual([]);
    expect(validateViEn('naïve approach').findings).toEqual([]);
    expect(validateViEn('ADR-0031 §4 — the sealed envelope…').findings).toEqual(
      [],
    );
    expect(validateViEn('fix ≈ 100 ± 2 units').findings).toEqual([]);
  });

  it('blocks invisible and bidirectional control characters (Trojan Source)', () => {
    expect(validateViEn('hidden\u{200B}zero width').verdict).toBe('BLOCK');
    expect(validateViEn('bidi \u{202E}override').verdict).toBe('BLOCK');
    const format = validateViEn('hidden\u{200B}zero width');
    expect(format.findings[0]?.layer).toBe('format');
  });

  it('allows emoji sequences including ZWJ joiners and keycaps', () => {
    expect(validateViEn('nice work \u{2764}\u{FE0F}').findings).toEqual([]);
    expect(
      validateViEn('family \u{1F468}\u{200D}\u{1F469}\u{200D}\u{1F467}')
        .findings,
    ).toEqual([]);
    expect(validateViEn('press 1\u{FE0F}\u{20E3} first').findings).toEqual([]);
  });

  it('allows NFD-decomposed Vietnamese input', () => {
    expect(validateViEn('đăng nhập'.normalize('NFD')).verdict).toBe('ALLOW');
    expect(validateViEn('Thiết kế giao diện'.normalize('NFD')).verdict).toBe(
      'ALLOW',
    );
  });

  it('blocks zero-width joiners outside emoji sequences', () => {
    for (const text of [
      'actua\u{200D}lizar',
      'nice \u{2764}\u{FE0F}\u{200D}\u{1F525} reg\u{200D}alamos',
      'aggiorna\u{200D}\u{1F600}to',
      '\u{1F468}\u{200D}text',
    ]) {
      const result = validateViEn(text);
      expect(result.verdict).toBe('BLOCK');
      expect(result.findings[0]?.layer).toBe('format');
    }
  });

  it('allows emoji ZWJ sequences with variation selectors and skin tones', () => {
    expect(
      validateViEn(
        '\u{1F468}\u{1F3FB}\u{200D}\u{1F91D}\u{200D}\u{1F468}\u{1F3FF} \u{1F469}\u{200D}\u{2764}\u{FE0F}\u{200D}\u{1F48B}\u{200D}\u{1F468} \u{1F3F3}\u{FE0F}\u{200D}\u{1F308}',
      ).findings,
    ).toEqual([]);
  });

  it('allows ZWJ chains between emoji pictographs', () => {
    expect(
      validateViEn('nice \u{2764}\u{FE0F}\u{200D}\u{1F525}').findings,
    ).toEqual([]);
  });

  it('keeps combining-joiner evasion of foreign wordlists blocked', () => {
    const result = validateViEn('aggiorna\u{034F}to');
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]).toMatchObject({
      layer: 'word',
      token: 'aggiornato',
    });
  });

  it('ignores marks glued outside word bodies', () => {
    expect(validateViEn('add ́helper ́method').verdict).toBe('ALLOW');
  });
});

describe('validateViEn blockEmoji option', () => {
  it('blocks pictographs, ZWJ joiners, variation selectors and keycaps when set', () => {
    const pictograph = validateViEn('nice work \u{2764}\u{FE0F}', {
      blockEmoji: true,
    });
    expect(pictograph.verdict).toBe('BLOCK');
    expect(pictograph.findings[0]?.layer).toBe('emoji');
    expect(pictograph.findings[0]?.token).toBe('\u{2764}');

    const joiner = validateViEn('\u{1F468}\u{200D}\u{1F469}', {
      blockEmoji: true,
    });
    expect(joiner.verdict).toBe('BLOCK');
    expect(joiner.findings.some((f) => f.token === '\u{200D}')).toBe(true);

    const keycap = validateViEn('press 1\u{FE0F}\u{20E3} first', {
      blockEmoji: true,
    });
    expect(keycap.verdict).toBe('BLOCK');
    expect(keycap.findings.some((f) => f.layer === 'emoji')).toBe(true);
  });

  it('keeps emoji allowed by default while still blocking invisible characters', () => {
    expect(validateViEn('nice work \u{2764}\u{FE0F}').verdict).toBe('ALLOW');
    expect(validateViEn('hidden\u{200B}zero width').verdict).toBe('BLOCK');
  });

  it('reports each distinct emoji character once', () => {
    const findings = classifyCharacters('\u{1F600}\u{1F600} \u{2764}', true);
    expect(findings).toHaveLength(2);
    expect(findings.every((f) => f.layer === 'emoji')).toBe(true);
  });
});

describe('validateViEn minVietnamesePercent option', () => {
  it('rejects values outside the 0-100 integer range', () => {
    expect(() => validateViEn('text', { minVietnamesePercent: 101 })).toThrow(
      RangeError,
    );
    expect(() => validateViEn('text', { minVietnamesePercent: -1 })).toThrow(
      RangeError,
    );
    expect(() => validateViEn('text', { minVietnamesePercent: 2.5 })).toThrow(
      RangeError,
    );
    expect(() =>
      validateViEn('text', { minVietnamesePercent: Number.NaN }),
    ).toThrow(RangeError);
  });

  it('does not measure the ratio by default', () => {
    expect(validateViEn('fix the bug in the parser module').verdict).toBe(
      'ALLOW',
    );
  });

  it('allows mixed text meeting the minimum at 30 percent', () => {
    const result = validateViEn(
      'xử lý lỗi đăng nhập bằng google authenticator trên môi trường staging',
      { minVietnamesePercent: 30 },
    );
    expect(result.verdict).toBe('ALLOW');
    expect(result.findings).toEqual([]);
  });

  it('blocks English-only text below the minimum at 30 percent', () => {
    const result = validateViEn('fix the bug in the parser module right now', {
      minVietnamesePercent: 30,
    });
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]).toMatchObject({ layer: 'word', language: 'vi' });
    expect(result.findings[0]?.detail).toContain('below the required 30%');
  });

  it('counts Vietnamese-exclusive letters as evidence without wordlist hits', () => {
    const result = validateViEn(
      'hiển thị danh sách người dùng trong bảng điều khiển',
      { minVietnamesePercent: 30 },
    );
    expect(result.verdict).toBe('ALLOW');
  });

  it('exempts short texts with fewer than 5 scorable words', () => {
    expect(
      validateViEn('fix bug này ngay', { minVietnamesePercent: 30 }).verdict,
    ).toBe('ALLOW');
  });

  it('does not count shared accented letters as Vietnamese evidence', () => {
    const result = validateViEn('château côté', { minVietnamesePercent: 30 });
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]?.detail).toContain('Unrecognized accented');
  });

  it('keeps third-language BLOCK precedence over the ratio check', () => {
    const result = validateViEn('actualizar el parser ahora mismo por favor', {
      minVietnamesePercent: 30,
    });
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]).toMatchObject({
      layer: 'word',
      language: 'es',
      token: 'actualizar',
    });
  });
});

describe('validateViEn token layer', () => {
  it('strips diacritics into ASCII keys and keeps the hadMarks signal', () => {
    expect(tokenize('Cập Nhật profile')).toEqual([
      { key: 'cap', hadMarks: true, isVietnamese: true },
      { key: 'nhat', hadMarks: true, isVietnamese: true },
      { key: 'profile', hadMarks: false, isVietnamese: false },
    ]);
  });

  it('transliterates stroke-d into the ASCII key', () => {
    expect(tokenize('đăng nhập')).toEqual([
      { key: 'dang', hadMarks: true, isVietnamese: true },
      { key: 'nhap', hadMarks: true, isVietnamese: true },
    ]);
    expect(tokenize('đặt đường')).toEqual([
      { key: 'dat', hadMarks: true, isVietnamese: true },
      { key: 'duong', hadMarks: true, isVietnamese: true },
    ]);
  });

  it('keeps NFD-decomposed words as whole tokens', () => {
    expect(tokenize('trường lỗi'.normalize('NFD'))).toEqual([
      { key: 'truong', hadMarks: true, isVietnamese: true },
      { key: 'loi', hadMarks: true, isVietnamese: true },
    ]);
  });

  it('drops tokens that keep non-decomposable letters after stripping', () => {
    expect(tokenize('gø fix')).toEqual([
      { key: 'fix', hadMarks: false, isVietnamese: false },
    ]);
  });

  it('ignores numbers, hashes, versions and identifiers', () => {
    expect(tokenize('v1.2.3 a1b2c3 MAX_RETRIES')).toEqual([
      { key: 'max', hadMarks: false, isVietnamese: false },
      { key: 'retries', hadMarks: false, isVietnamese: false },
    ]);
  });

  it('splits elisions into separate tokens', () => {
    expect(tokenize("l'utilisateur")).toEqual([
      { key: 'utilisateur', hadMarks: false, isVietnamese: false },
    ]);
  });
});

describe('validateViEn verdict tiers', () => {
  it('blocks on a single foreign STRONG word and names the language', () => {
    const result = validateViEn('aggiornato e corretto modulo');
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]).toMatchObject({
      layer: 'word',
      language: 'it',
      token: 'aggiornato',
    });
  });

  it('reviews two weak tokens of the same foreign language', () => {
    const result = validateViEn('est une description');
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]).toMatchObject({ layer: 'word', language: 'fr' });
  });

  it('keeps a single weak foreign token at ALLOW', () => {
    expect(validateViEn('con para flow').verdict).toBe('ALLOW');
  });

  it('reviews two unrecognized accented words without Vietnamese evidence', () => {
    const result = validateViEn('déplacer côté');
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]?.detail).toContain('Unrecognized accented');
  });

  it('keeps unrecognized accented words at ALLOW under two Vietnamese tokens', () => {
    expect(validateViEn('cho tôi déjà réglé').verdict).toBe('ALLOW');
  });

  it('reports unrecognized accented words despite a single Vietnamese token', () => {
    const result = validateViEn('cho déjà réglé');
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]?.detail).toContain('Unrecognized accented');
  });

  it('counts distinct accented keys only once', () => {
    expect(validateViEn('café café latte').verdict).toBe('ALLOW');
  });

  it('allows Vietnamese text built purely from wordlisted tokens', () => {
    expect(validateViEn('cập nhật hồ sơ người dùng').verdict).toBe('ALLOW');
  });
});

describe('validateViEn Vietnamese false-positive regressions', () => {
  it.each([
    'Hàng này',
    'Bàn này',
    'Tên này là gì?',
    'Pair with Trâm and Vân on the checkout fix',
    'hôm nay réglé côté',
    'thay thuật ngữ suppression bằng tên khác, xoá suppression trùng lặp, rút gọn suppression còn lại',
  ])('allows "%s"', (text) => {
    const result = validateViEn(text);
    expect(result.verdict).toBe('ALLOW');
    expect(result.findings).toEqual([]);
  });

  it('scores NFD text identically to its NFC form at the ratio gate', () => {
    const text =
      'fix lỗi trên môi trường staging rồi deploy qua gateway mới như mọi khi';
    const options = { minVietnamesePercent: 30 };
    expect(validateViEn(text, options).verdict).toBe('ALLOW');
    expect(validateViEn(text.normalize('NFD'), options).verdict).toBe('ALLOW');
  });

  it('counts stroke-d tokens as Vietnamese evidence at the ratio gate', () => {
    expect(
      validateViEn('đặt đi đường được đã đếm đợi', {
        minVietnamesePercent: 30,
      }).verdict,
    ).toBe('ALLOW');
    expect(
      validateViEn('update gateway module deploy pipeline đặt đường được', {
        minVietnamesePercent: 30,
      }).verdict,
    ).toBe('ALLOW');
  });

  it('counts new wordlist words toward the ratio for fully Vietnamese text', () => {
    const result = validateViEn('Cập nhật ngày giao hàng cho đơn hàng', {
      minVietnamesePercent: 60,
    });
    expect(result.verdict).toBe('ALLOW');
  });

  it('keeps shared-vowel Vietnamese text without wordlist support at REVIEW', () => {
    for (const text of ['mèo hoang bên kênh', 'Tên hàng']) {
      const result = validateViEn(text);
      expect(result.verdict).toBe('REVIEW');
      expect(result.findings[0]?.detail).toContain('Unrecognized accented');
    }
  });
});

describe('vi-en wordlist import integrity', () => {
  it('receives the populated wordlists from english-validator', () => {
    expect(VIETNAMESE_STRONG.has('nguoi')).toBe(true);
    expect(VIETNAMESE_WEAK.has('con')).toBe(true);
    expect(LATIN_STRONG.get('actualizar')).toBe('es');
    expect(LATIN_WEAK.get('para')).toBe('es');
  });
});

describe('classifyCharacters', () => {
  it('returns no findings for ASCII-only input', () => {
    expect(classifyCharacters('fix bug 100%')).toEqual([]);
  });

  it('reports every distinct violating character once', () => {
    const findings = classifyCharacters('设置 设置 settings');
    expect(findings).toHaveLength(2);
  });
});
