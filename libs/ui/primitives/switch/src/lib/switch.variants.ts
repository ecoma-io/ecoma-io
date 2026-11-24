/**
 * Hợp đồng biến thể của Switch: class Tailwind theo size. Track dùng semantic
 * token qua mapping `@theme inline`, không hardcode màu. data-state của
 * reka-ui (`checked`/`unchecked`) là key cho trạng thái.
 */

// Mọi size đạt target size 2.5.8 (≥24 CSS px chiều cao): h-6/h-7.
const sizeClasses = {
  sm: 'h-6 w-8',
  default: 'h-6 w-11',
  lg: 'h-7 w-12',
} as const satisfies Record<string, string>;

export type SwitchSize = keyof typeof sizeClasses;

// Trượt theo hướng inline: LTR checked dịch phải, RTL dịch trái (cặp ltr:/rtl:
// loại trừ nhau nên không phụ thuộc thứ tự CSS phát sinh). translate-x của
// Tailwind v4 là property vật lý, không tự đảo theo dir, phải mirror tường minh.
// Biến thể ltr:/rtl: khớp qua :dir() HOẶC thuộc tính [dir], subtree RTL chỉ
// dựng bằng CSS `direction: rtl` (không có dir attr) trên trình duyệt thiếu
// :dir() sẽ làm thumb KHÔNG trượt; app cần đặt dir trên subtree khi target
// trình duyệt cũ.
const thumbSizeClasses = {
  sm: 'size-4 ltr:data-[state=checked]:translate-x-3 rtl:data-[state=checked]:-translate-x-3 data-[state=unchecked]:translate-x-0',
  default:
    'size-5 ltr:data-[state=checked]:translate-x-5 rtl:data-[state=checked]:-translate-x-5 data-[state=unchecked]:translate-x-0',
  lg: 'size-5 ltr:data-[state=checked]:translate-x-6 rtl:data-[state=checked]:-translate-x-6 data-[state=unchecked]:translate-x-0',
} as const satisfies Record<string, string>;

export type SwitchThumbSize = keyof typeof thumbSizeClasses;

const baseClasses = [
  'inline-flex',
  'items-center',
  'shrink-0',
  'border-2',
  'border-transparent',
  'rounded-full',
  // Press control (quy tắc ở button.variants.ts): track nhún nhẹ khi nhấn,
  // màu + scale qua `transition` đầy đủ, duration-micro như thumb.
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
  // bg-input ở light không đạt 3:1 trên nền background, loại trừ có lý do
  // trong accessibility.md: trạng thái bật/tắt nhận diện bằng VỊ TRÍ thumb
  // (hình học) + aria-checked cho AT; trạng thái checked dùng bg-primary
  // (cặp đã enforce). Cùng cơ chế với loại trừ border-input của Button/Input.
  'data-[state=unchecked]:bg-input',
  'data-[state=checked]:bg-primary',
].join(' ');

const thumbBaseClasses = [
  'pointer-events-none',
  'block',
  'rounded-full',
  'bg-background',
  'shadow-sm',
  // Trượt thumb là micro interaction: phản hồi bật/tắt phải đọc như tức thời
  // (duration-micro của Foundation, ngắn hơn default standard). Reduced
  // motion: không trượt, vị trí đổi tức thời qua data-state.
  'transition-transform',
  'duration-micro',
  'motion-reduce:transition-none',
].join(' ');

export interface SwitchProps {
  size?: SwitchSize;
  /** Forward vào hidden input của reka-ui khi tham gia form. */
  name?: string;
  disabled?: boolean;
  required?: boolean;
}

interface SwitchVariantsOptions {
  size?: SwitchSize;
}

/**
 * Ghép base + size thành chuỗi class track của Switch.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function switchVariants(options: SwitchVariantsOptions = {}): string {
  const { size = 'default' } = options;
  return [baseClasses, sizeClasses[size]].join(' ');
}

/**
 * Ghép base + size thành chuỗi class thumb của Switch.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function switchThumbVariants(
  options: SwitchVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [thumbBaseClasses, thumbSizeClasses[size]].join(' ');
}
