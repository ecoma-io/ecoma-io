/**
 * Tên các token thương hiệu (brand tokens) thể hiện bản sắc sản phẩm.
 * Mỗi token tương ứng với biến CSS `--ecoma-brand-<name>`; từng sản phẩm
 * ghi đè giá trị của riêng mình mà không thay đổi token ngữ nghĩa.
 */
export const brandTokenNames = ['primary', 'secondary', 'accent'] as const;

export type BrandTokenName = (typeof brandTokenNames)[number];
