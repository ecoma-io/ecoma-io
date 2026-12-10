/**
 * Tên các motion token được định nghĩa trong `styles/tokens.css`. Tên duration
 * tương ứng biến CSS `--ecoma-duration-<name>`, tên easing tương ứng
 * `--ecoma-ease-<name>`; tên utility Tailwind tương ứng là
 * `duration-<name>` / `ease-<name>` (xem theme.css). Motion token độc lập
 * theme: giá trị resolve giống hệt nhau ở light và dark.
 */
export const motionDurationNames = ['micro', 'standard', 'deliberate'] as const;

export type MotionDurationName = (typeof motionDurationNames)[number];

export const motionEaseNames = ['standard', 'enter', 'exit', 'spring'] as const;

export type MotionEaseName = (typeof motionEaseNames)[number];

/**
 * Tên các motion preset overlay được định nghĩa bằng keyframes trong
 * `styles/foundation.css` và các entry `--animate-ecoma-<name>` trong
 * `theme.css`. Utility Tailwind của preset `<name>` là `animate-ecoma-<name>`.
 */
export const motionPresetNames = [
  'fade-in',
  'fade-out',
  'overlay-in',
  'overlay-out',
  'spring-in',
] as const;

export type MotionPresetName = (typeof motionPresetNames)[number];
