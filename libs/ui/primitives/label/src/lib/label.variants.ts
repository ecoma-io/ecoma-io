/**
 * Hợp đồng biến thể của Label: class Tailwind theo size, nhãn văn bản của
 * control. Chỉ tham chiếu semantic token của ui-foundation qua mapping
 * `@theme inline`, không hardcode màu. Pattern song song với input.variants.ts.
 */

const sizeClasses = {
  sm: 'text-xs',
  default: 'text-sm',
  lg: 'text-base',
} as const satisfies Record<string, string>;

export type LabelSize = keyof typeof sizeClasses;

const baseClasses = [
  'flex',
  'items-center',
  'gap-2',
  'font-medium',
  'leading-none',
  'text-foreground',
  // label nhận click đúng qua `for`/bọc control: phần tử khuyết thẻ chọn
  // (peer) bên cạnh label bị vô hiệu thì label phản chiếu trạng thái đó.
  'peer-disabled:cursor-not-allowed',
  'peer-disabled:opacity-50',
  'select-none',
].join(' ');

export interface LabelProps {
  size?: LabelSize;
}

interface LabelVariantsOptions {
  size?: LabelSize;
}

/**
 * Ghép base + size thành chuỗi class của Label.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function labelVariants(options: LabelVariantsOptions = {}): string {
  const { size = 'default' } = options;
  return [baseClasses, sizeClasses[size]].join(' ');
}
