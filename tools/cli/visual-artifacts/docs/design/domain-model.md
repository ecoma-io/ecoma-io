# Domain Model

Thiết kế Phase 1 — các khái niệm domain, cái nào trở thành code, cái nào chỉ là data. Nguyên tắc: chỉ tạo abstraction khi có invariant hoặc behavior thật; không tạo một class cho mỗi khái niệm.

## Concepts → code mapping

| Khái niệm           | Hình thức trong code                                                                        | Lý do                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Artifact Type       | **Data**: registry entry `defineArtifactType()`                                             | Không có behavior riêng; nó là schema + fixtures + tham chiếu. Type mới = data mới, không subclass.      |
| Artifact Format     | **Data**: formatId + validator format-level                                                 | Format quy định output contract (HTML standalone / video); behavior nằm ở renderer.                      |
| Artifact (instance) | **Không có class** — là cặp file trên disk: output + sidecar `.va.json`                     | Artifact không sống trong runtime CLI; CLI chỉ sinh/đọc. State = files, không phải objects trong bộ nhớ. |
| Artifact Source     | **Interface** `SourceAdapter` (1 method)                                                    | Có invariant thật: adapter phải deterministic và có fingerprint.                                         |
| Artifact Metadata   | **Data + schema**: JSON Schema (ajv) cho embedded metadata và sidecar                       | Contract validate được; không class.                                                                     |
| Artifact Version    | **Field theo contract** (schema_version + generator_version + source_fingerprints)          | Không có logic version riêng; version guard là một compare function.                                     |
| Artifact Generation | **Function** `build()` trong domain                                                         | Orchestrates: load source → validate payload → render → validate output → write + sidecar.               |
| Artifact Validation | **Interface** `OutputValidator` per format + payload validation = ajv schema của type (F12) | Invariant thật: findings list có severity, exit code phụ thuộc.                                          |
| Artifact Output     | **Data contract** (HTML structure section trong contracts.md)                               | Không class.                                                                                             |
| Artifact Renderer   | **Interface** `Renderer` keyed (typeId, formatId)                                           | DEC-0006.                                                                                                |
| Artifact Runtime    | **Không tồn tại trong CLI**                                                                 | Runtime là vanilla JS inline trong artifact — asset của renderer, không phải domain.                     |

Không tạo class `Artifact`, `ArtifactVersion`, `ArtifactGeneration` — chúng là data + functions. Đây là quyết định có chủ đích sau khi đánh giá từng khái niệm.

## Invariants (domain-level, testable)

1. Mọi payload vào renderer đã pass schema của type — renderer không tự validate schema.
2. Mọi output artifact phải pass format validator trước khi được ghi ra đích chính thức; nếu validate fail → không ghi output (atomic: ghi temp rồi rename).
3. Fingerprint là pure function của adapter output (canonicalized JSON sort-key, sha256) — cùng input cùng fingerprint.
4. Sidecar luôn đi kèm output và ghi cùng lúc; thiếu sidecar → artifact không hợp lệ cho regenerate/drift check.
5. Registry lookup `(typeId, formatId)` thiếu renderer → lỗi rõ ràng với danh sách cặp khả dụng (từ `list` command).
6. Version guard: `schema_version` của source/output vượt mức renderer hiểu → lỗi "update the tool", không bao giờ mis-render.

## Lifecycle mapping

- `build` = Author → Generate → Validate → Distribute-ready (ghi output + sidecar).
- `validate` = kiểm lại artifact trên disk: format validator + embedded/sidecar static-fields equality + sidecar existence (F6 — drift chỉ do `build` báo cáo, không re-run adapter).
- `inspect` = đọc sidecar + embedded metadata, emit JSON cho automation.
- `list` = đọc registry, emit types + formats + renderer pairs.
- Regenerate = `build` lại trên cùng source; drift check = so `source_fingerprints` trong sidecar với fingerprint hiện tại của adapter output (làm qua `validate --check-drift`? Đơn giản hơn: `build` in drift vào output JSON; `validate` chỉ kiểm cấu trúc. Tránh thêm command cho tính năng chưa có use case).

## Node/edge kinds (data-level extension point)

- Node `kind`: `app | lib | tool | infra | e2e | external` (codebase map v1 — suy từ projectType + vị trí folder; `external` dành cho node ngoài workspace, future).
- Edge `kind`: `static | implicit` (từ nx dependency type; `build` có thể thêm khi nx expose).
- Renderer chỉ ánh xạ kind → color/shape qua bảng cấu hình; thêm kind mới không sửa renderer core (fallback styling cho kind chưa biết — hiển thị bằng style mặc định, không crash).
