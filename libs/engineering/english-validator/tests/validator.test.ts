import { describe, expect, it } from 'vitest';

import { validateEnglishOnly } from '../src/validator';
import { isNonAscii } from '../src/non-ascii';
import { tokenize } from '../src/tokenize';
import { LATIN_STRONG, LATIN_WEAK } from '../src/words/latin';
import { VIETNAMESE_STRONG, VIETNAMESE_WEAK } from '../src/words/vietnamese';

describe('validateEnglishOnly spec table', () => {
  // Bảng ví dụ gốc của spec, mỗi dòng là một yêu cầu hành vi.
  const specTable: ReadonlyArray<readonly [string, string]> = [
    ['Fix authentication flow', 'ALLOW'],
    ['Cap nhat authentication flow', 'BLOCK'],
    ['Fix loi dang nhap', 'BLOCK'],
    ['修复登录问题', 'BLOCK'],
    ['修復登入問題', 'BLOCK'],
    ['Actualizar perfil de usuario', 'BLOCK'],
    ['Corriger le problème de connexion', 'BLOCK'],
    ['Actualizar authentication flow', 'BLOCK'],
    ['Update authentication middleware', 'ALLOW'],
  ];

  for (const [message, verdict] of specTable) {
    it(`returns ${verdict} for "${message}"`, () => {
      expect(validateEnglishOnly(message).verdict).toBe(verdict);
    });
  }
});

describe('validateEnglishOnly latin languages', () => {
  it.each([
    ['Ajustar configuracion del servidor', 'es'],
    ['Agregar boton a la pantalla', 'es'],
    ['Ajouter un bouton dans le formulaire', 'fr'],
    ['perbaiki bug di halaman utama', 'id'],
    ['Konfiguration des Servers aktualisieren', 'de'],
    ['Aggiornare la connessione utente', 'it'],
    ['Atualizar perfil do utilizador', 'pt'],
    ['Gebruiker moet wachtwoord bijwerken', 'nl'],
  ] as const)('blocks "%s" and names the language', (message, language) => {
    const result = validateEnglishOnly(message);
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings.some((f) => f.language === language)).toBe(true);
  });
});

describe('validateEnglishOnly allows real English commits', () => {
  it.each([
    'fix: resolve schema drift in drizzle migrations',
    'feat(nx): add golang lint target for tools/plugins/nx/golang',
    'chore(release): v1.2.3',
    'fix: useAuthHook returns stale closure after re-render',
    'Merge pull request #42 from ecoma-io/feat-english-validator',
    'ban single-use tokens in auth middleware',
    'fix the cap on rate limiting to 100 rps',
    'refactor: extract parseGoList helper (a1b2c3d)',
  ])('allows "%s"', (message) => {
    const result = validateEnglishOnly(message);
    expect(result.verdict).toBe('ALLOW');
    expect(result.findings).toEqual([]);
  });
});

describe('validateEnglishOnly non-ASCII findings', () => {
  it('names the script for Han characters', () => {
    const result = validateEnglishOnly('修复 login');
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings[0]?.layer).toBe('script');
    expect(result.findings[0]?.detail).toContain('Han');
  });

  it('names the script for Cyrillic characters', () => {
    const result = validateEnglishOnly('исправить bug');
    expect(result.verdict).toBe('BLOCK');
    expect(result.findings.some((f) => f.detail.includes('Cyrillic'))).toBe(
      true,
    );
  });

  it('allows symbols and math notation (charset policy belongs to the consumer)', () => {
    const result = validateEnglishOnly('fix ≈ 100 ± 2 units');
    expect(result.verdict).toBe('ALLOW');
    expect(result.findings).toEqual([]);
  });

  it('allows emoji sequences by default (pictograph, VS16, ZWJ, keycap)', () => {
    expect(validateEnglishOnly('feat: add login 🎉').findings).toEqual([]);
    expect(validateEnglishOnly('nice work ❤️').findings).toEqual([]);
    expect(validateEnglishOnly('family 👨‍👩‍👧').findings).toEqual([]);
    expect(validateEnglishOnly('press 1️⃣ to continue').findings).toEqual([]);
  });

  it('blocks every emoji character when blockEmoji is set', () => {
    const bare = validateEnglishOnly('feat: add login 🎉', {
      blockEmoji: true,
    });
    expect(bare.verdict).toBe('BLOCK');
    expect(bare.findings[0]?.layer).toBe('emoji');
    expect(
      validateEnglishOnly('nice work ❤️', { blockEmoji: true }).verdict,
    ).toBe('BLOCK');
    expect(validateEnglishOnly('family 👨‍👩‍👧', { blockEmoji: true }).verdict).toBe(
      'BLOCK',
    );
  });

  it('falls back to a letter label for scripts outside the known list', () => {
    const result = validateEnglishOnly('განახლება update');
    expect(result.verdict).toBe('BLOCK');
    expect(
      result.findings.some((f) => f.detail.includes('Non-English letter')),
    ).toBe(true);
  });

  it('names Vietnamese diacritics', () => {
    const result = validateEnglishOnly('Cap nhat trang chu');
    expect(result.verdict).toBe('BLOCK');
    const diacritic = validateEnglishOnly('Thiết kế giao diện');
    expect(diacritic.verdict).toBe('BLOCK');
    expect(
      diacritic.findings.some((f) => f.detail.includes('Vietnamese')),
    ).toBe(true);
  });

  it('names accented Latin characters of other languages', () => {
    const result = validateEnglishOnly('Corriger le problème de connexion');
    expect(result.verdict).toBe('BLOCK');
    expect(
      result.findings.some((f) => f.detail.includes('Accented Latin')),
    ).toBe(true);
  });

  it('allows prose punctuation in the body (em-dash, section sign, curly quotes)', () => {
    const result = validateEnglishOnly(
      'docs: scope notes\n\nADR-0031 §4 — the producer’s “sealed” envelope…',
    );
    expect(result.verdict).toBe('ALLOW');
    expect(result.findings).toEqual([]);
  });

  it('still blocks invisible and bidi control characters (Trojan Source)', () => {
    expect(validateEnglishOnly('fix: hidden​zero width').verdict).toBe('BLOCK');
    expect(validateEnglishOnly('fix: bidi ‮override').verdict).toBe('BLOCK');
  });

  it('blocks decomposed diacritics (NFD combining marks)', () => {
    const result = validateEnglishOnly('café fix');
    expect(result.verdict).toBe('BLOCK');
    expect(
      result.findings.some((f) => f.detail.includes('Combining diacritic')),
    ).toBe(true);
  });

  it('reports every distinct non-ASCII character once', () => {
    const result = validateEnglishOnly('修 ä ä 修');
    expect(result.findings).toHaveLength(2);
  });
});

describe('validateEnglishOnly review tier', () => {
  it('returns REVIEW when two ambiguous Vietnamese tokens appear', () => {
    const result = validateEnglishOnly('update tai lieu');
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]).toMatchObject({
      layer: 'word',
      language: 'vi',
    });
  });

  it('keeps spaced pairs of demoted name-like tokens at REVIEW, not BLOCK', () => {
    // "thanh trinh", "trang chu" spaced... tên người Việt chỉ đủ tín hiệu REVIEW;
    // compound mới bắt dạng liền/camelCase ở mức BLOCK.
    expect(validateEnglishOnly('update tai lieu huong dan').verdict).toBe(
      'REVIEW',
    );
  });

  it('keeps repeated weak tokens at ALLOW', () => {
    expect(validateEnglishOnly('phi phi phi').verdict).toBe('ALLOW');
  });

  it('returns REVIEW for two weak tokens of the same latin language', () => {
    // "con" rơi vào VN WEAK trước (từ tiếng Anh thật), nên test dùng que+para.
    const result = validateEnglishOnly('update que para flow');
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]?.language).toBe('es');
  });

  it('keeps a single ambiguous token at ALLOW', () => {
    expect(validateEnglishOnly('Fix the cap').verdict).toBe('ALLOW');
    expect(validateEnglishOnly('Ban this user').verdict).toBe('ALLOW');
  });

  it('keeps a Vietnamese pair around the ad hoc collision word at REVIEW', () => {
    const result = validateEnglishOnly('hoc sinh dang ky');
    expect(result.verdict).toBe('REVIEW');
    expect(result.findings[0]).toMatchObject({ layer: 'word', language: 'vi' });
  });
});

describe('validateEnglishOnly false-positive guards', () => {
  // Các câu tiếng Anh thật từng bị nghi ngờ trong quá trình fine tune -
  // bắt buộc vẫn ALLOW sau mỗi đợt mở rộng wordlist.
  it.each([
    'Fix crash that can happen on empty payload',
    'TODO: revisit the rate limiting cap next week',
    'Add per-request non-null guard for phi',
    'rename cat.js to dog.js and update imports',
    'Update ESTA eligibility check for visa flow',
    'read settings.ini and cache.ini on startup',
    'doi: update zenodo metadata after release',
    'document the changelog for the day view',
    // Tên người Việt/acronym ngành trong câu tiếng Anh thật (fine tune 2)
    'Track dau in the analytics dashboard',
    'Track cac by acquisition channel',
    'Fix hoa fee calculation in billing',
    'Add phong lighting to the renderer',
    'Ask Thanh to review this PR',
    'Pair with Trinh on the fix',
    'Assign the ticket to Tim, test on mac',
    'Mai and Minh pair-reviewed this PR',
    'Pham added tin support to the parser',
    'Run neu build in CI',
    'Use bra ket notation in the simulator',
    'Fix cam permissions on mac client',
    'Dan fixed the label on the van',
    // Eval trên 312 commit thật của ecoma-io/ecoma - các câu này từng dính REVIEW noise
    'none of them needs a DOM, so creating one per file is wasteful',
    'bounded stdin read with a 1MiB cap and EAGAIN retry for piped fd 0',
    'cut the pact broker migration flow over to the authority runner',
    'recover once when the final callback hop dies on a network change',
    'ADR-0020 decision 9 identity correction: dedupe the legacy row',
    // "ad hoc/ad-hoc" là cụm tiếng Anh chuẩn (Latin mượn), không phải tiếng Việt
    'Fix ad-hoc apt pinning in the Dockerfile',
    'Every ad hoc loop produced a confident wrong verdict',
  ])('allows "%s"', (message) => {
    expect(validateEnglishOnly(message).verdict).toBe('ALLOW');
  });
});

describe('validateEnglishOnly false-negative guards', () => {
  // Tiếng Việt không dấu và các ngôn ngữ Latin bổ sung - bắt buộc vẫn BLOCK.
  it.each([
    'Fix nguoi dung khong dang nhap duoc',
    'Cap nhat tinh nang thanh toan',
    'add xac thuc va chuyen huong',
    'hoan thanh trang gioi thieu',
    'refactor xuLyAnh trong thuMuc media',
    'menambahkan halaman pendaftaran',
    'tambah ganti cek validasi form',
    'Entwicklung der Konfiguration schreiben',
    'foutmelding en wijzigingen opgelost',
    'telecharger et envoyer le fichier',
    'erro de senha atualizado',
    'aggiornato e corretto modulo',
    'deploy roi',
    'tai sao khong chay duoc',
    'so khop du lieu giua hai bang',
    'chot don hang truoc 18h',
    'chuan bi nang cap he thong',
    'tu choi truy cap vao he thong',
    'ban phim khong go duoc',
    'them binhluan moi',
    'fix nutBam component',
    'add guiEmail service',
    'refactor quanLy heThong',
    'lich hen khong dung',
    'add hocsinh flow',
  ])('blocks "%s"', (message) => {
    expect(validateEnglishOnly(message).verdict).toBe('BLOCK');
  });
});

describe('validateEnglishOnly neutral tokens', () => {
  it('ignores numbers, hashes, versions and identifiers', () => {
    const result = validateEnglishOnly(
      'fix: bump pkg to 2.3.4, see a1b2c3d, use MAX_RETRIES and useAuthHook',
    );
    expect(result.verdict).toBe('ALLOW');
  });

  it('treats hyphenated compounds as separate tokens', () => {
    // "dang-nhap" tách thành dang + nhap, nhap là STRONG.
    const result = validateEnglishOnly('add dang-nhap flow');
    expect(result.verdict).toBe('BLOCK');
  });

  it('handles empty and punctuation-only input', () => {
    expect(validateEnglishOnly('').verdict).toBe('ALLOW');
    expect(validateEnglishOnly('... --- --- !!!').verdict).toBe('ALLOW');
  });
});

describe('isNonAscii', () => {
  it('detects non-ASCII input', () => {
    expect(isNonAscii('Sửa lỗi')).toBe(true);
    expect(isNonAscii('fix bug')).toBe(false);
  });
});

describe('tokenize', () => {
  it('lowercases, splits on non-alphanumerics and drops short tokens', () => {
    expect(tokenize('Fix: MAX_RETRIES, v2 (a1b2) e-mail')).toEqual([
      'fix',
      'max',
      'retries',
      'mail',
    ]);
  });
});

describe('wordlist data integrity', () => {
  const TOKEN_SHAPE = /^[a-z]{3,20}$/;

  it('keeps every word lowercase and shaped for the tokenizer', () => {
    for (const word of VIETNAMESE_STRONG) expect(word).toMatch(TOKEN_SHAPE);
    for (const word of VIETNAMESE_WEAK) expect(word).toMatch(TOKEN_SHAPE);
    for (const word of LATIN_STRONG.keys()) expect(word).toMatch(TOKEN_SHAPE);
    for (const word of LATIN_WEAK.keys()) expect(word).toMatch(TOKEN_SHAPE);
  });

  it('keeps strong and weak sets disjoint (per language family)', () => {
    for (const word of VIETNAMESE_WEAK) {
      expect(VIETNAMESE_STRONG.has(word)).toBe(false);
    }
    for (const word of LATIN_STRONG.keys()) {
      expect(LATIN_WEAK.has(word)).toBe(false);
    }
  });

  it('covers the required spec words', () => {
    for (const word of ['loi', 'nguoi', 'nhap', 'nhat']) {
      expect(VIETNAMESE_STRONG.has(word)).toBe(true);
    }
    for (const word of ['actualizar', 'perfil', 'usuario', 'corriger']) {
      expect(LATIN_STRONG.has(word)).toBe(true);
    }
  });

  it.each(['vua', 'ngay', 'hom', 'giup', 'vay'])(
    'blocks bare "%s" as Vietnamese',
    (word) => {
      expect(validateEnglishOnly(`deploy ${word}`).verdict).toBe('BLOCK');
    },
  );

  it.each([
    ['thang', 'lien'],
    ['nhu', 'sau'],
    ['gioi', 'tinh'],
    ['sinh', 'chan'],
    ['luc', 'ong'],
    ['nay', 'tram'],
  ])('reviews the weak pair "%s %s" as Vietnamese', (first, second) => {
    expect(validateEnglishOnly(`${first} ${second}`).verdict).toBe('REVIEW');
    expect(validateEnglishOnly(first).verdict).toBe('ALLOW');
  });

  it('counts repeated weak words once per language', () => {
    expect(
      validateEnglishOnly('the suppression suppression suppression module')
        .verdict,
    ).toBe('ALLOW');
  });
});
