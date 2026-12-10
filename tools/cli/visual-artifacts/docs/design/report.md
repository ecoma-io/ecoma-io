# Report Artifact Design

## Purpose and scope

`report` là artifact type thứ hai của Visual Artifacts, chứng minh mô hình artifact không bị ràng buộc vào graph. Payload mô tả một báo cáo phân tích có cấu trúc: finding, severity, status, confidence, evidence và các section ngữ cảnh. Renderer HTML dựng một trang standalone có filter, search, badge và evidence list; mọi dữ liệu nằm trong payload đã qua schema và semantic validation, runtime không gọi network.

Type này phục vụ nhóm B (report/research) trong vision dài hạn — security review, audit, impact analysis, PR review — nhưng bản thân nó không sinh nội dung. CLI chỉ kiểm tra cấu trúc và render; agent hoặc người viết payload. Đây là ranh giới two-stage: phần cơ học deterministic, phần đọc hiểu do AI/human author và phải qua validation.

## Schema payload (version 1)

Top-level object, `additionalProperties: false`:

| Field      | Bắt buộc | Ý nghĩa                                                         |
| ---------- | -------- | --------------------------------------------------------------- |
| `title`    | Có       | Tiêu đề báo cáo, 1–200 ký tự                                    |
| `summary`  | Có       | Tóm tắt 1–4000 ký tự                                            |
| `scope`    | Không    | Phạm vi review (project, path, commit range), tối đa 2000 ký tự |
| `lang`     | Không    | Mã ngôn ngữ BCP-47 cho `<html lang>`, mặc định `en`             |
| `findings` | Có       | Mảng ít nhất một finding                                        |
| `sections` | Không    | Mảng section ngữ cảnh (method, limitations, references, …)      |

Mỗi finding có `id`, `title`, `severity`, `status`, `confidence`, `summary`, `evidence` bắt buộc; `impact`, `resolution`, `tags` tùy chọn. `id` theo kebab-case và unique trong toàn bộ report. `severity` nhận `critical | high | medium | low | info`; `status` nhận `confirmed | disputed | open | resolved`; `confidence` nhận `high | medium | low`.

Mỗi section có `id` kebab-case unique, `title` và `paragraphs` (ít nhất một đoạn). Section không lồng nhau ở schema v1; cấu trúc sâu hơn chỉ được thêm khi có nhu cầu thực và tăng `payloadSchemaVersion`.

## Evidence contract

Evidence là mảng ít nhất một phần tử cho mỗi finding. Mỗi evidence có `kind`, `ref` bắt buộc và `path`, `line`, `detail` tùy chọn:

| Kind          | Ràng buộc semantic                                |
| ------------- | ------------------------------------------------- |
| `file`        | Phải có `path`                                    |
| `commit`      | `ref` phải là hex sha 7–40 ký tự                  |
| `command`     | Không ràng buộc thêm; dùng cho lệnh đã chạy       |
| `url`         | `ref` phải bắt đầu bằng `http://` hoặc `https://` |
| `artifact`    | Không ràng buộc thêm; trỏ tới output đã build     |
| `observation` | Không ràng buộc thêm; quan sát không tái lập được |

Semantic gate bổ sung: finding có `status: resolved` bắt buộc có `resolution`. Finding trùng id, section trùng id, evidence `file` thiếu path, commit không phải hex, URL không phải http(s) đều bị từ chối với `ArtifactError` trước khi render.

### Evidence resolution (build-time)

Sau schema, build chạy content check `evidence-resolution` (DEC-0016). Đường dẫn evidence là **workspace-relative**; build resolve chúng trên `workspaceRoot` của tiến trình:

| Kind          | Kiểm tra khi build                                                                | Finding code khi hỏng                                                                     |
| ------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `file`        | `path` tồn tại và là file; nếu có `line`, dòng đó không vượt quá số dòng của file | `VA-REPORT-EVIDENCE-FILE-MISSING` (error), `VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE` (error) |
| `artifact`    | `ref` tồn tại như file trong workspace                                            | `VA-REPORT-EVIDENCE-ARTIFACT-MISSING` (error)                                             |
| `commit`      | `git cat-file -e <sha>^{commit}` chạy được và object tồn tại                      | `VA-REPORT-EVIDENCE-COMMIT-UNKNOWN` (error)                                               |
| `url`         | Không resolve — cần network, phá determinism                                      | —                                                                                         |
| `command`     | Không resolve — không thực thi lệnh của payload                                   | —                                                                                         |
| `observation` | Không resolve — bản chất không tái lập                                            | —                                                                                         |

Mọi lỗi trên là error finding, build ghi `written: false` và **không ghi file nào**. Hai trường hợp downgrade thành warning thay vì chặn build: file không đọc được để đếm dòng (`VA-REPORT-EVIDENCE-UNREADABLE`, ví dụ file nhị phân hoặc lớn hơn 5 MiB) và git không khả dụng (`VA-REPORT-EVIDENCE-COMMIT-UNVERIFIED`).

Đường dẫn không an toàn bị từ chối trước khi chạm filesystem: absolute path, segment `.`/`..`, và Windows drive prefix trả `VA-REPORT-EVIDENCE-PATH-UNSAFE`. Probe còn resolve `realpath` trước khi đọc: path hợp lệ về lexical nhưng là symlink trỏ ra ngoài workspace root được coi như không tồn tại, nhờ vậy payload không thể khiến build đọc ngoài workspace root kể cả qua symlink.

Hệ quả cần biết: clone shallow có thể báo `VA-REPORT-EVIDENCE-COMMIT-UNKNOWN` cho commit ngoài độ sâu clone — đây là fail-closed có chủ đích; fetch đủ history hoặc đổi evidence. Build report vì thế phụ thuộc trạng thái working tree, trong khi fingerprint sidecar vẫn chỉ phủ payload tác giả.

Evidence không được render thành link. URL hiển thị dạng text để artifact không tạo navigation ra ngoài; đây là lựa chọn có chủ đích khớp với security posture của HTML artifact. Người đọc copy URL nếu cần.

## Renderer HTML

`report-html` dùng `renderStandaloneHtml` chung với codebase-map: cùng DOCTYPE, canonical CSP meta trong `<head>`, metadata JSON, payload JSON đã escape, style và runtime inline. `<html lang>` lấy từ payload `lang` (mặc định `en`) để screen reader đọc đúng ngôn ngữ. Output deterministic theo payload và render context.

Runtime dựng:

- Header gồm `title`, `summary`, `scope`, thống kê finding.
- Filter bar: severity, status, confidence và search theo id/title/summary/tags/impact.
- `role="status"` với `aria-live="polite"` cho số finding đang hiển thị.
- Finding dạng `article` với badge severity/status/confidence, summary, impact, evidence, resolution và tags.
- Section ngữ cảnh dưới danh sách finding.
- Empty state khi filter không khớp.

Badge dùng cặp màu đã kiểm contrast với chữ trắng; layout chuyển một cột dưới 640px. Runtime không dùng `innerHTML` cho nội dung payload; mọi text đi qua `textContent`.

## Authoring workflow

1. Xác định scope và thu thập evidence trước khi viết finding.
2. Viết payload JSON theo schema; mỗi finding phải có ít nhất một evidence tái lập được, đường dẫn ghi theo workspace root.
3. Build qua CLI với `--source-type inline` và `--out <path>.html`, hoặc `--slug` để lưu theo cấu trúc chuẩn.
4. Nếu schema, semantic validation hoặc evidence resolution thất bại, sửa payload; không bỏ evidence để vượt gate.
5. Dùng `validate` trên output và `inspect` để đọc metadata/sidecar.

Ví dụ wrapper tối thiểu:

```json
{
  "schema_version": 1,
  "artifact_type": "report",
  "payload": {
    "title": "Dependency hardening review",
    "summary": "One confirmed finding in the publication path.",
    "findings": [
      {
        "id": "atomic-publication",
        "title": "Sidecar is renamed last",
        "severity": "high",
        "status": "confirmed",
        "confidence": "high",
        "summary": "An interrupted build leaves a missing sidecar, not a mismatched pair.",
        "evidence": [
          {
            "kind": "file",
            "ref": "tools/cli/visual-artifacts/src/domain/sidecar.ts",
            "path": "tools/cli/visual-artifacts/src/domain/sidecar.ts",
            "line": 136
          }
        ]
      }
    ]
  }
}
```

## Limits and non-goals

- Report không phải editor và không tự động thu thập evidence; agent phải đọc source, chạy lệnh và ghi lại kết quả thật.
- `status: disputed` chỉ là nhãn ngữ nghĩa; schema không mô hình hóa verdict của verifier độc lập hoặc trade-off. Các mục đó thuộc section hoặc finding riêng.
- Không có cross-artifact reference ở schema v1; `kind: artifact` chỉ là path được resolve tại build, chưa có hash ràng buộc nội dung.
- Không render Markdown trong `summary`, `paragraphs` hay `detail`; nội dung là plain text.
- Không có filtering theo tag hoặc evidence kind; thêm khi có nhu cầu được chứng minh.
