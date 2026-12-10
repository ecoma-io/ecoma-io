# DEC-0010: Evidence-backed report artifact model

Status: Accepted

## Context

Nhóm report/research (security review, audit, impact analysis, PR review) là phần lớn giá trị vision nhưng baseline không có artifact type nào ngoài graph và video. Cần một model buộc traceability thay vì cho phép HTML/Markdown tự do — nếu không, artifact sẽ là dashboard trang trí hoặc văn bản không kiểm chứng được.

## Decision

Thêm artifact type `report`, payload schema v1:

- Finding bắt buộc `id`, `title`, `severity`, `status`, `confidence`, `summary`, `evidence`.
- Evidence có `kind` đóng (`file`, `commit`, `command`, `url`, `artifact`, `observation`), `ref` và optional `path`/`line`/`detail`.
- Semantic gate: `file` phải có `path`; `commit` phải là hex 7–40; `url` phải là http(s); `resolved` phải có `resolution`; id finding và section unique.
- Renderer HTML standalone với filter severity/status/confidence, search, count live region, empty state.
- URL evidence render dạng text, không phải link.

## Alternatives

- **Document block tự do** (heading/paragraph/list): linh hoạt nhưng không kiểm được cấu trúc, không filter được, dễ thành Markdown đội lốt HTML. Loại.
- **Markdown làm nguồn chính rồi render HTML**: đơn giản cho author nhưng không có evidence/status/confidence, trái principle evidence-backed. Loại.
- **Finding có evidence** (chọn): cưỡng chế traceability, hỗ trợ filter và verification, phù hợp agent author + CLI validate.

## Consequences

- Report không tự thu thập evidence; author phải đọc source/chạy lệnh và ghi ref thật.
- Không render Markdown; summary/section là plain text.
- `status: disputed` chỉ là nhãn, không mô hình hóa verdict độc lập; trade-off nằm trong section.
- Schema đóng: thêm field phải tăng `payloadSchemaVersion` nếu breaking, và cập nhật authoring doc.
