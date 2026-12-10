# Target Architecture

## Executive summary

Mục tiêu của kiến trúc đích là giữ nguyên những gì đã được chứng minh — artifact envelope có version, registry theo cặp `(typeId, formatId)`, validation là gate thật, sidecar và publication staged — đồng thời mở rộng theo chiều ngang mà không biến CLI thành framework nội bộ. Thay đổi lớn nhất không phải thêm abstraction mới, mà là tách rõ ba thứ đang bị trộn: **dữ liệu nguồn**, **mô hình ngữ nghĩa của artifact**, và **cách render**. Báo cáo này chốt layer, contract, hướng phụ thuộc và các quyết định kèm alternative bị loại; các ADR tương ứng nằm trong `docs/decisions/`.

Kết luận ngắn: kiến trúc hiện tại đủ chỗ để chứa artifact type mới (đã chứng minh bằng `report`), nhưng ba năng lực còn thiếu để gọi là platform: **source intelligence tái sử dụng**, **browser-level verification**, và **composition/evidence liên artifact**. Trong đó chỉ source intelligence và browser verification được đưa vào roadmap gần; composition và design-system catalog bị defer vì chưa có consumer thứ hai.

## Conceptual layers

```text
┌──────────────────────────────────────────────────────────────┐
│ Surfaces: CLI commands · Agent Skill · (future) viewer        │
├──────────────────────────────────────────────────────────────┤
│ Artifact model: envelope · payload schemas · semantics        │
│                 evidence contract · version guards            │
├──────────────────────────────────────────────────────────────┤
│ Renderers (typeId, formatId)      Validators (format)         │
│   HTML: shared document shell       HTML: CSP/sink/external   │
│   MP4: HyperFrames                  MP4: ffprobe              │
├──────────────────────────────────────────────────────────────┤
│ Source adapters: inline · nx-graph · video-project            │
│ (future) analyzers: workspace · dependency · history · git   │
├──────────────────────────────────────────────────────────────┤
│ Lifecycle: canonicalize · fingerprint · staged publication    │
└──────────────────────────────────────────────────────────────┘
```

Hướng phụ thuộc: `surfaces → model ← renderers/validators/adapters`; lifecycle chỉ phụ thuộc model và filesystem, không phụ thuộc renderer cụ thể. Model không import adapter, renderer, command. Đây là dependency inversion đã được enforce bằng scoped eslint, không chỉ bằng quy ước.

## Responsibilities and contracts

### Artifact envelope

Envelope hiện tại `{schema_version, artifact_type, payload}` là hợp đồng duy nhất giữa adapter/source và renderer. Nó không cần mở rộng để chứa report, map hay lesson: khác biệt nằm trong payload schema và registry entry. `schema_version` là version của envelope; mỗi type có `payloadSchemaVersion` riêng. Generator version nằm trong metadata output và sidecar, tách khỏi schema để rebuild không bị coi là drift.

Contract bắt buộc cho mọi type mới:

- JSON schema đóng (`additionalProperties: false`) và semantic parser cho invariant không diễn đạt được bằng JSON Schema.
- Fixture hợp lệ tối thiểu trong registry entry và authoring reference.
- Renderer cho ít nhất một format, validator tương ứng, integration test build đầy đủ (output + sidecar).
- Không thay đổi CLI command signature; type mới chỉ thêm registry entry.

### Evidence contract

`report` đưa vào khái niệm evidence ở cấp finding: `kind`, `ref`, tùy chọn `path`, `line`, `detail`; semantic gate cho file/commit/url và cho `resolved` phải có `resolution`. Đây là **contract nội bộ của payload**, chưa phải contract dùng chung. Quyết định: chưa tách `evidence` thành module domain chung vì chưa có type thứ hai cần; khi type thứ hai cần evidence (ví dụ audit hoặc lesson citation), mới extract với test chuyển giao.

Evidence không render thành hyperlink. URL là text; điều này giữ artifact không tạo navigation ra ngoài và khớp với security posture hiện tại.

### Renderer contract

`Renderer.render(payload, context) → {bytes, formatId, sidecarPatch}` giữ nguyên. Hai cải tiến đã áp dụng:

1. **Shared standalone document shell** (`renderStandaloneHtml`): DOCTYPE, CSP canonical, metadata/payload JSON, title escape. Loại bỏ việc mỗi renderer tự dựng head — nguồn drift CSP và escaping.
2. **Renderer-specific runtime**: map dùng SVG + ELK; report dùng DOM. Không có view-model trung gian.

Alternative bị loại: template engine (Handlebars/EJS) — thêm dependency và cú pháp template cho hai renderer, không giải quyết vấn đề gì hiện tại. Alternative bị loại: React/Vue runtime trong artifact — tăng kích thước, thêm bundling, không cần cho output tĩnh.

### Validator contract

Validator format nhận `{formatId, bytes, sidecarPatch}` và metadata, trả finding. HTML validator là static gate: CSP exact match trong `<head>`, external reference scan, sink list, restricted elements, noscript, speculationrules. MP4 validator dùng ffprobe độc lập.

Giới hạn đã công khai: static scan không chứng minh runtime an toàn. Kiến trúc đích không thêm runtime isolation trong đợt này; nếu cần, alternative khả thi là một **viewer wrapper** mở artifact trong `<iframe sandbox>` với CSP riêng, hoặc preview container. Cả hai đều là surface mới, không phải thay đổi renderer.

### Source adapters and source intelligence

Hiện tại `nx-graph` vừa đọc graph vừa map sang payload `codebase-map`; `video-project` vừa copy vừa validate project. Điều này chấp nhận được khi mỗi adapter chỉ phục vụ một artifact type. Khi artifact type thứ hai cần cùng dữ liệu workspace (ví dụ dependency audit report), tách **analyzer** deterministic:

```text
nx graph → WorkspaceModel (projects, tags, dependencies)
              ├→ codebase-map payload
              ├→ dependency report payload
              └→ impact analysis payload
```

Điều kiện kích hoạt: có consumer thứ hai thật, không phải dự đoán. Trước điều kiện đó, giữ adapter mỏng và không tạo abstraction.

### Lifecycle and publication

Không thay đổi: canonical JSON → sha256 source fingerprint → render → validate → staged write (`temp → fsync → rename output → rename sidecar last`) → `output_sha256` trong sidecar. Drift check theo source fingerprint. Version guard từ chối payload mới hơn renderer hiểu.

Điểm cần bổ sung trong tương lai gần: **browser verification như một bước kiểm tra tùy chọn**, không đưa vào build mặc định (build phải chạy được trong môi trường không có browser). Cách làm: một E2E project riêng dưới `e2e/` hoặc một lệnh `verify` opt-in; không nhét Playwright vào unit suite.

## Data flow

```text
source (JSON / nx graph / video project)
  → adapter (mechanical, deterministic)
  → envelope + payload
  → semantic parser + JSON schema      (fail: no write)
  → renderer (typeId, formatId)
  → output validator                    (error finding: no write)
  → canonical fingerprint + sidecar
  → staged publication
```

AI/agent chỉ tham gia ở bước author payload và đọc kết quả `inspect`/`validate`; không tham gia render hay validation.

## Security boundaries

| Boundary               | Trust                                | Control hiện tại                                      | Residual                                           |
| ---------------------- | ------------------------------------ | ----------------------------------------------------- | -------------------------------------------------- |
| Payload do agent viết  | Untrusted content                    | JSON schema + semantic parser + output static scan    | Nội dung đúng schema vẫn có thể gây hại khi render |
| HTML artifact khi mở   | Untrusted file                       | Canonical CSP, sink scan, no external refs            | Không có runtime isolation; top-level navigation   |
| Video build subprocess | Tooling tin cậy, bị giới hạn quyền   | Env allowlist, process-group kill, timeout, temp dirs | Browser render vẫn có network                      |
| Publication filesystem | Local, single writer per output path | Staged write, sidecar last, exclusive slug directory  | SIGKILL giữa temp để lại `.tmp-*`                  |
| Evidence URL           | Text do author nhập                  | Chỉ render text, không tạo link                       | Người đọc có thể copy URL độc hại                  |

## Testing strategy

- **Unit**: mỗi production file, dependency ngoài file bị double; colocated `*.test.ts`; Rust không áp dụng ở project này.
- **Integration**: `tests/` chạy build/renderer/validator thật trong project, gồm sidecar và publication; jsdom được dùng để chạy runtime nhưng không thay thế browser thật.
- **Browser verification**: Chromium thật, mở output qua `file://`, kiểm tra click/keyboard/zoom/search/console/network. Probe nằm trong repo tại `scripts/browser-probe.mjs`; đợt này chạy 28/28 check trên map và report rebuild từ code hiện tại, verifier độc lập đạt 35/35 với bộ check rộng hơn — kết quả ghi ở `docs/review/findings-verification.md`. Chưa nằm trong CI suite; đề xuất E2E project riêng, opt-in theo môi trường có browser.
- **Security regression**: fixture cho CSP sai, external ref, sink, restricted element, escaping `</script>`.
- **Determinism**: render hai lần cùng payload so byte; build hai lần so mp4.

## Extension points

| Extension             | Cơ chế hiện tại                           | Điều kiện mở rộng                              |
| --------------------- | ----------------------------------------- | ---------------------------------------------- |
| Artifact type mới     | Registry entry + schema + renderer        | Có consumer thật; authoring doc; fixture       |
| Format mới            | Renderer `(typeId, formatId)` + validator | Format có output validator độc lập             |
| Source mới            | SourceAdapter                             | Deterministic, fingerprint được                |
| Evidence kind mới     | Enum trong payload schema                 | Có semantic rule rõ; không thêm kind trang trí |
| Composition           | Chưa có                                   | Có ít nhất hai artifact cần liên kết           |
| Design system catalog | Chưa có                                   | Có renderer thứ hai cần token/component        |

## Competing alternatives

### A1. Keep the current envelope or move to a central graph/RDF model?

- **Giữ envelope** (chọn): rẻ, đã có validation, dễ version, phù hợp output tĩnh.
- Graph trung tâm: mạnh cho quan hệ phức tạp và composition, nhưng kéo theo query engine, schema quản lý node/edge, và làm mọi type phụ thuộc một meta-model chưa được chứng minh.
- Per-type top-level document: đơn giản hơn envelope nhưng mất chỗ chung cho metadata/version/fingerprint.

### A2. Should reports use findings with evidence or free-form document blocks?

- **Finding có evidence** (chọn): cưỡng chế traceability, filter theo severity/status, phù hợp review.
- Document block tự do: linh hoạt hơn nhưng không kiểm được cấu trúc, dễ thành Markdown đội lốt HTML.
- Markdown làm primary: trái với principle standalone/interactive-first và không có evidence model.

### A3. Shared HTML shell hay template engine?

- **Shared shell + runtime riêng** (chọn): ít dependency, escaping tập trung, byte-deterministic.
- Template engine: linh hoạt cho nhiều format nhưng thêm dependency và nguy cơ logic trong template.
- Component framework: không cần cho output tĩnh, tăng kích thước và build complexity.

### A4. Extract source intelligence now or let adapters grow?

- **Tách khi có consumer thứ hai** (chọn): tránh abstraction rỗng.
- Tách ngay: tốt cho dài hạn nhưng chưa có bằng chứng nhu cầu.
- Không bao giờ tách: adapter sẽ lặp logic khi type thứ hai xuất hiện.

### A5. Composition: manifest, iframe, hay single-file bundle?

- **Manifest reference** (đề xuất, defer): giữ artifact độc lập, composition chỉ là metadata + navigation.
- Iframe embed: đơn giản nhưng phá standalone-first và tạo trust boundary mới.
- Single-file bundle: tốt cho phân phối nhưng khó rebuild từng phần và tăng coupling.

### A6. Design system: generated catalog or direct Vue component use?

- **Catalog JSON sinh từ tokens** (đề xuất, defer): machine-readable, agent dùng được, không kéo Vue vào artifact.
- Import Vue primitives vào artifact: tái dùng cao nhưng tăng runtime/bundle và coupling vào app framework.
- Không làm gì: artifact tiếp tục tự viết CSS, dễ lệch brand.

## Vertical slices

1. **Slice A — architecture visualization**: codebase-map HTML (đã có), bổ sung zoom/fit, a11y, contrast, pan/click fix. Trạng thái: hoàn thành trong đợt này.
2. **Slice B — evidence-backed report**: report type + HTML renderer + build integration + browser verification. Trạng thái: hoàn thành trong đợt này.
3. **Slice C — source intelligence**: workspace/dependency analyzer dùng chung cho map và report. Trạng thái: thiết kế, chưa implement; chờ consumer thứ hai.
4. **Slice D — video/learning**: video MP4 đã có; learning package chỉ là boundary. Trạng thái: video hoạt động, learning defer.
5. **Slice E — design system artifacts**: catalog + UI artifact renderer. Trạng thái: defer.

## Decisions

- ADR-0006 (renderer composition theo type × format) vẫn normative.
- ADR-0007 (staged publication) và ADR-0008 (video trust model) không đổi.
- ADR-0009: giữ heterogeneous envelope, thêm evidence contract trong payload report.
- ADR-0010: report artifact dùng finding/evidence/status/confidence.
- ADR-0011: shared standalone HTML document shell.
- ADR-0012: HTML interaction quality — zoom/fit, keyboard, focus management, contrast.
- ADR-0013: source intelligence defer đến consumer thứ hai.
- ADR-0014: composition manifest defer.
- ADR-0015: design system catalog defer.

## Remaining risks

- Không có browser test tự động trong CI; verification hiện tại là thủ công có ghi lại.
- HTML runtime vẫn không được isolate; cam kết chỉ là "pass validation", không phải "an toàn".
- Search trên map chỉ dim node không khớp, không ẩn; với graph rất lớn, khả năng đọc vẫn hạn chế.
- Report chưa có cross-reference tới artifact khác; `kind: artifact` chỉ là text.
- Source intelligence chưa tách; khi thêm type thứ hai dùng cùng nx graph, nguy cơ lặp logic là thật.
