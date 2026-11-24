/**
 * Tên các token UI ngữ nghĩa (semantic UI tokens) được định nghĩa trong `styles/tokens.css`.
 * Mỗi token tương ứng với biến CSS `--ecoma-color-<name>` và có giá trị riêng cho light/dark.
 */
export const semanticTokenNames = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'accent',
  'accent-foreground',
  'muted',
  'muted-foreground',
  'border',
  'input',
  'ring',
  'destructive',
  'destructive-foreground',
  'success',
  'warning',
  'info',
] as const;

export type SemanticTokenName = (typeof semanticTokenNames)[number];
