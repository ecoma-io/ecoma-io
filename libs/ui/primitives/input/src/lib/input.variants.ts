/**
 * Hợp đồng biến thể của Input: class Tailwind theo size và trạng thái invalid.
 * Chỉ tham chiếu semantic token của ui-foundation qua mapping `@theme inline`,
 * không hardcode màu. Pattern song song với button.variants.ts.
 */

const sizeClasses = {
  sm: 'h-8 px-3 text-xs',
  default: 'h-9 px-3 text-sm',
  lg: 'h-10 px-4 text-sm',
} as const satisfies Record<string, string>;

export type InputSize = keyof typeof sizeClasses;

const baseClasses = [
  'w-full',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  // shadow-xs là phần nhận diện biên nhẹ của shadcn input; giữ nguyên vì chỉ
  // là hạ tầng shadow rất nhỏ, không phải tín hiệu màu trạng thái.
  'shadow-xs',
  'transition-colors',
  // Focus/invalid đổi viền, phản hồi tức thời (duration-micro), đồng bộ
  // trigger field của Dropdown/Select/Combobox.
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

export interface InputProps {
  size?: InputSize;
  /**
   * Trạng thái lỗi hiển thị: đặt `aria-invalid` và viền destructive. Consumer
   * hiển thị message lỗi (association do Field composite `ui-field` chuẩn hóa).
   */
  invalid?: boolean;
}

interface InputVariantsOptions {
  size?: InputSize;
}

/**
 * Ghép base + size thành chuỗi class của Input.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function inputVariants(options: InputVariantsOptions = {}): string {
  const { size = 'default' } = options;
  return [baseClasses, sizeClasses[size]].join(' ');
}
