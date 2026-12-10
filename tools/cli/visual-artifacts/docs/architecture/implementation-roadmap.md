# Implementation Roadmap

## Executive summary

Roadmap chia theo giá trị kiến trúc, không theo số lượng artifact type. Ưu tiên tuyệt đối là **làm cho những gì đã hứa trở nên kiểm chứng được**: browser verification, a11y, contract của HTML runtime; sau đó mới mở rộng type/format. Những hạng mục có leverage cao nhưng chưa có consumer thứ hai bị defer có chủ đích, không phải vì khó.

Trạng thái tại 2026-12-10: slice `report` và hardening `codebase-map` đã implement, test xanh, browser verification 28/28. Source intelligence, composition, design-system catalog và learning package vẫn là đề xuất.

## Prioritization

| Hạng mục                                             | Leverage   | Reuse      | Business value | Risk nếu không làm              | Complexity | Verification cost | Quyết định     |
| ---------------------------------------------------- | ---------- | ---------- | -------------- | ------------------------------- | ---------- | ----------------- | -------------- |
| Browser E2E cho HTML runtime                         | Cao        | Cao        | Cao            | Runtime regressions vô hình     | Trung bình | Trung bình        | MUST           |
| A11y/contrast/keyboard cho codebase-map              | Cao        | Trung bình | Cao            | Artifact không dùng được        | Thấp       | Thấp              | MUST (đã làm)  |
| Report type + evidence contract                      | Cao        | Cao        | Cao            | Platform vẫn chỉ là graph       | Trung bình | Thấp              | MUST (đã làm)  |
| Shared standalone HTML shell                         | Cao        | Cao        | Trung bình     | CSP/escaping drift              | Thấp       | Thấp              | MUST (đã làm)  |
| Source intelligence layer (Analyzer)                 | Cao        | Cao        | Trung bình     | Lặp logic khi thêm type         | Trung bình | Trung bình        | SHOULD (defer) |
| Composition manifest                                 | Trung bình | Cao        | Trung bình     | Không điều hướng nhiều artifact | Trung bình | Trung bình        | DEFER          |
| Design system catalog                                | Trung bình | Cao        | Cao            | Artifact lệch brand             | Cao        | Trung bình        | DEFER          |
| Runtime isolation/viewer sandbox                     | Cao        | Thấp       | Cao            | Không mở artifact lạ an toàn    | Cao        | Cao               | DEFER          |
| Learning package (H5P/SCORM/xAPI)                    | Thấp       | Thấp       | Cao tiềm năng  | Mất cơ hội LMS                  | Cao        | Cao               | DEFER          |
| Markdown/PDF primary output                          | Thấp       | Thấp       | Thấp           | Trái principle                  | Thấp       | Thấp              | REJECT         |
| Generic dashboard builder                            | Thấp       | Thấp       | Thấp           | Phình scope, slop aesthetics    | Cao        | Cao               | REJECT         |
| Template engine / component framework trong artifact | Thấp       | Thấp       | Thấp           | Dependency và bundle tăng       | Trung bình | Trung bình        | REJECT         |

## Phase 5.1 — Verify what exists (must, before expansion)

Mục tiêu: biến các tuyên bố hiện có thành bằng chứng tái lập được.

- Viết E2E project dưới `e2e/` cho HTML standalone: `file://`, Chromium thật, không page error, không request ngoài.
- Assertion: node click mở drawer; Escape đóng và trả focus; filter/search cập nhật count và empty state; zoom/fit đổi transform; viewport 390px không overflow.
- Giữ integration test jsdom hiện tại; E2E là lớp bổ sung, không thay thế.
- Ghi kết quả vào `docs/review/findings-verification.md` cùng môi trường chạy.

Acceptance:

- E2E chạy được bằng một lệnh documented, skip rõ ràng khi thiếu browser.
- Không flaky trong 3 lần chạy liên tiếp.
- Không thêm dependency mới ngoài Playwright đã có.

## Phase 5.2 — Source intelligence (should, gated on demand)

Điều kiện kích hoạt: có artifact type thứ hai dùng nx graph hoặc git history.

- Tách `WorkspaceModel` khỏi `nx-graph` adapter; fingerprint model.
- Viết analyzer test với fixture graph thật đã thu nhỏ.
- Chuyển `codebase-map` sang model mới mà output không đổi (determinism test chứng minh).
- Chỉ khi type thứ hai xuất hiện mới thêm consumer.

Acceptance:

- Cùng source → cùng model → cùng output byte-identical.
- Không tăng thời gian build quá 10%.
- Adapter cũ được xóa hoặc trở thành wrapper mỏng.

## Phase 5.3 — Composition (defer)

Điều kiện: có ít nhất hai artifact cần điều hướng cùng nhau trong một use case thật.

- Định nghĩa manifest schema + validator.
- CLI lệnh mới `compose` hoặc flag `--manifest`; không đổi lệnh hiện có.
- Không nhúng artifact; manifest chỉ tham chiếu path + sha256.

Acceptance:

- Manifest validate được; artifact thiếu hoặc hash lệch bị báo lỗi.
- Không thay đổi output của artifact đơn lẻ.

## Phase 5.4 — Design system artifacts (defer)

Điều kiện: có renderer thứ hai cần token/component (ví dụ UI inventory hoặc design review artifact).

- Sinh catalog JSON từ `libs/foundation/ui-foundation` tokens và `*.variants.ts`.
- Test phát hiện lệch catalog/source.
- Renderer dùng token đã sinh, không hardcode màu.

Acceptance:

- Catalog deterministic, có version.
- Artifact dùng token có contrast pass WCAG AA.
- Không kéo Vue runtime vào artifact.

## Phase 5.5 — Runtime isolation (defer)

Điều kiện: có nhu cầu mở artifact từ nguồn không tin cậy trong sản phẩm.

- Viewer wrapper mở artifact trong `<iframe sandbox>` với CSP riêng.
- Hoặc preview container đã có trong workspace.
- Không thay đổi artifact format.

Acceptance:

- Navigation và network bị chặn ở runtime, không chỉ static scan.
- Artifact vẫn mở được trực tiếp bằng browser khi không dùng viewer.

## Phase 5.6 — Learning packages (defer)

Điều kiện: có LMS/consumer thật và yêu cầu chuẩn cụ thể.

- Chọn H5P/SCORM/xAPI/cmi5; không giả định HTML standalone là package.
- Format mới trong registry, renderer riêng, validator riêng.
- Không đổi HTML artifact contract.

## Rejected directions

- **Markdown/PDF làm primary output**: trái principle standalone/interactive-first; PDF không giữ được interaction và evidence navigation.
- **Generic dashboard builder**: không có semantic model, dễ sinh dashboard trang trí; platform ưu tiên artifact có mục đích.
- **Template engine hoặc component framework trong artifact**: thêm dependency, tăng bundle, không giải quyết vấn đề hiện tại.
- **Tự động sinh finding/report bằng LLM trong CLI**: phá two-stage, không kiểm chứng được, dễ bịa evidence. AI author payload bên ngoài, CLI chỉ validate/render.

## Risks and mitigations

| Risk                                     | Mitigation                                                         |
| ---------------------------------------- | ------------------------------------------------------------------ |
| E2E flaky do timing                      | Assertion theo trạng thái DOM, không sleep dài; retry có kiểm soát |
| Source intelligence tách quá sớm         | Chỉ làm khi có consumer thứ hai; giữ test determinism              |
| Report bị dùng như nơi xả nội dung dài   | Giới hạn độ dài schema; authoring doc nhấn mạnh evidence           |
| Browser verification không chạy trong CI | Document rõ; coi là verification thủ công cho đến khi có E2E       |
| Design system catalog lệch source        | Sinh tự động + test drift                                          |

## Definition of done per phase

Mỗi phase chỉ được coi là xong khi:

1. Contract được document trong `docs/architecture/extension-contracts.md` hoặc ADR.
2. Có test unit/integration đúng tier; E2E nếu là browser surface.
3. `nx lint`, `nx test`, `nx typecheck` xanh.
4. Có verification độc lập, không do người implement tự duyệt.
5. Không thay đổi CLI contract nếu không có ADR.
