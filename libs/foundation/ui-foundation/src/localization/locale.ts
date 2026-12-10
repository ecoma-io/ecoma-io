/** Hướng hiển thị văn bản của một locale. */
export type TextDirection = 'ltr' | 'rtl';

/**
 * Các mã ngôn ngữ chính được viết từ phải sang trái, lấy từ danh sách
 * ngôn ngữ RTL mà Tailwind CSS dùng cho biến thể `rtl:`.
 */
const rtlPrimaryLanguages = [
  'ae',
  'ar',
  'arc',
  'bcc',
  'bqi',
  'ckb',
  'dv',
  'fa',
  'glk',
  'he',
  'ku',
  'mzn',
  'nqo',
  'pnb',
  'ps',
  'sd',
  'ug',
  'ur',
  'yi',
] as const;

/**
 * Xác định hướng văn bản của một locale (BCP 47, ví dụ `vi`, `ar-EG`)
 * theo mã ngôn ngữ chính của nó.
 * @param locale - Định danh locale BCP 47.
 * @returns `'rtl'` khi ngôn ngữ chính thuộc nhóm RTL, ngược lại `'ltr'`.
 */
export function resolveTextDirection(locale: string): TextDirection {
  // split luôn trả ít nhất một phần tử; default chỉ để thoả kiểu index access.
  const [primary = ''] = locale.toLowerCase().split(/[-_]/);
  return (rtlPrimaryLanguages as readonly string[]).includes(primary)
    ? 'rtl'
    : 'ltr';
}
