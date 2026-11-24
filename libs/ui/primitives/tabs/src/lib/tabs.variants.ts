/**
 * Hợp đồng biến thể của Tabs (list/trigger/content): class Tailwind theo
 * semantic token qua mapping `@theme inline`, không hardcode màu. data-state
 * của reka-ui (`active`/`inactive`) là key cho trạng thái.
 */

// List: track nền muted; trigger active là panel bg-background nổi trên track
// (ngôn ngữ shadcn). Cặp nền track/panel không nằm trong ma trận contrast đã
// enforce, trạng thái active được truyền đạt bằng TEXT (foreground trên
// background, cặp đã enforce) + shadow; ranh giới track chỉ mang trang trí
// (loại trừ có lý do trong accessibility.md, cùng cơ chế border-input của
// Button/Input/Switch).
const listClasses = [
  'inline-flex',
  'items-center',
  'justify-center',
  'rounded-lg',
  'bg-muted',
  'p-1',
  'text-muted-foreground',
].join(' ');

// Trigger: đổi màu active qua transition-colors với duration-micro +
// ease-standard (feedback màu là thay đổi trạng thái nhẹ, micro, không
// deliberate); nội dung panel đổi bằng fade-in enter-only của Motion.
const triggerClasses = [
  'inline-flex',
  'items-center',
  'justify-center',
  'whitespace-nowrap',
  'rounded-md',
  'px-3',
  'py-1',
  'text-sm',
  'font-medium',
  // Press control (quy tắc ở button.variants.ts): `transition` đầy đủ để
  // scale nhấn + shadow-sm của active cùng chuyển mượt với màu.
  'transition',
  'duration-micro',
  'ease-standard',
  'motion-safe:active:scale-95',
  'motion-reduce:transition-none',
  'ease-standard',
  'motion-reduce:transition-none',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'disabled:cursor-not-allowed',
  'disabled:opacity-50',
  'data-[state=active]:bg-background',
  'data-[state=active]:text-foreground',
  'data-[state=active]:shadow-sm',
].join(' ');

// Content: fade-in enter-only khi ACTIVE, gate data-state BẮT BUỘC vì
// TabsContent là element Presence của reka: khi inactive, class ngừng match →
// animation-name none → unmount tức thời; nếu animate không gate, Presence
// treo ở unmountSuspended chờ animationend không bao giờ tới (cùng race đã
// ghi nhận ở Tooltip/CheckboxIndicator). motion-safe gate cho reduced motion.
// Content focusable (reka đặt tabindex=0): focus-visible ring đúng pattern
// 2px outline-ring đã enforce, content là tab stop thật theo APG.
const contentClasses = [
  'mt-2',
  'focus-visible:outline-2',
  'focus-visible:outline-offset-2',
  'focus-visible:outline-ring',
  'motion-safe:data-[state=active]:animate-ecoma-fade-in',
].join(' ');

/**
 * Chuỗi class cố định của tab list (track nền muted).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function tabsListVariants(): string {
  return listClasses;
}

/**
 * Chuỗi class cố định của tab trigger.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function tabsTriggerVariants(): string {
  return triggerClasses;
}

/**
 * Chuỗi class cố định của tab panel nội dung.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function tabsContentVariants(): string {
  return contentClasses;
}
