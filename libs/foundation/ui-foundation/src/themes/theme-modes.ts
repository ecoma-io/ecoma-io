/**
 * CSS class kích hoạt theme trên phần tử gốc (`<html>`) hoặc trên bất kỳ tổ
 * tiên nào của một subtree, khớp selector trong `styles/tokens.css` và
 * `@custom-variant dark` trong `styles/theme.css`. Class light/dark cùng cấp:
 * trong một câycon mang `.light`, giá trị light thắng ngay cả khi `<html>`
 * đang `.dark`, dùng để test song song hai theme mà không phụ thuộc toolbar.
 */

/**
 * Class kích hoạt light mode. Giá trị light cũng là mặc định qua `:root`;
 * class này chỉ cần khi subtree phải **đảm bảo** light giữa `.dark` kế thừa.
 */
export const lightThemeClassName = 'light';

/**
 * Class áp lên phần tử gốc (`<html>`) để kích hoạt dark mode. Áp trước khi
 * hydration để tránh nháy light mode trên SSR.
 */
export const darkThemeClassName = 'dark';
