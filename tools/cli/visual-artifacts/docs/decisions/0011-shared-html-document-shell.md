# DEC-0011: Shared standalone HTML document shell

Status: Accepted

## Context

Mỗi HTML renderer tự dựng DOCTYPE, CSP meta, metadata JSON, payload JSON và title. Khi thêm renderer thứ hai (`report`), logic này bị lặp; mọi sai lệch về CSP placement hoặc escaping `</script>` sẽ tạo lỗ hổng riêng ở từng renderer.

## Decision

Tạo `renderStandaloneHtml` trong `src/renderers/html-document.ts`, nhận `{title, metadata, payload, styles, runtimeScript, bodyHtml?}` và trả document hoàn chỉnh:

- DOCTYPE, `lang="en"`, charset, viewport.
- Canonical CSP meta trong `<head>`.
- Title escape HTML.
- Metadata/payload JSON escape `</script>` và ký tự điều khiển.
- Body root, style và runtime inline.

`codebase-map-html` và `report-html` đều dùng shell này.

## Alternatives

- **Template engine** (Handlebars/EJS): thêm dependency và ngôn ngữ template cho hai renderer, không giải quyết vấn đề escaping research. Loại.
- **Mỗi renderer tự dựng document**: giữ nguyên baseline, nhưng lặp logic và tăng nguy cơ drift CSP. Loại.
- **Shared string shell** (chọn): ít code nhất, escaping tập trung, output vẫn deterministic.

## Consequences

- Thêm HTML renderer mới chỉ cần styles/runtime/body; head contract do shell đảm bảo.
- Shell là điểm duy nhất để sửa CSP hoặc metadata format.
- Không có component system; renderer vẫn tự dựng DOM/SVG.
