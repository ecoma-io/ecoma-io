/**
 * Hợp đồng class của Tooltip content: Tailwind semantic token qua mapping
 * `@theme inline`, không hardcode màu/hex. reka-ui cấp mở/đóng bằng
 * hover/focus, Esc dismiss và aria-describedby trên trigger; component này
 * chỉ bọc style token.
 */

export type TooltipSide = 'top' | 'right' | 'bottom' | 'left';

export interface TooltipProps {
  /** Vị trí content so với trigger. */
  side?: TooltipSide;
  /**
   * Độ trễ mở khi hover (ms); bỏ qua thì dùng mặc định của reka-ui.
   * Focus mở tức thời không theo delay này.
   */
  delayDuration?: number;
}

const contentClasses = [
  // Cặp đã enforce: primary trên primary-foreground, tooltip inverse
  // trên nền trang.
  'bg-primary',
  'text-primary-foreground',
  'rounded-md',
  'px-3',
  'py-1.5',
  'text-xs',
  'shadow-md',
  // Wrap thay vì tràn ngang khi nội dung dài (1.4.10).
  'max-w-64',
  'text-wrap',
  'z-50',
  // Chỉ fade-in khi ĐANG MỞ, gate theo data-state của reka (delayed-open khi
  // hover, instant-open khi focus, tooltip không dùng open/closed như dialog).
  // BẮT BUỘC gate theo state, không animate mount thuần: khi đóng, class
  // ngừng match → computed animation-name về 'none' → Presence của reka
  // unmount tức thời. Không gate thì Presence thấy animation name còn gắn
  // trên element và treo ở unmountSuspended chờ animationend không bao giờ
  // đến (animation enter đã chạy xong từ lúc mở). motion-safe: reduce thì
  // không animation nào, nội dung vẫn hiện đầy đủ (keyframes chỉ set
  // opacity from). Không có exit animation, tooltip phải biến mất tức thời.
  'motion-safe:data-[state=delayed-open]:animate-ecoma-fade-in',
  'motion-safe:data-[state=instant-open]:animate-ecoma-fade-in',
].join(' ');

/**
 * Chuỗi class của nội dung tooltip.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function tooltipContentVariants(): string {
  return contentClasses;
}
