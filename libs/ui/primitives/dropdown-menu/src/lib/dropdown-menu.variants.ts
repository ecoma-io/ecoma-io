/**
 * Hợp đồng biến thể của DropdownMenu (trigger + content + item): class
 * Tailwind theo semantic token qua mapping `@theme inline`, không hardcode
 * màu. data-state (open/closed) của reka-ui là key cho trạng thái panel,
 * data-highlighted cho item đang chọn bằng bàn phím/hover.
 */

// Trigger kiểu field-button (viền + nền trong suốt), nhãn chữ luôn hiện,
// đủ non-text qua shadow + text pair đã enforce (cơ chế border-input của
// Button/Input: loại trừ có lý do trong accessibility.md).
const triggerBaseClasses = [
  'inline-flex',
  'items-center',
  'justify-between',
  'gap-2',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  'h-9',
  'px-3',
  'text-sm',
  'font-medium',
  'shadow-xs',
  'transition-colors',
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  'data-[state=open]:bg-accent',
  'data-[state=open]:text-accent-foreground',
].join(' ');

// Content render qua Portal ngoài cây app: nền card, viền, nổi trên trang.
// Fade-in CHỈ khi mở (enter-only); đóng phải tức thời để mở lại không đợi
// exit animation; motion-safe gate để prefers-reduced-motion: reduce không
// animation (keyframes chỉ set opacity from) và Presence của reka unmount
// tức thời khi đóng (cùng pattern của Select, chống kẹt unmountSuspended).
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
  'motion-safe:data-[state=open]:animate-ecoma-fade-in',
].join(' ');

// Item: highlight (bàn phím/hover) dùng cặp accent-foreground/accent đã
// enforce; đổi màu qua transition-colors duration-micro (phản hồi tức thời).
const itemBaseClasses = [
  'relative',
  'flex',
  'items-center',
  'rounded-sm',
  'px-2',
  'py-1.5',
  'text-sm',
  'outline-none',
  'select-none',
  'cursor-default',
  'transition-colors',
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'data-[highlighted]:bg-accent',
  'data-[highlighted]:text-accent-foreground',
  'data-[disabled]:pointer-events-none',
  'data-[disabled]:opacity-50',
].join(' ');

export interface DropdownMenuProps {
  /** Nhãn hiển thị trên nút trigger. */
  label: string;
  disabled?: boolean;
  /**
   * Danh sách mục menu (khai báo qua prop cho composition đơn giản);
   * chọn một mục cập nhật modelValue và đóng menu.
   */
  items: Array<{
    value: string;
    label: string;
    disabled?: boolean;
  }>;
}

/**
 * Chuỗi class cố định của nút trigger menu.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dropdownMenuTriggerVariants(): string {
  return triggerBaseClasses;
}

/**
 * Chuỗi class cố định của panel nội dung (portal).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dropdownMenuContentVariants(): string {
  return contentBaseClasses;
}

/**
 * Chuỗi class cố định của mục menu.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dropdownMenuItemVariants(): string {
  return itemBaseClasses;
}
