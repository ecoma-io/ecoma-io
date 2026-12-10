# DEC-0012: HTML runtime interaction and accessibility contract

Status: Accepted

## Context

Codebase map runtime có các lỗi thực đã được tái lập bằng Chromium: pointer capture trên viewport chặn click vào node; không có cách fit toàn bộ graph sau khi pan/zoom; node fill `lib` và `infra` không đạt WCAG AA với chữ trắng 13px; SVG/node thiếu role, accessible name và focus management; không có live region cho kết quả search.

Đây là artifact hiển thị chính của platform, nên chất lượng tương tác là một phần của contract, không phải polish tùy chọn.

## Decision

Chốt contract runtime cho HTML artifact:

- Pointer capture chỉ bắt đầu sau khi vượt ngưỡng drag 3px; click không bị nuốt.
- Có zoom in/out/fit bằng button có accessible name; fit clamp scale 0.1–1.
- Node là `role="button"`, có `aria-label` gồm label + kind; keyboard Enter/Space mở drawer.
- Drawer là `role="region"` có label; mở drawer chuyển focus vào nút close; Escape đóng và trả focus về node.
- Search/filter cập nhật count qua `role="status" aria-live="polite"`.
- Màu node đạt contrast ≥ 4.5:1 với chữ trắng; sublabel không dùng opacity làm giảm contrast.
- Layout không horizontal scroll ở 390px.
- Không dùng `innerHTML` cho payload; dùng `textContent`.

## Alternatives

- **Giữ baseline + chỉ sửa click**: rẻ nhưng vẫn thiếu fit/a11y/contrast; artifact không đạt WCAG. Loại.
- **Dùng thư viện pan/zoom (d3-zoom, panzoom)**: giảm code gesture nhưng thêm dependency, khó kiểm soát pointer capture và keyboard semantics; không cần cho nhu cầu hiện tại. Loại.
- **Hand-rolled tối thiểu + test/browser verification** (chọn): ít code, kiểm soát được hành vi, không thêm dependency.

## Consequences

- Runtime phức tạp hơn nhưng có test jsdom cho cấu trúc và browser probe cho hành vi thật.
- Fit thay đổi transform; test cũ dựa trên tọa độ node phải cập nhật theo path đã trim.
- Browser verification hiện là thủ công; E2E project là follow-up (roadmap 5.1).
