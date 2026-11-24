/**
 * Hợp đồng biến thể của Checkbox: class Tailwind theo size. Chỉ tham chiếu
 * semantic token của ui-foundation qua mapping `@theme inline`, không
 * hardcode màu. data-state của reka-ui (`checked`/`unchecked`/`indeterminate`)
 * là key cho trạng thái.
 */

// Mọi size đạt target size 2.5.8 (≥24 CSS px): size-6 = 24px ở sm.
const sizeClasses = {
  sm: 'size-6 rounded-sm',
  default: 'size-7 rounded-md',
  lg: 'size-8 rounded-md',
} as const satisfies Record<string, string>;

export type CheckboxSize = keyof typeof sizeClasses;

const iconSizeClasses = {
  sm: 'size-3.5',
  default: 'size-4',
  lg: 'size-5',
} as const satisfies Record<string, string>;

export type CheckboxIconSize = keyof typeof iconSizeClasses;

const baseClasses = [
  'inline-flex',
  'items-center',
  'justify-center',
  'shrink-0',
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
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  // Border-input không đạt 3:1 ở light (loại trừ có lý do trong
  // accessibility.md, cùng cơ chế Button/Input/Switch): control được nhận diện
  // bằng label + focus ring; trạng thái checked/indeterminate dùng bg-primary
  // (cặp đã enforce); viền không phải tín hiệu trạng thái duy nhất.
  'data-[state=checked]:border-primary',
  'data-[state=checked]:bg-primary',
  'data-[state=checked]:text-primary-foreground',
  'data-[state=indeterminate]:border-primary',
  'data-[state=indeterminate]:bg-primary',
  'data-[state=indeterminate]:text-primary-foreground',
].join(' ');

export interface CheckboxProps {
  size?: CheckboxSize;
  /**
   * Trạng thái kiểm: `true`/`false`, hoặc `'indeterminate'` (dấu gạch ngang,
   * aria-checked="mixed").
   */
  modelValue?: boolean | 'indeterminate';
  /** Forward vào hidden input của reka-ui khi tham gia form. */
  name?: string;
  disabled?: boolean;
  required?: boolean;
}

interface CheckboxVariantsOptions {
  size?: CheckboxSize;
}

/**
 * Ghép base + size thành chuỗi class của Checkbox.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function checkboxVariants(
  options: CheckboxVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [baseClasses, sizeClasses[size]].join(' ');
}

/**
 * Chuỗi class icon chỉ báo theo size (Check/Minus trong Indicator).
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function checkboxIconVariants(
  options: CheckboxVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return iconSizeClasses[size];
}

// Indicator là element Presence của reka (present = checked/indeterminate):
// fade-in BẮT BUỘC gate theo data-state, vì nếu animate class còn match lúc
// uncheck, Presence thấy animation-name vẫn gắn (đã chạy xong) và treo ở
// unmountSuspended chờ animationend không bao giờ tới (cùng race đã ghi nhận
// ở Tooltip). Uncheck: data-state về 'unchecked' trước khi Presence unmount
// → class unmatch → animation-name none → unmount tức thời. motion-safe gate
// cho reduced motion. Hoán đổi Check↔Minus khi đổi sang/về indeterminate là
// cắt cứng: hai icon trong cùng element Presence, không animate icon swap.
const indicatorClasses = [
  'motion-safe:data-[state=checked]:animate-ecoma-fade-in',
  'motion-safe:data-[state=indeterminate]:animate-ecoma-fade-in',
].join(' ');

/**
 * Chuỗi class cố định của element Indicator (span Presence của reka).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function checkboxIndicatorVariants(): string {
  return indicatorClasses;
}
