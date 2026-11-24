/**
 * Hợp đồng biến thể của Select (trigger + content + item): class Tailwind
 * theo size. Chỉ tham chiếu semantic token của ui-foundation qua mapping
 * `@theme inline`, không hardcode màu. data-state của reka-ui là key cho
 * trạng thái (open/closed trên trigger, checked/unchecked trên item).
 */

// Mọi size đạt target size 2.5.8 (≥24 CSS px chiều cao trigger).
const triggerSizeClasses = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  default: 'h-9 px-3 text-sm gap-2',
  lg: 'h-10 px-4 text-sm gap-2',
} as const satisfies Record<string, string>;

export type SelectSize = keyof typeof triggerSizeClasses;

const itemSizeClasses = {
  sm: 'py-1.5 pl-2 pr-7 text-xs',
  default: 'py-2 pl-2 pr-7 text-sm',
  lg: 'py-2 pl-3 pr-8 text-sm',
} as const satisfies Record<string, string>;

export type SelectItemSize = keyof typeof itemSizeClasses;

const triggerBaseClasses = [
  // group để SelectIcon (chevron) xoay theo data-state của trigger qua
  // group-data-[state=open].
  'group',
  'inline-flex',
  'items-center',
  'justify-between',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  'shadow-xs',
  'transition-colors',
  // Trigger field: chỉ màu hover/focus, duration-micro, đồng bộ
  // DropdownMenuTrigger/TabsTrigger (phản hồi tức thời).
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  // Border-input không đạt 3:1 ở light, loại trừ có lý do trong
  // accessibility.md (cùng cơ chế Button/Input): trigger luôn có text nhãn.
  'data-[placeholder]:text-muted-foreground',
  '[&>span]:truncate',
].join(' ');

// Content render qua Portal ngoài cây story: nền card với viền, nổi trên
// trang. Đủ non-text contrast qua viền + shadow; text item dùng cặp
// foreground/card-foreground đã enforce của Foundation.
const contentBaseClasses = [
  'bg-card',
  'text-card-foreground',
  'border',
  'border-input',
  'rounded-md',
  'shadow-md',
  'overflow-hidden',
  'z-50',
  'min-w-32',
  // Chỉ fade-in khi mở (enter): đóng phải tức thời để chọn xong mở lại
  // không đợi exit animation. motion-safe gate: prefers-reduced-motion:
  // reduce thì class không match, listbox vẫn hiện ngay (keyframes chỉ set
  // opacity from) và Presence của reka unmount tức thời khi đóng.
  'motion-safe:data-[state=open]:animate-ecoma-fade-in',
].join(' ');

// Item: trạng thái highlight (bàn phím/hover) dùng accent, cặp
// accent-foreground/accent đã enforce.
const itemBaseClasses = [
  'relative',
  'flex',
  'items-center',
  'rounded-sm',
  'outline-none',
  'select-none',
  'cursor-default',
  // Highlight bàn phím/hover đổi màu tức thời, đồng bộ item của
  // DropdownMenu/Combobox.
  'transition-colors',
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'data-[highlighted]:bg-accent',
  'data-[highlighted]:text-accent-foreground',
  'data-[state=checked]:font-medium',
  'data-[disabled]:pointer-events-none',
  'data-[disabled]:opacity-50',
].join(' ');

export interface SelectProps {
  size?: SelectSize;
  disabled?: boolean;
  /** Forward vào hidden input của reka-ui khi tham gia form. */
  name?: string;
  required?: boolean;
  /** Placeholder hiển thị khi chưa chọn gì. */
  placeholder?: string;
  /** Danh sách option của listbox (khai báo qua prop cho composition đơn giản). */
  items: Array<{
    value: string;
    label: string;
    disabled?: boolean;
  }>;
}

interface SelectVariantsOptions {
  size?: SelectSize;
}

/**
 * Ghép base + size thành chuỗi class trigger của Select.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function selectTriggerVariants(
  options: SelectVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [triggerBaseClasses, triggerSizeClasses[size]].join(' ');
}

/**
 * Ghép base + size thành chuỗi class item của Select.
 * @param options - Lựa chọn size; bỏ qua để dùng default.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function selectItemVariants(
  options: SelectVariantsOptions = {},
): string {
  const { size = 'default' } = options;
  return [itemBaseClasses, itemSizeClasses[size]].join(' ');
}

/**
 * Chuỗi class cố định của panel nội dung (không có size axis).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function selectContentVariants(): string {
  return contentBaseClasses;
}
