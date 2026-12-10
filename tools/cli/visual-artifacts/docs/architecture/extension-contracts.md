# Extension Contracts

## Purpose

Tài liệu này chốt các contract mà một artifact type, format, source hoặc surface mới phải tuân theo, cùng những contract đang được **đề xuất** nhưng chưa implement. Contract đã implement là normative; contract đề xuất chỉ có hiệu lực khi có consumer thật và ADR tương ứng được chấp nhận.

## Implemented contracts

### ArtifactTypeEntry

Mỗi type đăng ký qua `defineArtifactType` và phải cung cấp:

```ts
interface ArtifactTypeEntry {
  readonly typeId: string;
  readonly payloadSchema: SchemaObject;
  readonly payloadSchemaVersion: number;
  readonly fixtures: readonly unknown[];
  readonly authoringRef: string;
  readonly contentChecks?: readonly ContentCheck[];
}

interface ContentCheck {
  readonly id: string;
  check(
    payload: unknown,
    context: { readonly workspaceRoot: string },
  ): readonly Finding[] | Promise<readonly Finding[]>;
}
```

Invariant:

- `payloadSchema` đóng hoàn toàn ở mọi object level (`additionalProperties: false`), trừ khi có lý do và test chứng minh.
- `parsePayload` chỉ dùng cho semantic rule JSON Schema không diễn đạt được; lỗi phải là `ArtifactError` với path cụ thể.
- `fixtures` phải parse được và render được qua mọi format đã đăng ký cho type đó.
- `payloadSchemaVersion` tăng khi thay đổi breaking; thay đổi additive không đổi version nhưng phải giữ payload cũ hợp lệ.
- `contentChecks` chạy sau schema validation và trước render; error finding hủy build trước khi ghi bất kỳ file nào, warning được mang vào summary. Check nhận `workspaceRoot` qua context, không tự đọc cwd, và nhận payload đã validate nên không lặp lại shape validation. I/O phải đi qua dependency được inject để logic quyết định vẫn unit-test được (DEC-0016).
- Check không được chạy network, không thực thi lệnh từ payload, và không đọc ngoài `workspaceRoot`; path từ payload phải bị từ chối nếu absolute hoặc chứa segment `.`/`..`, và symlink resolve ra ngoài root phải bị coi như file không tồn tại.

### SourceAdapter

```ts
interface SourceAdapter {
  readonly sourceType: string;
  load(ref: SourceRef, context: SourceContext): Promise<SourceResult>;
}
```

`SourceResult` mang envelope, fingerprint và thông tin source. Adapter phải deterministic với cùng input; mọi subprocess phải có timeout và cleanup.

### Renderer

```ts
interface Renderer {
  readonly typeId: string;
  readonly formatId: string;
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput>;
}
```

- Trả `bytes`, `formatId`, `sidecarPatch`; không tự ghi file.
- `sidecarPatch` không được chứa field do domain sở hữu (`sidecar.ts` chặn).
- Với format `html`, renderer phải dùng `renderStandaloneHtml` để bảo đảm CSP/title/metadata thống nhất.
- Output phải deterministic: cùng payload + context + generator version → byte-identical.

### OutputValidator

```ts
interface OutputValidator {
  readonly formatId: string;
  validate(
    output: RenderedOutput,
    metadata: EmbeddedMetadata,
  ): readonly Finding[];
}
```

- Error finding chặn publication; warning không chặn.
- Validator không được tin renderer: kiểm tra bytes thực tế, không kiểm tra sidecarPatch như nguồn sự thật duy nhất.
- Với HTML: CSP exact match trong `<head>`, không external reference, không sink bị cấm, không restricted element.

### HTML standalone document

`renderStandaloneHtml` chịu trách nhiệm:

- DOCTYPE, `lang="en"`, charset, viewport.
- Canonical CSP meta trong `<head>`.
- `<title>` escape HTML.
- `va-metadata` và `va-payload` JSON escape `</script>` và ký tự điều khiển.
- Không phát sinh request ngoài; mọi asset inline.

Runtime contract cho artifact HTML:

- Mọi control tương tác có accessible name và keyboard activation.
- Focus được quản lý khi mở/đóng panel; Escape đóng panel và trả focus.
- Có `aria-live` cho thay đổi trạng thái do filter/search.
- Không dùng `innerHTML` với dữ liệu payload; dùng `textContent` hoặc DOM API.
- Không có horizontal scroll ở viewport 390px.
- Zoom/fit dùng button, không chỉ gesture.

## Proposed contracts (deferred)

### Analyzer

Chỉ thêm khi có artifact type thứ hai dùng cùng dữ liệu workspace.

```ts
interface Analyzer<Model> {
  readonly analyzerId: string;
  analyze(input: AnalyzerInput): Promise<{ model: Model; fingerprint: string }>;
}
```

`AnalyzerInput` là source thô (nx graph JSON, git log, filesystem index). Model phải độc lập với payload của bất kỳ type nào; adapter chuyển model sang payload.

Điều kiện chấp nhận:

- Có ít nhất hai consumer thật (ví dụ codebase-map và dependency report).
- Có test chứng minh cùng model cho cùng source.
- Không tăng thời gian build đáng kể; fingerprint của analyzer output ổn định.

### Composition manifest

Đề xuất giữ artifact độc lập, thêm manifest tham chiếu:

```json
{
  "schema_version": 1,
  "title": "Platform review",
  "items": [{ "artifact": "map.html", "sha256": "…", "role": "context" }]
}
```

Điều kiện chấp nhận:

- Có ít nhất hai artifact cần điều hướng cùng nhau.
- Manifest có validator riêng; không nhúng nội dung artifact.
- Không thay đổi contract của artifact đơn lẻ.

### Design system catalog

**Token half implemented (DEC-0017, 2026-12-10):** artifact type `design-tokens` + source adapter `ui-foundation` sinh catalog token từ `libs/foundation/ui-foundation/src/styles/tokens.css` — payload có `digest` sha256 của tokens file và ma trận contrast tính bằng math public của `@workspace/ui-foundation`. Component half vẫn defer theo điều kiện dưới đây.

```ts
interface DesignCatalog {
  readonly version: string;
  readonly components: readonly { name: string; variants: readonly string[] }[];
}
```

Điều kiện chấp nhận cho nửa component còn lại:

- Catalog component được sinh tự động từ `*.variants.ts`, không viết tay.
- Có test phát hiện component lệch giữa catalog và source.
- Chỉ dùng khi renderer thật cần; không thay thế Vue primitives trong app.

### Browser verification

Đề xuất một E2E project dưới `e2e/` chạy Chromium thật trên output `file://`, với các assertion: không page error, không request ngoài, click mở panel, Escape đóng và trả focus, filter/search cập nhật count, zoom/fit đổi transform, viewport 390px không overflow.

Điều kiện chấp nhận:

- Chạy độc lập với `nx test` mặc định; chỉ chạy khi browser có sẵn.
- Không thay thế integration test hiện tại; bổ sung lớp browser.
- Kết quả được ghi vào báo cáo verification, không chỉ pass/fail.

## Versioning rules

| Thay đổi                        | Envelope `schema_version` | `payloadSchemaVersion` | Generator version |
| ------------------------------- | ------------------------- | ---------------------- | ----------------- |
| Thêm type mới                   | Không đổi                 | 1 cho type mới         | Minor bump        |
| Thêm field optional vào payload | Không đổi                 | Không đổi              | Minor bump        |
| Đổi semantics field hiện có     | Không đổi                 | Tăng                   | Minor bump        |
| Xóa/đổi field bắt buộc          | Không đổi                 | Tăng                   | Major bump        |
| Đổi envelope                    | Tăng                      | —                      | Major bump        |

Generator version hiện là `0.4.0` sau khi thêm content-check extension point, evidence resolution cho `report`, và artifact type `design-tokens` với adapter `ui-foundation` (DEC-0016, DEC-0017 — hai feature chưa release dùng chung một minor bump).

## Compatibility checks

- Build phải từ chối payload có `schema_version` mới hơn mức renderer hiểu.
- Sidecar của output cũ vẫn `inspect` và `validate` được trong phạm vi validator hiện tại.
- Thêm type không được thay đổi output của type khác; test snapshot/determinism phải chứng minh.
- CLI command signature không đổi khi thêm type/format.

## Anti-contracts

Các lựa chọn sau bị từ chối có chủ đích:

- Renderer tự ghi file hoặc tự publish.
- Validator gọi network hoặc phụ thuộc thời gian.
- Adapter trả payload đã render sẵn HTML.
- Artifact chứa script external hoặc CDN.
- Composition bằng iframe nhúng trong artifact.
- Catalog design system viết tay tách khỏi source.
