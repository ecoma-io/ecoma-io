/**
 * Hợp đồng biến thể của Textarea: class Tailwind theo size và trạng thái
 * invalid. Chỉ tham chiếu semantic token của ui-foundation qua mapping
 * `@theme inline`, không hardcode màu. Pattern song song với input.variants.ts.
 */

// Textarea cao theo nội dung (rows): size dùng min-height thay vì h cứng,
// min-h-* vẫn đạt target size 2.5.8 (≥24px) mà không chặn tăng trưởng dọc.
const sizeClasses = {
  sm: 'min-h-16 px-3 py-2 text-xs',
  default: 'min-h-20 px-3 py-2 text-sm',
  lg: 'min-h-24 px-4 py-2 text-sm',
} as const satisfies Record<string, string>;

export type TextareaSize = keyof typeof sizeClasses;

const baseClasses = [
  'w-full',
  // Cao theo nội dung (field-sizing): textarea lớn theo số dòng thay vì
  // cuộn trong khung cố định; min-h của size giữ trần sàn.
  'field-sizing-content',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  'shadow-xs',
  'transition-colors',
  // Focus/invalid đổi viền, phản hồi tức thời (duration-micro), đồng bộ
  // Input và trigger field của Dropdown/Select/Combobox.
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'placeholder:text-muted-foreground',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  // Border-input không đạt 3:1 ở light (đã loại trừ có lý do trong
  // accessibility.md): control được nhận diện bằng text/placeholder, không
  // phải viền; trạng thái invalid phải có tín hiệu mạnh hơn viền.
  'aria-invalid:border-destructive',
  'aria-invalid:focus-visible:outline-destructive',
].join(' ');

export interface TextareaProps {
  size?: TextareaSize;
  /**
   * Trạng thái lỗi hiển thị: đặt `aria-invalid` và viền destructive. Consumer
   * hiển thị message lỗi (association do Field composite `ui-field` chuẩn hóa).
   */
  invalid?: boolean;
}

interface TextareaVariantsOptions {
  size?: TextareaSize;
}

/**
 * Ghép base + size thành chuỗi class của Textarea.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function textareaVariants(
  options: TextareaVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [baseClasses, sizeClasses[size]].join(' ');
}
