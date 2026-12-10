# DEC-0014: Composition manifest deferred

Status: Accepted

## Context

Vision có composition giữa nhiều artifact (map + report + lesson). Baseline không có artifact reference; mỗi output là file độc lập. Có ba hướng: manifest tham chiếu, iframe nhúng, hoặc bundle tất cả vào một file.

## Decision

Chưa implement composition. Khi có nhu cầu thật, dùng **manifest tham chiếu**:

```json
{
  "schema_version": 1,
  "title": "Platform review",
  "items": [{ "artifact": "map.html", "sha256": "…", "role": "context" }]
}
```

Manifest chỉ chứa path, sha256 và role; không nhúng nội dung; artifact đơn lẻ giữ nguyên contract.

## Alternatives

- **Iframe nhúng**: đơn giản nhưng phá standalone-first, tạo trust boundary mới và coupling runtime giữa artifact. Loại.
- **Single-file bundle**: tốt cho phân phối một file nhưng khó rebuild từng phần, tăng coupling và kích thước. Loại.
- **Manifest tham chiếu** (chọn, defer): giữ artifact độc lập, composition là metadata + navigation.

## Consequences

- Hiện tại người dùng tự ghép file hoặc viết index bên ngoài; chấp nhận trong phạm vi platform.
- Khi làm, cần validator manifest và kiểm tra sha256; không đổi CLI hiện có nếu thêm lệnh/flag mới.
