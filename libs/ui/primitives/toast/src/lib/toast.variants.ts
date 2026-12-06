/**
 * Hợp đồng biến thể của Toast (viewport + item + title + description +
 * close): class Tailwind theo semantic token qua mapping `@theme inline`,
 * không hardcode màu. data-state (open/closed) của reka-ui điều khiển cặp
 * animation enter/exit; data-status cho icon trạng thái.
 */

// Viewport: khối ol cố định góc dưới-phải, stack dọc các toast. reka KHÔNG
// đặt position, định vị là trách nhiệm của class này. z-50 ngang hàng các
// portal panel khác (dropdown/combobox content).
const viewportBaseClasses = [
  'fixed',
  'bottom-0',
  'right-0',
  'z-50',
  'm-0',
  'flex',
  'max-h-screen',
  'w-full',
  'max-w-sm',
  'list-none',
  'flex-col',
  'gap-2',
  'p-4',
  'outline-none',
].join(' ');

// Item (li của ToastRoot): nền card + viền + shadow. Motion contract:
// enter fade-in (ease-enter) khi mở, EXIT fade-out (ease-exit) khi đóng,
// reka Presence giữ mounted tới animationend nên exit chạy trọn; cả hai gate
// motion-safe nên reduced-motion đóng/mở tức thời. Swipe của reka (đóng khi
// vuốt qua threshold) hoạt động ở tầng JS; hiệu ứng translate-theo-tay
// chưa style (shortcut: thiếu phản hồi hình ảnh khi vuốt, nâng khi cần).
const rootBaseClasses = [
  'relative',
  'flex',
  'items-start',
  'gap-3',
  'rounded-md',
  'border',
  'border-input',
  'bg-card',
  'text-card-foreground',
  'p-4',
  'pr-9',
  'shadow-lg',
  'motion-safe:data-[state=open]:animate-ecoma-fade-in',
  'motion-safe:data-[state=closed]:animate-ecoma-fade-out',
].join(' ');

const titleBaseClasses = ['text-sm', 'font-medium'].join(' ');

const descriptionBaseClasses = [
  'mt-1',
  'text-sm',
  'text-muted-foreground',
].join(' ');

// Nút close: icon X ở góc phải, opacity nhấn mạnh qua transition-colors
// duration-micro (đọc như tức thời); focus ring đạt 3:1 trên card.
const closeBaseClasses = [
  'absolute',
  'top-2',
  'right-2',
  'inline-flex',
  'size-6',
  'items-center',
  'justify-center',
  'rounded-sm',
  'text-card-foreground',
  'opacity-50',
  'transition-colors',
  'duration-micro',
  'ease-standard',
  'motion-reduce:transition-none',
  'hover:opacity-100',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
].join(' ');

export interface ToastItemProps {
  /**
   * Object toast từ store của provider (useToast().toasts), ToastRoot
   * nhận nguyên object để reka quản lý timer/presence theo id. Cấu trúc
   * khớp ToastObject của reka-ui (updateKey dùng nội bộ bởi reka).
   */
  toast: {
    id: string;
    open: boolean;
    title?: string;
    description?: string;
    status?: string;
    updateKey: number;
  };
}

export interface ToastProviderProps {
  /** Thời gian tự đóng mặc định (ms) cho toast không khai báo duration. */
  duration?: number;
}

/**
 * Chuỗi class cố định của khối viewport (ol) chứa stack toast.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function toastViewportVariants(): string {
  return viewportBaseClasses;
}

/**
 * Chuỗi class cố định của một item toast (li).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function toastRootVariants(): string {
  return rootBaseClasses;
}

/**
 * Chuỗi class cố định của tiêu đề toast.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function toastTitleVariants(): string {
  return titleBaseClasses;
}

/**
 * Chuỗi class cố định của mô tả toast.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function toastDescriptionVariants(): string {
  return descriptionBaseClasses;
}

/**
 * Chuỗi class cố định của nút đóng toast.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function toastCloseVariants(): string {
  return closeBaseClasses;
}
