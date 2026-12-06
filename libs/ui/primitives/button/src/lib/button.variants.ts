/**
 * Hợp đồng biến thể của Button: kiểu TypeScript công khai và class Tailwind
 * tương ứng. Class chỉ tham chiếu semantic token của ui-foundation qua mapping
 * `@theme inline`, không hardcode màu và không nhân bản token của Foundation.
 */

const variantClasses = {
  default:
    'bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/95',
  secondary:
    'bg-secondary text-secondary-foreground hover:bg-secondary/80 active:bg-secondary/90',
  destructive:
    'bg-destructive text-destructive-foreground hover:bg-destructive/90 active:bg-destructive/95',
  outline:
    'border border-input bg-background hover:bg-accent hover:text-accent-foreground active:bg-accent/80',
  ghost: 'hover:bg-accent hover:text-accent-foreground active:bg-accent/80',
  // 'link' chỉ là <button> style như link, role vẫn là button, không anchor.
  // Dùng cho action JS (open dialog, toggle...); điều hướng URL thật thì
  // consumer render <a>. Component không có polymorphism (không đổi API).
  link: 'text-primary underline-offset-4 hover:underline active:text-primary/80',
} as const satisfies Record<string, string>;

export type ButtonVariant = keyof typeof variantClasses;

// gap-* và text-* nằm theo từng size thay vì base: workspace chưa có
// tailwind-merge, hai class trùng property thì thứ tự phát sinh CSS của
// Tailwind quyết định, không phải thứ tự ghi trong chuỗi class.
const sizeClasses = {
  default: 'h-9 gap-2 px-4 text-sm',
  sm: 'h-8 gap-1.5 px-3 text-xs',
  lg: 'h-10 gap-2 px-6 text-sm',
  icon: 'size-9 text-sm',
  'icon-sm': 'size-8 text-sm',
  'icon-lg': 'size-10 text-sm',
} as const satisfies Record<string, string>;

export type ButtonSize = keyof typeof sizeClasses;

const baseClasses = [
  'inline-flex',
  'items-center',
  'justify-center',
  // whitespace-nowrap là chủ đích: label dài tràn ngang (không xuống dòng);
  // pin ở story LongLocalizedLabel; reconsider nếu muốn button multiline.
  'whitespace-nowrap',
  'rounded-md',
  'font-medium',
  // Press control: phản hồi nhấn = scale + màu. Hợp đồng phím đàn qua class
  // `press-key` của Foundation: nhấn xuống crisp (transform micro/standard),
  // thả ra cộng hưởng (transform standard/spring, vượt đích một lần rồi ổn
  // định); màu luôn micro/standard, không bao giờ đi cùng spring. `transition
  // duration-micro ease-standard` là fallback trước khi press-key áp dụng và
  // là thứ còn lại duy nhất dưới reduce (motion-reduce:transition-none tắt ở
  // property level). Quy tắc chung: control NHẤN có active scale; trigger
  // kiểu field (Dropdown/Select/Combobox) KHÔNG, vì enter animation của
  // popover là phản hồi của nó. motion-safe gate: scale thuần trang trí,
  // reduce thì bỏ. Checkbox/Radio/Switch/TabsTrigger giữ press crisp hai chiều
  // (micro) — control nhỏ, không phải phím đàn.
  'transition',
  'duration-micro',
  'ease-standard',
  'press-key',
  'motion-safe:active:scale-95',
  'motion-reduce:transition-none',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:pointer-events-none',
  'disabled:opacity-50',
].join(' ');

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Native button mặc định là "submit"; ép về "button" tránh submit ngoài ý muốn. */
  type?: 'button' | 'submit' | 'reset';
  /**
   * Đang chờ hành động bất đồng bộ: hiện spinner, đặt `aria-busy`, giữ nút
   * focusable và CHẶN click (không `disabled`, vì disabled mất focus và AT đọc
   * khác đi). Consumer vẫn chịu trách nhiệm hết loading.
   */
  loading?: boolean;
}

interface ButtonVariantsOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

/**
 * Ghép base + variant + size thành chuỗi class hoàn chỉnh của Button.
 * @param options - Lựa chọn biến thể; bỏ qua để dùng default/default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function buttonVariants(options: ButtonVariantsOptions = {}): string {
  const { variant = 'default', size = 'default' } = options;
  return [baseClasses, variantClasses[variant], sizeClasses[size]].join(' ');
}
