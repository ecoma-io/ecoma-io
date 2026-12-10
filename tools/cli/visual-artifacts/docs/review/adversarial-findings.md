# Adversarial Findings

## Executive summary

Review đối kháng trên baseline `8b3fc2e` không tìm thấy P0 trong các contract lõi: registry, schema validation, canonical fingerprint, sidecar atomic publication và video trust model đều có test thực thi và đứng vững trước các ca hostile đã thử. Rủi ro lớn nhất nằm ở **khoảng cách giữa tuyên bố và kiểm chứng** và ở **chất lượng runtime HTML**, không nằm ở domain model.

Hai lỗi runtime đã được tái lập bằng Chromium thật và sửa trong đợt này: pointer capture trên viewport nuốt click vào node, và không có cách fit graph sau khi pan/zoom. Ba lỗi chất lượng hiển thị/accessibility cũng được xác nhận và sửa: contrast node `lib`/`infra` dưới WCAG AA, thiếu role/accessible name/focus management, và thiếu live region cho search. Các thiếu hụt kiến trúc dài hạn (source intelligence, composition, design-system catalog, runtime isolation) được xác nhận nhưng defer có điều kiện, ghi trong ADR-0013..0015.

Trạng thái sau đợt này: **7 finding P1 đã đóng hoặc đóng một phần**, **1 finding P1 còn mở** (VAA-11, runtime isolation), không có P0. VAA-08 được hạ xuống P2 sau verification độc lập vì chưa có consumer thứ hai. Các finding còn mở/defer được đưa vào Phase 4 verification độc lập; không finding nào trong tài liệu này được coi là đã đóng nếu chưa có test hoặc probe tái lập.

## Method

- Đọc source, test, docs và sidecar của `visual-artifacts-cli`; không dùng tài liệu làm bằng chứng thay cho code.
- Chạy test suite, lint, typecheck; build artifact thật từ fixture và từ nx graph.
- Dùng Chromium headless (Playwright) mở output qua `file://`, kiểm tra console, request, click, keyboard, focus, zoom, filter, viewport 390px.
- Đo contrast bằng công thức WCAG relative luminance trên màu fill thực tế.
- Mỗi finding ghi rõ tái lập, impact và trạng thái; finding không tái lập được ghi là `PLAUSIBLE`, không ghi là confirmed.

## Findings

### VAA-01 — P1 — No browser verification for HTML runtime

- **Trạng thái**: CONFIRMED, PARTIALLY RESOLVED.
- **Bằng chứng**: baseline không có test Playwright/E2E; `src/renderers/codebase-map-html.test.ts` chạy jsdom, không mô phỏng pointer capture, layout CSS hay focus của browser thật.
- **Tái lập**: mở output `file://` trong Chromium, click node — baseline không mở drawer (xem VAA-02).
- **Impact**: mọi regression về tương tắc, responsive, focus, console error đều lọt qua CI.
- **Xử lý**: probe đã được đưa vào repo tại `scripts/browser-probe.mjs`; chạy trên output rebuild từ code hiện tại đạt 28/28 check (map + report), verifier độc lập đạt 35/35 với bộ check rộng hơn. Chưa đưa vào CI; E2E project là roadmap 5.1.
- **Kết luận**: giảm rủi ro nhưng chưa đóng.

### VAA-02 — P1 — Pointer capture blocks node clicks

- **Trạng thái**: CONFIRMED, FIXED.
- **Bằng chứng**: runtime cũ gọi `setPointerCapture` ngay trong `pointerdown`, khiến `click` không đến node. Code hiện tại chỉ capture sau khi vượt ngưỡng drag 3px (`src/renderers/codebase-map-html.ts:753-758`), và `endPan` set `clickSuppressed` theo trạng thái pan (`:767-779`).
- **Tái lập**: Chromium, click `g.va-node` — trước fix drawer không mở; sau fix mở đúng project.
- **Impact**: artifact chính không dùng được bằng chuột trên browser thật.
- **Regression test**: test jsdom dispatch `MouseEvent('click')` trực tiếp, bỏ qua pointer events — nó bảo vệ hành vi click nhưng **không** bắt lại được bug capture-quá-sớm; bằng chứng chống tái phát thực tế là browser probe `scripts/browser-probe.mjs`.

### VAA-03 — P1 — No fit-to-view after pan or zoom

- **Trạng thái**: CONFIRMED, FIXED.
- **Bằng chứng**: baseline chỉ có pan/zoom gesture, không có control fit; graph có thể ra ngoài viewport. Code hiện tại có `fitToView` với padding 32, clamp 0.1–1: `src/renderers/codebase-map-html.ts:703-716`, button `Fit` tại `399`.
- **Tái lập**: Chromium, zoom in rồi click Fit — transform thay đổi và graph trở lại viewport.
- **Impact**: người đọc mất ngữ cảnh, đặc biệt với workspace 62 project.
- **Regression test**: browser probe check zoom in/fit.

### VAA-04 — P1 — Node fill contrast below WCAG AA

- **Trạng thái**: CONFIRMED, FIXED.
- **Bằng chứng**: `#059669` (lib) = 3.77:1 và `#d97706` (infra) = 3.19:1 với chữ trắng 13px, dưới ngưỡng 4.5:1. Màu hiện tại `#047857` = 5.48:1 và `#b45309` = 5.02:1: `src/renderers/codebase-map-html.ts:37-44`.
- **Tái lập**: tính relative luminance từ hex; hoặc đọc computed style trong Chromium.
- **Impact**: nhãn project không đọc được với người có thị lực thấp; vi phạm WCAG 2.2 AA.
- **Regression test**: browser probe đọc computed background; chưa có test tự động cho mọi kind.

### VAA-05 — P1 — Missing semantics and focus management

- **Trạng thái**: CONFIRMED, FIXED (một phần VAA-16).
- **Bằng chứng**: baseline node là `g` không role/label; drawer không quản lý focus; search không có live region. Code hiện tại: node `role="button"` + `aria-label` (`519-521`), drawer `role="region"` + `aria-labelledby` (`572-575`), focus close button khi mở (`611`), Escape trả focus (`613-620`), count `role="status"` (`403-404`).
- **Tái lập**: Chromium keyboard Tab tới node, Enter mở drawer, Escape đóng — pass; trước fix không có đường keyboard.
- **Impact**: artifact không dùng được bằng keyboard/screen reader.
- **Regression test**: jsdom assert role/label/aria-labelledby; browser probe keyboard.

### VAA-06 — P1 — Heterogeneous artifact model unproven

- **Trạng thái**: CONFIRMED, RESOLVED (trong phạm vi một type mới).
- **Bằng chứng**: baseline chỉ có `codebase-map` và `video`; envelope có thể chỉ phù hợp graph. Đợt này thêm `report` payload schema v1, renderer HTML, integration build test: `src/domain/types/report.ts`, `src/renderers/report-html.ts`, `tests/report.test.ts`.
- **Impact**: nếu envelope không chứa được type khác, toàn bộ vision B–E sai hướng.
- **Kết luận**: envelope + registry chứa được một type không phải graph. Không chứng minh toàn bộ vision; composition/learning vẫn mở.

### VAA-07 — P1 — No content-level evidence or provenance

- **Trạng thái**: CONFIRMED, PARTIALLY RESOLVED.
- **Bằng chứng**: baseline chỉ có fingerprint source; finding không tồn tại. `report` thêm evidence kind/ref/path/line/detail và semantic gate: `src/domain/types/report.ts:52-180`.
- **Impact**: artifact phân tích không trace được về source, dễ thành ý kiến.
- **Kết luận**: đúng hướng nhưng chỉ áp dụng cho report; evidence chưa phải contract dùng chung.

### VAA-08 — P2 — Source intelligence mixed into adapters

- **Trạng thái**: CONFIRMED, DEFERRED.
- **Bằng chứng**: `src/sources/nx-graph.ts` vừa đọc graph vừa map sang payload codebase-map; chưa có model dùng chung.
- **Impact**: type thứ hai dùng workspace data sẽ lặp logic hoặc buộc adapter biết nhiều payload.
- **Quyết định**: DEC-0013 — chỉ tách Analyzer khi có consumer thứ hai thật; roadmap 5.2.
- **Lý do defer**: chưa có consumer thứ hai; tách bây giờ là abstraction rỗng.
- **Điều chỉnh sau verification**: verifier độc lập xác nhận nội dung nhưng đề nghị P2 vì chưa có consumer thứ hai; lead chấp nhận hạ cấp, giữ defer theo DEC-0013.

### VAA-09 — P2 — No composition or cross-artifact reference

- **Trạng thái**: CONFIRMED, DEFERRED.
- **Bằng chứng**: metadata chỉ có `sources`, `source_fingerprints`, `formats`; không có artifact id/ref.
- **Impact**: không điều hướng được map + report + lesson như một bộ.
- **Quyết định**: DEC-0014 — manifest tham chiếu khi có use case; không iframe, không bundle.

### VAA-10 — P2 — No machine-readable Design System catalog

- **Trạng thái**: CONFIRMED, DEFERRED.
- **Bằng chứng**: `libs/foundation/ui-foundation` có tokens nhưng không có JSON catalog; renderer hardcode màu.
- **Impact**: artifact lệch brand, contrast được kiểm thủ công.
- **Quyết định**: DEC-0015 — sinh catalog từ token/variants khi có renderer thứ hai cần.

### VAA-11 — P1 — No runtime isolation for HTML artifacts

- **Trạng thái**: CONFIRMED, OPEN (disclosed residual).
- **Bằng chứng**: `docs/architecture.md` Security model; static scan + CSP, không sandbox; top-level navigation vẫn là kênh exfiltration.
- **Impact**: mở artifact từ nguồn không tin cậy trong profile có credentials là rủi ro thật.
- **Xử lý hiện tại**: không tuyên bố "an toàn"; khuyến nghị browser profile cách ly. Runtime isolation là roadmap 5.5, chưa implement.

### VAA-12 — P2 — HTML shell duplicated across renderers

- **Trạng thái**: CONFIRMED, FIXED.
- **Bằng chứng**: baseline mỗi renderer tự dựng DOCTYPE/CSP/metadata. Đợt này tách `src/renderers/html-document.ts`; cả hai renderer dùng chung (DEC-0011).
- **Impact**: drift CSP/escaping, lỗi bảo mật cục bộ.
- **Regression test**: report test assert CSP canonical; codebase-map test giữ nguyên.

### VAA-13 — P2 — Edges overlap node boxes and lack arrowheads

- **Trạng thái**: CONFIRMED, FIXED.
- **Bằng chứng**: baseline vẽ path từ tâm node tới tâm node; mũi tên không có. Code hiện tại trim theo biên rectangle + marker `va-arrow`/`va-arrow-emphasis`: `src/renderers/codebase-map-html.ts` (`edgePath`, `boundaryPoint`).
- **Impact**: quan hệ khó đọc, đặc biệt khi node dày.
- **Regression test**: test midpoint label đã cập nhật theo path thực tế; browser probe không lỗi.

### VAA-14 — P2 — No automated accessibility regression

- **Trạng thái**: CONFIRMED, OPEN.
- **Bằng chứng**: không có axe-core hay assertion a11y tự động; browser probe chỉ kiểm một số hành vi.
- **Impact**: a11y có thể regression mà CI không bắt.
- **Đề xuất**: thêm axe vào browser verification (roadmap 5.1) khi E2E project tồn tại.

### VAA-15 — P3 — Search dims instead of hides unmatched nodes

- **Trạng thái**: CONFIRMED, ACCEPTED.
- **Bằng chứng**: runtime dùng class `va-node-dim` opacity 0.12, không `hidden`; count vẫn báo "1 of 62 projects".
- **Impact**: với graph lớn, node mờ vẫn chiếm chỗ và có thể gây nhầm; đổi lại giữ được ngữ cảnh graph.
- **Quyết định**: chấp nhận trong đợt này; nếu có phản hồi người dùng, thêm chế độ hide.

### VAA-16 — P2 — Drawer lacks an accessible name link

- **Trạng thái**: CONFIRMED, FIXED.
- **Bằng chứng**: drawer từng có `aria-label` tĩnh chung chung; hiện tại `aria-labelledby="va-drawer-title"` trỏ tới tên project: `src/renderers/codebase-map-html.ts:570-576`.
- **Impact**: screen reader không đọc được ngữ cảnh project.
- **Regression test**: jsdom assert `aria-labelledby`.

### VAA-17 — P2 — Report URL evidence is not a link

- **Trạng thái**: CONFIRMED, ACCEPTED.
- **Bằng chứng**: renderer dùng `textContent`; URL hiển thị text.
- **Impact**: bất tiện cho người đọc, nhưng tránh navigation ra ngoài từ artifact.
- **Quyết định**: giữ text trong v1; ghi rõ trong `docs/design/report.md`.

### VAA-18 — P3 — Cross-machine video determinism unverified

- **Trạng thái**: CONFIRMED, DEFERRED.
- **Bằng chứng**: test chỉ so byte-identical trên cùng máy; `--docker` pin là follow-up.
- **Impact**: output có thể khác giữa môi trường.
- **Quyết định**: ngoài phạm vi đợt này; giữ tuyên bố đúng phạm vi.

### VAA-19 — P2 — No E2E project for browser surfaces

- **Trạng thái**: CONFIRMED, DEFERRED.
- **Bằng chứng**: repo test policy yêu cầu E2E cho hai project runtime; HTML artifact là browser surface nhưng chưa có `e2e/` project.
- **Impact**: không có regression gate tự động.
- **Đề xuất**: roadmap 5.1.

### VAA-20 — P3 — Artifact evidence ref is not hash-bound

- **Trạng thái**: CONFIRMED, DEFERRED.
- **Bằng chứng**: evidence schema chỉ có `ref` string; không có `sha256` hay validator tồn tại file.
- **Impact**: report có thể trỏ tới artifact không tồn tại hoặc đã đổi.
- **Đề xuất**: thêm optional `sha256` khi có composition/manifest (DEC-0014).

## Review round 2 — platform proof diff

Independent code review trên diff platform proof (subagent riêng, không sửa file) không tìm thấy P0/P1; 3 finding P2 và 9 finding P3, tất cả CONFIRMED. Trạng thái sau khi adjudicate và fix:

| ID  | Mức | Nội dung                                                          | Trạng thái | Xử lý                                                                                      |
| --- | --- | ----------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------ |
| F1  | P2  | Rò trạng thái pan khi pointerup xảy ra ngoài viewport             | FIXED      | `pointerup`/`pointercancel` gắn trên `window` + guard `pointerId`; hover sau thả không pan |
| F2  | P2  | Thiếu regression test cho chính các fix tương tác                 | PARTIAL    | Thêm test jsdom cho ngưỡng drag, click sau drag, pan sau thả ngoài, zoom, Escape/focus     |
| F3  | P2  | `lang="en"` hardcode; report không khai báo được ngôn ngữ         | FIXED      | Payload report có `lang` (BCP-47, additive); shell nhận `lang`; test vi/en                 |
| F4  | P3  | Escape kéo focus khỏi search khi drawer đã đóng                   | FIXED      | Guard `drawer.hidden`, reset `lastFocusedNode`; có test                                    |
| F5  | P3  | Boundary label contrast 4.34:1                                    | FIXED      | `#475569` (~6.9:1 trên `#f1f5f9`)                                                          |
| F6  | P3  | Test edge label tự suy từ path, không chứng minh trim             | FIXED      | Assert endpoint nằm trên biên node rect và `marker-end`                                    |
| F7  | P3  | Unit test renderer chạy validator production                      | FIXED      | Bỏ assertion validator khỏi unit; integration vẫn assert `validated` + `findings_summary`  |
| F8  | P3  | Fixture đăng ký của `report` không được test                      | FIXED      | Unit parse fixture; integration assert authoring ref tồn tại                               |
| F9  | P3  | `data-status`/`data-confidence` là dead code                      | FIXED      | Xoá; giữ `data-severity` được CSS dùng                                                     |
| F10 | P3  | Test filter không chạy select status/confidence                   | FIXED      | Test chạy cả ba select và assert count/empty state                                         |
| F11 | P3  | Không có CLI end-to-end cho `report`                              | FIXED      | Case build → validate → inspect `--json` trong `tests/cli.test.ts`                         |
| F12 | P3  | README mục `list` stale; tham chiếu verification doc chưa tồn tại | FIXED      | README cập nhật `report`; `findings-verification.md` đã có; chốt một con số probe 28/28    |

F2 giữ PARTIAL vì browser probe vẫn là bước thủ công ngoài CI (roadmap 5.1); test jsdom mới bảo vệ được logic threshold, không thay thế browser thật.

## Disputed and rejected claims

- **"Static validation + CSP làm artifact an toàn"** — REJECTED. Gate chỉ chứng minh pass validation; không chứng minh an toàn runtime. Navigation exfiltration và mXSS vẫn là residual.
- **"Thêm report là đã hoàn thành Visual Artifact Platform"** — REJECTED. Report chứng minh một vertical slice; composition, design system, source intelligence, learning package vẫn thiếu.
- **"Search ẩn node không khớp"** — REJECTED (không đúng code): runtime dim, không hide.
- **"Video build đã network-isolated"** — REJECTED. Env allowlist không chặn network; DEC-0008 đã ghi rõ.

## Topic coverage

| Chủ đề bắt buộc            | Finding liên quan      | Kết luận                                    |
| -------------------------- | ---------------------- | ------------------------------------------- |
| Domain boundaries          | VAA-08                 | Adapter trộn analysis; defer có điều kiện   |
| Source intelligence        | VAA-08                 | Chưa có Analyzer; roadmap 5.2               |
| Heterogeneous models       | VAA-06, VAA-07         | Envelope chứa được report; evidence mới     |
| Renderer/runtime contracts | VAA-02, 03, 12, 13, 16 | Đã sửa; còn thiếu E2E/a11y automation       |
| Security boundaries        | VAA-11, 17, 20         | Không runtime isolation; residual công khai |
| Testing/verification       | VAA-01, 14, 19         | Browser probe thủ công; E2E defer           |
| Design system              | VAA-10                 | Chưa có catalog; defer                      |
| Composition                | VAA-09, 20             | Manifest defer                              |
| Video                      | VAA-18                 | Determinism cùng máy; cross-machine defer   |
