/**
 * Hợp đồng class của Dialog (overlay + content): Tailwind semantic token
 * qua mapping `@theme inline`, không hardcode màu/hex. reka-ui cấp focus
 * trap, Esc/overlay close, aria-labelledby/describedby; component này chỉ
 * bọc style token.
 */

export interface DialogProps {
  /** Tiêu đề: BẮT BUỘC: dialog không tên bị axe chặn (accessible name). */
  title: string;
  /** Mô tả bổ sung, gắn qua aria-describedby. */
  description?: string;
}

const overlayClasses = [
  // Scrim tối: light dùng foreground (gần đen) pha 40%; dark dùng background
  // (gần đen) pha 40%; token thuần, không hex, giữ mục đích "làm mờ" ở cả
  // hai theme.
  'bg-foreground/40',
  'dark:bg-background/40',
  'fixed',
  'inset-0',
  'z-50',
  // Motion preset của Foundation: fade theo data-state của reka-ui. Chỉ
  // fade (không scale), vì scrim full-viewport scale sẽ lộ góc trong lúc enter.
  // motion-safe gate: prefers-reduced-motion: reduce thì class không match,
  // không có animation nào; Presence của reka thấy animation none sẽ unmount
  // tức thời, scrim vẫn hiện đầy đủ (keyframes chỉ set opacity from/to).
  // Dùng motion-safe thay cho motion-reduce:animate-none vì variant
  // data-[state=...] sort sau motion-reduce: trong CSS phát sinh, chỉ dùng
  // motion-reduce:animate-none sẽ không thắng được data-state animate.
  'motion-safe:data-[state=open]:animate-ecoma-fade-in',
  'motion-safe:data-[state=closed]:animate-ecoma-fade-out',
].join(' ');

const contentClasses = [
  'bg-card',
  'text-card-foreground',
  'border',
  'border-input',
  'rounded-lg',
  'shadow-lg',
  'fixed',
  'top-1/2',
  'left-1/2',
  '-translate-x-1/2',
  '-translate-y-1/2',
  'z-50',
  'w-full',
  'max-w-lg',
  // Nội dung dài hơn viewport: panel tự cuộn dọc trong cap 85dvh; modal
  // scroll-lock khoá body, không có cap thì phần nội dung trượt ra ngoài
  // viewport là KHÔNG thể với tới (scrollbar riêng của panel, trong rounded-lg).
  'max-h-[85dvh]',
  'overflow-y-auto',
  'p-6',
  'flex',
  'flex-col',
  'gap-2',
  // FocusScope của reka đặt focus lên content: container không vẽ focus ring
  // riêng (2.4.7 thuộc control bên trong, có pattern focus-visible của chúng).
  'focus:outline-none',
  // Enter/exit preset fade + scale 0.97: ngôn ngữ overlay của shadcn gốc,
  // không bounce/overshoot. Centering (-translate-*) của Tailwind v4 dùng
  // property `translate` độc lập với `transform` được animate, nên không giật
  // vị trí. Presence của reka giữ element đến animationend khi exit;
  // reduced motion thì không có animation nào (motion-safe) → đóng tức
  // thời, content vẫn hiện ngay.
  'motion-safe:data-[state=open]:animate-ecoma-overlay-in',
  'motion-safe:data-[state=closed]:animate-ecoma-overlay-out',
].join(' ');

const titleClasses = ['text-lg', 'font-semibold', 'text-card-foreground'].join(
  ' ',
);

const descriptionClasses = ['text-sm', 'text-foreground'].join(' ');

/**
 * Chuỗi class của overlay scrim.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dialogOverlayVariants(): string {
  return overlayClasses;
}

/**
 * Chuỗi class của panel nội dung dialog.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dialogContentVariants(): string {
  return contentClasses;
}

/**
 * Chuỗi class của tiêu đề dialog.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dialogTitleVariants(): string {
  return titleClasses;
}

/**
 * Chuỗi class của mô tả dialog.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function dialogDescriptionVariants(): string {
  return descriptionClasses;
}
