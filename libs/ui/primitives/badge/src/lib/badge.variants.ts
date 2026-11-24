/**
 * Hợp đồng biến thể của Badge: class Tailwind theo variant. Chỉ tham chiếu
 * semantic token của ui-foundation qua mapping `@theme inline`, KHÔNG tự chế
 * cặp màu mới: chỉ dùng các cặp foreground/background đã được enforce 4.5:1
 * trong story ContrastMatrix của Foundation (primary, secondary, destructive,
 * background/foreground). Pattern song song với button.variants.ts.
 */

const variantClasses = {
  default: 'bg-primary text-primary-foreground',
  secondary: 'bg-secondary text-secondary-foreground',
  destructive: 'bg-destructive text-destructive-foreground',
  // outline: chữ trên nền story (background), cặp background/foreground đã
  // enforce; viền border-input được loại trừ có lý do trong accessibility.md
  // (badge có text nhận diện, viền không phải phương tiện duy nhất).
  outline: 'border border-input text-foreground',
} as const satisfies Record<string, string>;

export type BadgeVariant = keyof typeof variantClasses;

const baseClasses = [
  'inline-flex',
  'items-center',
  'gap-1',
  // whitespace-nowrap chủ đích: nhãn badge ngắn, tràn ngang thay vì cao thêm
  // (pin ở story LongLocalizedLabel).
  'whitespace-nowrap',
  'rounded-md',
  'border',
  'border-transparent',
  'px-2',
  'py-0.5',
  'text-xs',
  'font-medium',
  'w-fit',
].join(' ');

export interface BadgeProps {
  variant?: BadgeVariant;
}

interface BadgeVariantsOptions {
  variant?: BadgeVariant;
}

/**
 * Ghép base + variant thành chuỗi class của Badge.
 * @param options - Lựa chọn variant; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function badgeVariants(options: BadgeVariantsOptions = {}): string {
  const { variant = 'default' } = options;
  return [baseClasses, variantClasses[variant]].join(' ');
}
