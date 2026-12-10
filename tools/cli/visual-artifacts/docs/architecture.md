# Architecture

Architecture của Visual Artifacts — đề xuất ở Phase 0, đã qua adversarial review (APPROVE WITH FIXES, fixes đã áp dụng), được tinh chỉnh ở Phase 1 (domain model chi tiết). Phân cấp tài liệu: decision records (`docs/decisions/`) là normative cho từng quyết định; tài liệu này là tổng hợp và trỏ về decisions khi có mâu thuẫn.

## Architecture overview

Pipeline generation cho mọi artifact type/format:

```text
Source Data → [Source Adapter] → Artifact Model (versioned JSON)
            → [Renderer per format] → Standalone Output
            → [Validator] → validated artifact (điều kiện phân phối)
```

Nguyên tắc two-stage rút từ inspiration research: mọi phần deterministic (scan, layout, build, validate) chạy trong CLI không LLM; AI (coding agent + skill) chỉ bổ sung những gì cần đọc hiểu (đặt tên, mô tả) và AI output phải qua validation cơ học trước khi vào artifact.

- **Artifact Model** là versioned JSON intermediate — contract duy nhất giữa adapters và renderers: `schema_version` + `artifact_type` + `meta` (title, generator version, source fingerprints) + type-specific payload. Validate strict, lỗi field-precise. `created_at` chỉ nằm trong sidecar metadata, không embed vào output — output là pure function của source + tool version.
- **Standalone Output** tự chứa runtime: data embed build-time qua marker, không CDN, không network, mở được từ file://. Validator kiểm tra điều này trước khi artifact được coi là hợp lệ.
- **Artifact types hiện có**: `codebase-map` (payload schema v2, HTML), `report` (payload schema v1, HTML), `design-tokens` (payload schema v1, HTML) và `video` (payload schema v1, MP4). `report` chứng minh envelope chứa được type không phải graph — DEC-0009, DEC-0010; `design-tokens` sinh tự động từ tokens của `libs/foundation/ui-foundation` — DEC-0017.
- **Shared HTML document shell** (`src/renderers/html-document.ts`) dựng DOCTYPE, canonical CSP trong `<head>`, metadata/payload JSON escape và title cho mọi HTML renderer — DEC-0011.
- Video artifact dùng cùng pipeline nhưng renderer là HyperFrames: video source project (HTML + scene/timeline data) → `hyperframes render` → MP4 + sidecar metadata. Execution trust model của video build (subprocess env, timeouts, temp dirs, network posture) và content-based source fingerprint: DEC-0008.

## Component boundaries

Một Nx project duy nhất `tools/cli/visual-artifacts` (name `visual-artifacts-cli`), các lớp bên trong qua package structure — không tách microservice, không thêm project cho đến khi có bằng chứng nhu cầu:

- **Domain** (`src/domain/`): artifact types registry, metadata contract, lifecycle invariants, validation contracts. Không biết gì về CLI framework và renderer cụ thể — chỉ định nghĩa interfaces (Renderer, Validator, SourceAdapter).
- **Adapters** (`src/renderers/`, `src/sources/`, `src/validators/`): implementation per type/format. Thêm artifact type mới = thêm registry entry (JSON schema + validator + renderer + fixture test + authoring reference) — **không sửa core**.
- **CLI** (`src/commands/`): citty commands gọi domain. Không chứa business logic.
- **Agent Skill** (`.agents/skills/visual-artifacts/`): điều phối CLI + hướng dẫn workflow; mọi logic nằm ở CLI.

Dependency direction: `commands → domain ← renderers/sources/validators` (dependency inversion); domain không import CLI; CLI không import skill; skill không chứa logic trùng CLI.

**Cơ chế enforce** (một Nx project nên Nx conformance không có edge để chặn): scoped `no-restricted-imports` overrides trong root `eslint.config.ts` cho `tools/cli/visual-artifacts/src/domain/**` (cấm `**/commands/**`, `**/renderers/**`, `**/sources/**`, `**/validators/**`) và cho `src/commands/**` (cấm import adapter internals — chỉ được qua domain interfaces), cộng một unit test assert domain files không import adapter/command modules. Đây là thay đổi shared config có phạm vi hẹp và được liệt kê trong scope của Phase 2.

## Artifact lifecycle

1. **Author/Source**: nguồn dữ liệu có cấu trúc (JSON source do agent/human viết, hoặc adapter sinh từ repository).
2. **Generate**: CLI build — validate source theo schema của type → render → embed data → validate output standalone → ghi output + sidecar metadata theo staged publication (DEC-0007: temp → fsync → rename sidecar-last làm commit marker; output sha256 binding).
3. **Validate**: bắt buộc trước khi phân phối; exit code phản ánh kết quả.
4. **Distribute**: copy file HTML/video đi đâu tùy user; artifact không phụ thuộc Visual Artifacts khi mở.
5. **Regenerate**: build lại từ source; determinism làm output ổn định.

Versioning contract (normative): artifact metadata mang `schema_version` (theo artifact type — "type version" chính là schema version, không có version riêng), `artifact_type`, `generator_version`, `source_fingerprints`.

- **Drift check** so sánh **source fingerprint duy nhất**: fingerprint = sha256 của canonicalized adapter/source output (JSON sort-key). Riêng `video-project` fingerprint **nội dung directory** (mọi file + symlink như chuỗi link target, không theo symlink, loại trừ `.hyperframes/` — DEC-0008) thay vì adapter output. Generator version đổi nhưng source không đổi → không phải drift, là một build mới (cho phép; sidecar mới; bytes output có thể đổi).
- **Byte-identical regeneration claim** được scope rõ: cùng source content + cùng generator version + cùng elkjs version ⇒ output byte-identical. Test regeneration so sánh dưới điều kiện này.
- **Version guard**: schema_version của artifact mới hơn mức renderer hiểu → lỗi rõ ràng yêu cầu update tool, không mis-render âm thầm (pattern project-map).

## Format boundaries

- **HTML standalone** (v1, bắt buộc): mọi interactive artifact (codebase map, reports, lessons...) render ra HTML self-contained. Runtime trong artifact là vanilla JS/SVG nhỏ.
- **Code-based video** (Phase 4): source project là HTML + scene data (mô hình HyperFrames) — khớp HTML-first: một artifact có thể có cả interactive HTML và video render từ cùng nguồn.
- **Video validation semantics**: validate **source project** (scene/timeline schema qua ajv), render config và sidecar completeness; binary-level checks delegate cho `hyperframes lint/check`. Output MP4 được validate độc lập bằng `ffprobe-static` (không phụ thuộc engine kiểm chính nó): container parse được, stream/codec `h264`, duration/dimensions/fps so với sidecar `render` block; `validate` nhận cả `.html` và `.mp4` qua validator registry.
- **Learning packages** (H5P/SCORM/xAPI/cmi5/LTI): chỉ boundary — không giả định HTML standalone = learning package tương thích LMS. Extension point: format registry với renderer contract; một format mới thêm renderer mới mà CLI contract không đổi.

Loại trừ có chủ đích: Markdown/PDF artifact output, document/slide editor, LMS, video editor.

## Extension points

- **Artifact type registry**: `{typeId → JSON schema, validator, fixture, authoring reference}`. LLM chỉ viết content vào payload theo schema; cấu trúc do schema quyết, không để AI quyết runtime data structure không qua validation.
- **Renderer registry keyed by (typeId, formatId)**: một artifact cụ thể là cặp (type × format) — hiện có `(codebase-map, html)`, `(report, html)`, `(design-tokens, html)` và `(video, mp4)`. Thêm format = implement renderer cho type mong muốn; thêm type = implement renderer cho format mong muốn. HTML renderer dùng chung `renderStandaloneHtml` cho head/CSP/metadata/payload; runtime vẫn riêng theo type (SVG cho map, DOM cho report) — DEC-0011. Abstraction trung gian "view-model → format renderer" **deferred** cho đến khi tồn tại format thứ hai thực sự cần (learning packages là boundary-only trong v1) — không tạo trước khi có bằng chứng nhu cầu.
- **Evidence contract trong payload**: `report` định nghĩa finding + evidence (file/commit/command/url/artifact/observation) với semantic gate; chưa tách thành module dùng chung cho đến khi có type thứ hai cần evidence — DEC-0010.
- **Kind enums** trên nodes/edges trong data làm điểm mở rộng cho filter/color/legend mà không đổi core.

## Security model (HTML artifact)

Trust boundary: HTML artifact có thể chứa JavaScript do AI sinh. Mô hình 3 lớp tách bạch — static validation, policy validation, runtime isolation — và chỉ 2 lớp đầu tồn tại:

1. Artifact là **untrusted content khi mở**: người mở artifact phải coi như mở file từ internet — không được chạy trong môi trường có quyền filesystem/network/credentials/repository. CLI không bao giờ "chạy" artifact; chỉ sinh và validate.
2. **Static validation gate** (validator scan, DEC-0005): mọi script inline, không external reference; sink list: `fetch`, `XMLHttpRequest`, `WebSocket`, `Worker`, dynamic `import()`, `eval`/`new Function`, string `setTimeout`/`setInterval`, `document.write`, `navigator.sendBeacon`, `window.open`, gán/điều hướng `location` (`location =`, `location.href =`, `location.assign/replace`), `String.fromCharCode`, `atob`, `unescape`, `meta http-equiv=refresh`, URL `javascript:`, inline event handlers (`on*=`), quoted-member access (`["fetch"]`, `["open"]`, … — catalog đầy đủ ở contracts.md). Không tuyên bố sink list "đầy đủ" theo nghĩa đạt an toàn runtime: static analysis không chứng minh runtime an toàn.
3. **Policy validation** — CSP canonical bắt buộc, validator assert exact match + meta nằm trong `<head>` (không chấp nhận CSP yếu hơn hoặc đặt sai chỗ):

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'
```

`script-src 'unsafe-inline'` là bắt buộc vì runtime của artifact là inline JS — nó được nêu công khai, không giấu: gate là static analysis + CSP runtime chặn network egress (`connect-src 'none'` đánh bại URL construction động mà static analysis bỏ sót). Lưu ý meta-delivered CSP: `frame-ancestors`, `report-uri`/`report-to`, `sandbox` bị browser bỏ qua khi gửi qua meta — không dựa vào các directive này. 4. **Runtime isolation: không có, và được công khai như vậy.** Không có lớp sandbox thứ ba — CLI không cung cấp cơ chế runtime viewer; CSP không chặn top-level navigation (`window.location = 'https://…?'+data` qua user interaction vẫn là kênh exfiltration), không chặn mXSS, và static scan (regex trên biến thể text đã decode escape/strip comment) không thấy member access ghép chuỗi runtime hay các cấu trúc ngữ pháp phức tạp. Tuyên bố của tool: "artifact pass standalone + canonical-CSP + sink validation", không tuyên bố "artifact an toàn". Mitigation thực: mở artifact trong browser profile cách ly khi nội dung đến từ nguồn không tin cậy. Cách ly runtime thật (isolated preview container) là hướng được xem xét, ngoài phạm vi hardening này. 5. Skill không được tạo artifact bỏ qua validation, không bịa artifact để vượt gate.

## Security model (video build execution)

Engine render là subprocess đáng tin cậy về nguồn (hyperframes + browser render cục bộ) nhưng bị **giới hạn khả năng** (DEC-0008):

- Env inheritance bị thay bằng allowlist đóng (PATH, HOME, TMPDIR, locale, display/proxy/CA variables + prefixes `XDG_`/`LC_`/`HYPERFRAMES_`) — repository secrets không truyền vào subprocess trừ khi trùng tên allowlist.
- Mọi engine invocation chạy trong process group riêng với timeout + kill cả nhóm (SIGTERM → SIGKILL sau grace); Ctrl-C/terminate của CLI kill children trước khi thoát; temp dirs được đăng ký và dọn trên mọi đường thoát.
- **Network không bị vô hiệu hóa**: browser render có thể truy cập network như tiến trình thường; không tuyên bố network isolation. Nền tảng trust: engine + render browser là tooling cục bộ đáng tin cậy; argv builder không bao giờ nội suy giá trị không tin cậy vào shell string.
- Tính toàn vẹn của source project video bám vào content fingerprint (DEC-0008) — file đổi giữa chừng abort build thay vì tạo fingerprint lệch.

## Answers to foundational questions (final — Phase 1 design)

1. **Artifact vs file output**: file output là bytes; artifact là sản phẩm có lifecycle — source có cấu trúc, schema version, metadata, provenance (fingerprint nguồn), validation gate, regenerate được. Một file HTML không có metadata/đến từ tool này chỉ là file.
2. **Artifact vs source project**: source project là input (JSON data + mô tả); artifact là output đã render + validate. Source là truth; artifact là derivation có thể xóa và build lại.
3. **HTML và video chia sẻ gì**: cùng artifact type registry, cùng metadata contract, cùng source JSON, cùng validation lifecycle; renderer khác nhau theo registry keyed (typeId, formatId). Không có abstraction trung gian giữa payload và renderer cho đến khi format thứ hai yêu cầu.
4. **Video source project**: thư mục source project (HTML scenes + timeline JSON theo schema) được quản lý như source của artifact — versioned trong repo, render lại được trên cùng máy với determinism contract của engine (byte-identical same-machine, DEC-0002); determinism cross-machine (`--docker` pin) là follow-up ngoài phạm vi v1.
5. **Regenerate**: build lại từ source; determinism (sorted-key input, ELK deterministic, seeds) làm output ổn định trong scope byte-identity ở trên; drift check qua source fingerprint so với sidecar.
6. **Artifact version**: metadata contract ở section lifecycle — không invent versioning riêng.
7. **Tránh phụ thuộc runtime server**: embed build-time + canonical CSP + validator gate + test file:// độc lập (không server, không network).
8. **Thêm artifact type không sửa core**: registry entry mới (schema + validator + renderer per format + fixture); core chỉ biết interface. Kiểm chứng bằng test: thêm type trong test chỉ qua registry.
9. **Thêm format không đổi CLI contract**: commands theo hành động; format/renderer là registry entry.
10. **Agent Skill biết artifact hợp lệ**: CLI trả exit code + metadata JSON (`inspect`); skill đọc exit code + inspect output, không tự đánh giá.

## V1 CLI commands (approved)

- `visual-artifacts build <source>`: generate + validate + ghi output (lệnh trung tâm).
- `visual-artifacts validate <output>`: validate artifact đã build (cho CI và skill).
- `visual-artifacts inspect <output>`: đọc metadata/exit state cho automation (v1 không có `--all` — chưa có use case).
- `visual-artifacts list`: liệt kê artifact types + formats đã đăng ký (skill dùng ở Phase 5).

Không làm v1: `init` (source là JSON checked-in, không cần scaffolding command), `render` riêng cho HTML (build đã bao gồm); `render` cho video xét ở Phase 4 theo nhu cầu thực.

## Nx graph data mechanism (source adapter)

Codebase map lấy dữ liệu project graph bằng cách spawn subprocess `nx graph --file=<tmp>.json` (nx 24.1.0 hỗ trợ JSON output — verify trong `nx/dist/src/command-line/graph/`): contract CLI-to-CLI sạch, không in-process nx runtime, deterministic và isolate. Fingerprint của artifact = sha256 của canonicalized adapter output (JSON sort-key).
