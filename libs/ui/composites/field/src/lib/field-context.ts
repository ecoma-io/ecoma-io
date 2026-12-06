import { inject, type InjectionKey } from 'vue';

/**
 * Loại phần tử con đăng ký id vào context: thứ tự ghép aria-describedby là
 * description trước, error sau (gợi ý trước, báo lỗi sau, theo đề xuất WCAG).
 */
export type FieldPartKind = 'description' | 'error';

/**
 * Context của Field composite: một nguồn id duy nhất cho association
 * label/control/description/error. Root provide() context này; các phần tử
 * con (FieldLabel, FieldDescription, FieldError) tiêu thụ qua
 * `useFieldContext`, control của consumer nhận giá trị qua slot scope.
 */
export interface FieldContext {
  /** Id duy nhất của field; label[for] và control cùng dùng id này. */
  id: string;
  /**
   * Giá trị aria-describedby hiện hành: các id description + error đang tồn
   * tại trong DOM, phân tách khoảng trắng; undefined khi không có gì. Thay
   * đổi reactive khi FieldError hiện/ẩn.
   */
  describedBy: () => string | undefined;
  /** Trạng thái lỗi của field; control đọc để đặt aria-invalid. */
  invalid: () => boolean;
  /** Đăng ký id của phần tử con vào chuỗi describedBy. */
  register: (kind: FieldPartKind, id: string) => void;
  /** Gỡ đăng ký khi phần tử con unmount để không để IDREF treo. */
  unregister: (kind: FieldPartKind, id: string) => void;
}

export const FIELD_CONTEXT_KEY: InjectionKey<FieldContext> = Symbol(
  'ecoma-field-context',
);

/**
 * Inject context của Field; dùng bên trong các phần tử con của composite
 * (FieldLabel, FieldDescription, FieldError hoặc phần tử custom của consumer).
 * @param component - Tên component gọi, chỉ để làm rõ thông điệp lỗi.
 * @returns Context của Field bao quanh.
 * @throws Error khi gọi ngoài phạm vi của Field.
 */
export function useFieldContext(component: string): FieldContext {
  const context = inject(FIELD_CONTEXT_KEY);
  if (!context) {
    throw new Error(`${component} must be used inside a Field component`);
  }
  return context;
}
