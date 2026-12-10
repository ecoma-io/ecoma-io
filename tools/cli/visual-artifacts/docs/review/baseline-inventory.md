# Baseline Inventory

## Executive summary

Bản kiểm kê này ghi lại trạng thái thực tế của Visual Artifacts tại thời điểm bắt đầu review — branch `sabrefish`, HEAD `8b3fc2e` (2026-12-10), working tree sạch. Mọi kết luận dưới đây dựa trên source code, test đã chạy và cấu hình workspace; tài liệu chỉ được dùng để đối chiếu, không được dùng làm bằng chứng thay cho code.

Kết luận ngắn: foundation hiện tại là một CLI sinh hai artifact type (`codebase-map` → HTML, `video` → MP4) với domain contract, registry, validation gate, sidecar metadata và publication integrity tương đối chắc. Đây **chưa phải** một platform đa dạng artifact: mô hình dữ liệu chỉ có hai payload cụ thể, chưa có composition, chưa có evidence/provenance cấp finding, chưa có runtime isolation, và chưa có kiểm thử browser/accessibility/visual regression.

## Baseline environment

| Mục                      | Giá trị                                                            |
| ------------------------ | ------------------------------------------------------------------ |
| Branch                   | `sabrefish`                                                        |
| HEAD                     | `8b3fc2e961cf076c3570882dd7c4de727c54f95adf7f8c3575ff6d8f524417bd` |
| Working tree             | Sạch tại thời điểm bắt đầu review                                  |
| Nx project               | `visual-artifacts-cli` (`tools/cli/visual-artifacts`)              |
| Ngôn ngữ                 | TypeScript (citty CLI, tsx run-from-source)                        |
| Artifact type đã đăng ký | `codebase-map` (payload schema v2), `video` (payload schema v1)    |
| Format đã đăng ký        | `html`, `mp4`                                                      |
| Renderer pair            | `(codebase-map, html)`, `(video, mp4)`                             |
| Agent Skill              | `.agents/skills/visual-artifacts/SKILL.md`                         |

## Baseline checks

Các lệnh dưới đây đã được chạy thực tế trong worktree này:

| Lệnh                                                     | Kết quả | Ghi chú                          |
| -------------------------------------------------------- | ------- | -------------------------------- |
| `pnpm exec nx test visual-artifacts-cli --skip-nx-cache` | PASS    | 1/1 task succeeded, exit 0, ~45s |
| `pnpm exec nx lint visual-artifacts-cli`                 | PASS    | exit 0                           |
| `pnpm exec nx typecheck visual-artifacts-cli`            | PASS    | exit 0                           |

Test suite bao gồm unit test colocated trong `src/` và integration test trong `tests/`; suite integration video chạy engine HyperFrames thật và ffprobe thật. Số lượng test cụ thể và các khoảng trống được ghi ở mục Testing bên dưới và trong báo cáo verification độc lập.

## Implementation inventory

| Area            | Current implementation                                                                                                                     | Evidence                                                                                                                            | Status                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Artifact Model  | Wrapper `{schema_version, artifact_type, payload}`; parse + validate; title lấy từ payload                                                 | `src/domain/artifact-model.ts:4-40`, `src/domain/types.ts:26-32`                                                                    | Implemented and verified                |
| Registry        | Map cho artifact type, renderer `(typeId, formatId)`, validator theo format, source adapter; lookup lỗi liệt kê lựa chọn                   | `src/domain/registry.ts:12-171`, `src/domain/registry.test.ts`                                                                      | Implemented and verified                |
| Source Adapters | `inline` đọc JSON wrapper; `nx-graph` spawn `nx graph`, map project graph + description; `video-project` sao chép project, chạy info/check | `src/sources/inline.ts:11-41`, `src/sources/nx-graph.ts:211-271`, `src/sources/video-project.ts`                                    | Implemented and verified                |
| Renderers       | `codebase-map` → HTML standalone (ELK build-time, SVG runtime); `video` → MP4 qua HyperFrames                                              | `src/renderers/codebase-map-html.ts:1-728`, `src/renderers/video-mp4.ts:64-145`                                                     | Implemented and verified                |
| HTML Runtime    | Vanilla JS inline: pan/zoom, hover, drawer, search, legend filter; không network/storage API                                               | `src/renderers/codebase-map-html.ts` (runtime template), `docs/design/contracts.md:165-198`                                         | Implemented but insufficiently verified |
| Video Runtime   | HyperFrames render trong temp copy; ffprobe validation; process-group kill; env allowlist                                                  | `src/renderers/video-mp4.ts:64-145`, `src/video-process.ts`, `src/video-hyperframes.ts`                                             | Implemented and verified                |
| Validation      | Payload schema ajv; HTML output validator (CSP, external refs, sinks, restricted elements, metadata); MP4 validator ffprobe                | `src/domain/schemas.ts:7-143`, `src/validators/html.ts:1-597`, `src/validators/video-mp4.ts`                                        | Implemented and verified                |
| Security        | Static scan + canonical CSP; không runtime isolation; video env allowlist nhưng network không bị chặn                                      | `src/validators/html.ts`, `docs/architecture.md:63-84`, `docs/decisions/0008-video-trust-model-fingerprint.md`                      | Partially implemented                   |
| Metadata        | Embedded metadata HTML + sidecar `.va.json`; `output_sha256`; renderer patch bảo vệ domain fields                                          | `src/domain/sidecar.ts:54-189`, `src/domain/schemas.ts:29-121`                                                                      | Implemented and verified                |
| Versioning      | `schema_version` source guard; payload schema version trong registry; additive v1→v2; generator version trong sidecar                      | `src/domain/versions.ts`, `src/domain/types/codebase-map.ts:178-203`, `docs/design/contracts.md:230-247`                            | Implemented and verified                |
| Composition     | Không có artifact reference, artifact ID, hay composition giữa nhiều artifact                                                              | Không tìm thấy trong `src/domain/`; metadata chỉ có `sources`/`source_fingerprints`                                                 | Missing                                 |
| CLI             | `build`, `validate`, `inspect`, `list`; exit 0/1/2; `--json`; `--slug` storage                                                             | `src/index.ts:59-74`, `src/commands/build.ts:23-194`, `src/commands/validate.ts`, `src/commands/inspect.ts`, `src/commands/list.ts` | Implemented and verified                |
| Agent Skill     | SKILL.md mô tả workflow 5 bước, exit-code handling, hard rules, completion criteria                                                        | `.agents/skills/visual-artifacts/SKILL.md:1-172`                                                                                    | Implemented but insufficiently verified |
| Testing         | Unit colocated + integration trong `tests/`; không có e2e browser, accessibility, visual regression, skill behavior test                   | `src/**/*.test.ts`, `tools/cli/visual-artifacts/tests/*.test.ts`, `vitest.config.mts`                                               | Partially implemented                   |

## What is actually verified

- Domain contract, registry, schema validation, canonicalization/fingerprint, sidecar building và version guard có unit test trực tiếp.
- Build pipeline HTML và video có integration test chạy CLI thật; video chạy HyperFrames và ffprobe thật.
- HTML security gate có regression test cho sink/URL/restricted element/noscript/speculationrules/CSS escape.
- Publication integrity (slug collision, staged write, hash binding) có test trong `src/domain/artifact-storage.test.ts` và `tests/build.test.ts`.
- CLI exit code và `--json` shape có test trong `tests/cli.test.ts` và `src/commands/commands.test.ts`.

## What is documented but not fully evidenced

- HTML runtime “mở được từ `file://`” và tương tác thực tế chưa được kiểm bằng browser thật trong suite hiện tại; test hiện tại kiểm cấu trúc output, không kiểm hành vi runtime.
- Accessibility (WCAG 2.2 AA) và responsive behavior chưa có automated check.
- Agent Skill chưa có test tự động cho discoverability, chọn artifact type, hay failure recovery; chỉ có hướng dẫn trong markdown.
- Determinism cross-machine của video được ghi là follow-up, chưa có test.

## Architectural strengths observed

1. Hai giai đoạn rõ ràng: phần cơ học (adapter, layout, render, validate) chạy trong CLI; AI chỉ author payload.
2. Registry + interface nhỏ (`SourceAdapter`, `Renderer`, `OutputValidator`) cho phép thêm type/format mà không sửa command.
3. Validation là gate thật: build không ghi file khi có error finding; sidecar-last publication chống cặp output/sidecar lệch.
4. Canonical serialization + fingerprint + `output_sha256` tạo chuỗi bằng chứng nội dung, không chỉ metadata.
5. Layering được enforce bằng eslint scoped overrides, không chỉ bằng quy ước.
6. Video trust model có allowlist env, process-group kill, temp cleanup và ffprobe validation độc lập.

## Known limitations at baseline

- Artifact model chưa chứng minh được tính đa hình: chỉ có payload graph và descriptor video; chưa có report, lesson, timeline, scene hay UI artifact.
- Không có khái niệm evidence/provenance/confidence ở cấp nội dung; chỉ có fingerprint của source.
- Không có composition/reference giữa artifact; mỗi artifact là file độc lập.
- HTML security không có runtime isolation; static regex gate có residual đã công khai.
- Không có machine-readable design catalog cho Ecoma Design System.
- Không có browser verification, accessibility test, visual regression hay cross-platform test.
- Source intelligence bị trộn trong adapter: `nx-graph` vừa đọc graph vừa map sang payload; chưa có lớp phân tích nguồn dùng lại được cho artifact khác.

## Residual risks recorded by the implementation

- HTML: navigation exfiltration qua user gesture, mXSS, member access ghép chuỗi runtime — không thể chứng minh an toàn bằng static scan.
- Video: render browser có network; không có network isolation; cross-machine determinism chưa đảm bảo.
- Publication: SIGKILL giữa giai đoạn temp có thể để lại file `.tmp-*`; power-loss là cửa sổ còn lại.

## Post-review delta (2026-12-10)

Sau baseline, đợt platform proof đã thay đổi các mục sau:

| Area           | Baseline                            | Hiện tại                                                                 | Bằng chứng                                           |
| -------------- | ----------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------- |
| Artifact types | `codebase-map`, `video`             | thêm `report` (payload schema v1)                                        | `src/domain/types/report.ts`, `tests/report.test.ts` |
| Renderers      | hai renderer tự dựng HTML head      | shared `renderStandaloneHtml` cho HTML                                   | `src/renderers/html-document.ts`, DEC-0011           |
| HTML runtime   | click bị pointer capture; không fit | click hoạt động; zoom/fit; focus/keyboard/roles; contrast AA             | `src/renderers/codebase-map-html.ts`, DEC-0012       |
| Test evidence  | không có browser                    | Chromium probe 28/28 qua `scripts/browser-probe.mjs` trên output rebuild | `docs/review/findings-verification.md`               |
| Generator      | `0.2.0`                             | `0.3.0`                                                                  | `src/domain/versions.ts`                             |

Inventory gốc giữ nguyên để làm mốc so sánh; các thay đổi trên không được dùng để viết lại lịch sử baseline.

## Verification note

Báo cáo này chỉ ghi những gì đã được chạy hoặc đọc trực tiếp từ source. Các đánh giá kiến trúc, findings đối kháng và đề xuất thay đổi nằm ở `adversarial-findings.md` và `findings-verification.md`; không được trộn lẫn với inventory.
