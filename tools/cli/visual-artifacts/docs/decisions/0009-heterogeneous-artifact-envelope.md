# DEC-0009: Heterogeneous artifact envelope with per-type payloads

Status: Accepted

## Context

Platform vision trải từ graph (codebase map) sang report, lesson, video và UI artifact. Baseline chỉ có hai payload cụ thể; chưa chứng minh envelope hiện tại chứa được type không phải graph. Có áp lực mở rộng theo hai hướng: thêm meta-model graph/RDF trung tâm, hoặc giữ envelope và thêm type.

## Decision

Giữ envelope `{schema_version, artifact_type, payload}`. Mỗi type sở hữu JSON schema đóng, semantic parser và `payloadSchemaVersion` riêng; registry keyed `(typeId, formatId)` không đổi. Chứng minh bằng việc thêm `report` (payload schema v1) mà không sửa command hay lifecycle.

## Alternatives

- **Graph/RDF trung tâm**: mạnh cho quan hệ và composition, nhưng kéo theo query engine, schema node/edge và làm mọi type phụ thuộc meta-model chưa có consumer thứ hai. Loại.
- **Per-type top-level document**: bỏ envelope, mỗi type tự định nghĩa metadata; mất chỗ chung cho version/fingerprint/sidecar. Loại.
- **Envelope + per-type payload** (chọn): chi phí thấp, đã có validation/sidecar, mở rộng bằng registry entry.

## Consequences

- Thêm type không sửa core; chỉ thêm registry entry, schema, renderer, validator, fixture và authoring doc.
- Composition và cross-artifact reference không có sẵn; phải thiết kế riêng khi có nhu cầu (DEC-0014).
- Mỗi type phải tự đảm bảo semantic invariant bằng parser; JSON Schema không đủ.
