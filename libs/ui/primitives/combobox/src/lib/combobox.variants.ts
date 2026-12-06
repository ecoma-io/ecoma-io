/**
 * Hợp đồng biến thể của Combobox (anchor + input + content + item + empty):
 * class Tailwind theo semantic token qua mapping `@theme inline`, không
 * hardcode màu. data-state (open/closed, checked) của reka-ui là key trạng
 * thái; data-highlighted cho mục đang chọn bàn phím/hover.
 */

// Anchor: hộp viền chứa input + nút chevron. Border-input không đạt 3:1 ở
// light, loại trừ có lý do trong accessibility.md (cùng cơ chế
// Button/Input): control luôn có text người dùng gõ/placeholder.
const anchorBaseClasses = [
  'flex',
  'items-center',
  'gap-1',
  'rounded-md',
  'border',
  'border-input',
  'bg-transparent',
  'h-9',
  'pl-3',
  'pr-1',
  'shadow-xs',
  'transition-colors',
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'focus-within:outline-2',
  'focus-within:outline-offset-2',
  'focus-within:outline-ring',
].join(' ');

// Input: trong suốt, anchor là viền duy nhất; outline none vì focus-within
// của anchor vẽ ring cho cả hộp (focus nhìn thấy một chỗ, không double).
const inputBaseClasses = [
  'flex-1',
  'min-w-0',
  'bg-transparent',
  'text-sm',
  'outline-none',
  'placeholder:text-muted-foreground',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
].join(' ');

// Trigger chevron: xoay 180° theo data-state=open, duration-micro, phản
// hồi đọc như tức thời (cùng pattern chevron của Select).
const triggerBaseClasses = [
  'inline-flex',
  'size-7',
  'items-center',
  'justify-center',
  'rounded-sm',
  'transition-colors',
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
].join(' ');

// Content render qua Portal ngoài cây app: nền card + viền + shadow; fade-in
// CHỈ khi mở (enter-only); đóng phải tức thời để gõ lại mở ngay không đợi
// exit animation; motion-safe gate cho prefers-reduced-motion (cùng pattern
// Select/DropdownMenu; Presence unmount tức thời khi class ngừng match).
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

// Item: highlight bàn phím/hover dùng cặp accent đã enforce; đổi màu qua
// transition-colors duration-micro; indicator check nổi bên phải.
const itemBaseClasses = [
  'relative',
  'flex',
  'items-center',
  'rounded-sm',
  'py-2',
  'pl-2',
  'pr-8',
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
  'data-[state=checked]:font-medium',
  'data-[disabled]:pointer-events-none',
  'data-[disabled]:opacity-50',
].join(' ');

const emptyBaseClasses = [
  'px-2',
  'py-6',
  'text-center',
  'text-sm',
  'text-muted-foreground',
].join(' ');

export interface ComboboxProps {
  /** Placeholder hiển thị khi chưa chọn gì. */
  placeholder?: string;
  disabled?: boolean;
  /**
   * Danh sách option của listbox (khai báo qua prop cho composition đơn
   * giản); gõ vào input lọc theo label (filter mặc định của reka-ui).
   */
  items: Array<{
    value: string;
    label: string;
    disabled?: boolean;
  }>;
  /** Chuỗi hiển thị khi không option nào khớp bộ lọc. */
  emptyText?: string;
}

/**
 * Chuỗi class cố định của hộp anchor chứa input.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function comboboxAnchorVariants(): string {
  return anchorBaseClasses;
}

/**
 * Chuỗi class cố định của input văn bản.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function comboboxInputVariants(): string {
  return inputBaseClasses;
}

/**
 * Chuỗi class cố định của nút chevron toggle.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function comboboxTriggerVariants(): string {
  return triggerBaseClasses;
}

/**
 * Chuỗi class cố định của panel danh sách (portal).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function comboboxContentVariants(): string {
  return contentBaseClasses;
}

/**
 * Chuỗi class cố định của mục option.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function comboboxItemVariants(): string {
  return itemBaseClasses;
}

/**
 * Chuỗi class cố định của khối trống không kết quả.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function comboboxEmptyVariants(): string {
  return emptyBaseClasses;
}
