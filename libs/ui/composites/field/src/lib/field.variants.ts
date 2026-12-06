/**
 * Hợp đồng biến thể của Field composite: wrapper dọc thu gọn (div) chứa
 * label, control, description và error. Chỉ dùng semantic token của
 * Foundation qua mapping `@theme inline`, không hardcode màu.
 */

const rootClasses = ['flex', 'flex-col', 'gap-1.5'].join(' ');

const descriptionClasses = ['text-xs', 'text-muted-foreground'].join(' ');

const errorClasses = ['text-xs', 'text-destructive'].join(' ');

export interface FieldProps {
  /**
   * Trạng thái lỗi của field: kích hoạt hiển thị FieldError (nếu có) và đưa
   * vào context mà control bên trong tiêu thụ qua `aria-invalid`.
   */
  invalid?: boolean;
  /**
   * Bỏ qua tự sinh id nội bộ: consumer cung cấp id cho control và association
   * label/control ngoài (label[for] tự ghép qua cùng id từ slot scope).
   * CHỈ đọc lúc khởi tạo (initial-only): đổi id sau khi mount không có hiệu
   * lực; tạo Field mới nếu cần id khác.
   */
  id?: string;
}

/**
 * Chuỗi class của root wrapper dọc.
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function fieldRootVariants(): string {
  return rootClasses;
}

/**
 * Chuỗi class của mô tả field (muted).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function fieldDescriptionVariants(): string {
  return descriptionClasses;
}

/**
 * Chuỗi class của message lỗi (destructive).
 * @returns Chuỗi class CSS phân tách bằng khoảng trắng.
 */
export function fieldErrorVariants(): string {
  return errorClasses;
}
