/**
 * Hợp đồng biến thể của RadioGroup (root + item): class Tailwind theo size.
 * Chỉ tham chiếu semantic token của ui-foundation qua mapping `@theme inline`,
 * không hardcode màu. data-state của reka-ui (`checked`/`unchecked`) là key
 * cho trạng thái.
 */

// Mọi size đạt target size 2.5.8 (≥24 CSS px): size-6 = 24px ở sm.
const itemSizeClasses = {
  sm: 'size-6',
  default: 'size-7',
  lg: 'size-8',
} as const satisfies Record<string, string>;

export type RadioGroupSize = keyof typeof itemSizeClasses;

const dotSizeClasses = {
  sm: 'size-2.5',
  default: 'size-3',
  lg: 'size-3.5',
} as const satisfies Record<string, string>;

export type RadioGroupDotSize = keyof typeof dotSizeClasses;

// Viền border-input không đạt 3:1 ở light (loại trừ có lý do trong
// accessibility.md, cùng cơ chế Button/Input/Switch): control được nhận diện
// bằng label + focus ring; trạng thái checked dùng đốt bg-primary (cặp đã
// enforce), viền không phải tín hiệu duy nhất.
const itemBaseClasses = [
  'inline-flex',
  'items-center',
  'justify-center',
  'shrink-0',
  'rounded-full',
  'border',
  'border-input',
  'bg-transparent',
  // Press control (quy tắc ở button.variants.ts): scale khi nhấn + màu
  // trạng thái checked, duration-micro đọc như tức thời.
  'transition',
  'duration-micro',
  'ease-standard',
  'motion-safe:active:scale-95',
  'motion-reduce:transition-none',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'focus-visible:border-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  'data-[state=checked]:border-primary',
].join(' ');

const dotBaseClasses = ['rounded-full', 'bg-primary', 'fill-primary'].join(' ');

export interface RadioGroupProps {
  size?: RadioGroupSize;
  /** Forward vào hidden input của reka-ui khi tham gia form. */
  name?: string;
  disabled?: boolean;
  required?: boolean;
}

interface RadioGroupVariantsOptions {
  size?: RadioGroupSize;
}

/**
 * Ghép base + size thành chuỗi class của RadioGroupItem.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function radioGroupItemVariants(
  options: RadioGroupVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [itemBaseClasses, itemSizeClasses[size]].join(' ');
}

/**
 * Chuỗi class đốt tròn bên trong chỉ báo theo size.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function radioGroupDotVariants(
  options: RadioGroupVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [dotBaseClasses, dotSizeClasses[size]].join(' ');
}

// Indicator là element Presence của reka (present = checked): fade-in BẮT
// BUỘC gate theo data-state, nếu animate class còn match lúc chuyển chọn
// item khác, Presence thấy animation-name vẫn gắn (đã chạy xong) và treo ở
// unmountSuspended (cùng race đã ghi nhận ở Tooltip). Chuyển chọn: data-state
// item cũ về 'unchecked' trước khi Presence unmount → class unmatch →
// animation-name none → unmount tức thời. motion-safe gate cho reduced motion.
const indicatorClasses =
  'motion-safe:data-[state=checked]:animate-ecoma-fade-in';

/**
 * Chuỗi class cố định của element Indicator (span Presence của reka).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function radioGroupIndicatorVariants(): string {
  return indicatorClasses;
}
