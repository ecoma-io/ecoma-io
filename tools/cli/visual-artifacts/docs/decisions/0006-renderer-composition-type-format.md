# DEC-0006: Renderer registry is keyed by (typeId, formatId)

Status: Accepted (resolve adversarial review F2)

## Context

Một artifact cụ thể là cặp (artifact type × format): codebase-map→HTML, codebase-map→video. Architecture proposal ban đầu mơ hồ giữa "renderer per type" và "renderer per format" — Phase 4 (video) không thể implement song song khi điểm này chưa chốt.

## Decision

Renderer registry keyed by `(typeId, formatId)`. Thêm format = implement renderer cho type mong muốn; thêm type = implement renderer cho format mong muốn. HTML runtime template dùng chung một nơi cho mọi type. Không tạo abstraction trung gian "view-model → format renderer" cho đến khi format thứ hai thực sự cần (learning packages là boundary-only trong v1).

## Alternatives

- Renderer per type (mỗi type tự render mọi format): mỗi format mới phải sửa mọi type — vi phạm "thêm format không đổi core".
- Renderer per format thuần với intermediate view-model bắt buộc: tạo abstraction trước khi có format thứ hai — vi phạm nguyên tắc no-abstraction-before-evidence.
- Two-layer composition (type → view-model → format renderer): deferred; chỉ mở khi learning packages vào phạm vi thật.

## Consequences

- Registry lookup là một map hai chiều đơn giản; thiếu renderer cho cặp (type, format) là lỗi rõ ràng ở build.
- Mỗi renderer nhận payload đã validate theo schema của type — video renderer (Phase 4) không reimplement type knowledge, nó transform payload thành video source project rồi delegate HyperFrames.
