# Findings Verification

## Executive summary

Verification độc lập cho các finding P0/P1 được thực hiện bởi một subagent riêng, không phải người implement, trên worktree `sabrefish` tại 2026-12-10. Verifier đọc source, chạy lại toàn bộ target, build artifact thật từ fixture và từ nx graph, và probe bằng Chromium trên output `file://`. Verifier không sửa repository; mọi artifact tạm nằm ngoài repo.

Kết quả: **9/9 finding P1 được xác minh**, không có P0. Trong đó 7 finding có fix đúng như mô tả (4 CONFIRMED toàn phần, 3 PARTIALLY CONFIRMED vì thiếu regression test tự động), 2 finding CONFIRMED ở trạng thái defer/open có lý do. Verifier bác bỏ một số **claim phụ** của tài liệu findings — số liệu probe không tái lập được, số học executive summary sai, citation dòng lệch, và mô tả jsdom click test như regression test cho pointer capture. Các claim đó đã được sửa trong `adversarial-findings.md`; bản thân kết luận P1 không đổi.

Verifier cũng đề nghị hạ VAA-08 từ P1 xuống P2 vì chưa có consumer thứ hai dùng workspace data. Lead chấp nhận hạ cấp này và ghi lại như một adjudication, không phải bằng chứng mới.

## Method

Verifier chạy độc lập, không dùng lại số liệu của implementer:

- `pnpm exec nx test visual-artifacts-cli --skip-nx-cache` — exit 0.
- `pnpm exec nx lint visual-artifacts-cli` — exit 0.
- `pnpm exec nx typecheck visual-artifacts-cli` — exit 0.
- Build report từ `tests/.fixtures/report.source.fixture`, build map từ `--source-type nx-graph`; `validate` và `inspect` trên output.
- Build report với evidence `ftp://…` để kiểm semantic gate.
- Chromium probe tự viết trên output `file://`: click, keyboard, focus, zoom/fit, pan, search, filter, empty state, viewport 390px, console error, request ngoài.
- Navigation probe: từ artifact đã build, gán `location.href` tới HTTP server cục bộ để kiểm CSP có chặn top-level navigation hay không.
- Đối chiếu baseline bằng `git show`/`git grep` trên `8b3fc2e`, không build lại artifact baseline.

## Verdicts

| ID     | Verdict                    | Bằng chứng chính                                                                                                                                                                                                                                              | Residual                                                                                                 |
| ------ | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| VAA-01 | CONFIRMED, PARTIALLY FIXED | Không có Playwright/E2E/axe trong `src/`, `tests/`, `project.json`; `e2e/` không tồn tại. Browser verification vẫn ngoài CI.                                                                                                                                  | Regression runtime có thể lọt CI; probe là thủ công, không phải gate.                                    |
| VAA-02 | PARTIALLY CONFIRMED        | Capture chỉ sau drag >3px tại `src/renderers/codebase-map-html.ts:753-758`; `endPan` set `clickSuppressed` tại `:767-779`. Baseline capture ngay trong `pointerdown` (`git show 8b3fc2e`, dòng 623-628). Chromium: click mở drawer, kéo pan rồi click vẫn mở. | Test jsdom dispatch `MouseEvent('click')` trực tiếp, bỏ qua pointer events — không bắt lại được bug gốc. |
| VAA-03 | PARTIALLY CONFIRMED        | `fitToView` tại `:703-716`, nút Fit tại `:399`. Baseline không có `fitToView`. Probe: zoom in rồi Fit trả transform về giá trị ban đầu, graph nằm trong viewport.                                                                                             | Chỉ probe thủ công; clamp min 0.1 nghĩa là graph cực lớn vẫn có thể tràn.                                |
| VAA-04 | PARTIALLY CONFIRMED        | Màu hiện tại `#047857`/`#b45309` tại `:37-44`; đo computed fill trong Chromium: 5.48:1 và 5.02:1. Baseline `#059669`/`#d97706` tính ra 3.77:1 và 3.19:1 — khớp claim.                                                                                         | Không có test contrast tự động theo kind.                                                                |
| VAA-05 | PARTIALLY CONFIRMED        | `role=button` + `aria-label` tại `:519-521`; drawer `role=region` + `aria-labelledby` tại `:572-575`; focus close tại `:611`; Escape trả focus tại `:613-620`; live count tại `:403-404`. Chromium: Tab/Enter/Escape hoạt động.                               | Focus management và keyboard chỉ có probe, không có regression test tự động.                             |
| VAA-06 | CONFIRMED                  | `report` đăng ký tại `src/index.ts:31` và renderer tại `:37`; `list --json` trả type; build fixture exit 0; `validate` exit 0; `inspect` sidecar `valid`. Core lifecycle không đổi.                                                                           | Chỉ chứng minh envelope chứa một type không phải graph; không chứng minh toàn vision.                    |
| VAA-07 | CONFIRMED                  | `EvidenceRef` tại `src/domain/types/report.ts:17-23`; evidence `minItems: 1`; semantic gate tại `:150-180`. CLI: evidence `ftp://` → exit 2, stderr nêu đúng path, không ghi output.                                                                          | Evidence chỉ tồn tại trong `report`; chưa hash-bound.                                                    |
| VAA-08 | CONFIRMED, DEFERRED        | `src/sources/nx-graph.ts:211-271` trộn đọc graph và map payload; không có Analyzer/WorkspaceModel trong `src`.                                                                                                                                                | Chưa có consumer thứ hai — verifier đề nghị P2; lead chấp nhận.                                          |
| VAA-11 | CONFIRMED, OPEN            | `CANONICAL_CSP` tại `src/domain/html.ts:1-2` không có `sandbox`/`navigate-to`; `docs/architecture.md:66-78` công khai residual. Probe: `location.href` tới HTTP server cục bộ **điều hướng thành công**, server nhận query.                                   | Exfiltration qua top-level navigation là thật; mitigation chỉ là profile cách ly.                        |

## Claims rejected or corrected

| Claim của tài liệu findings                            | Kết luận của verifier                                                                                                                | Xử lý                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| "Đã chạy Chromium probe 28/28" trong VAA-01 và roadmap | Không tái lập được: không có script/log trong repo. Verifier tự probe đạt 35/35 nên hành vi cốt lõi đúng, nhưng con số cũ vô căn cứ. | Đưa probe vào `scripts/browser-probe.mjs` để tái lập; ghi kết quả chạy thật 28/28. |
| "6 finding P1 đã đóng/đóng một phần, 4 P1 còn mở"      | Sai số học: chỉ có 9 heading P1.                                                                                                     | Sửa executive summary theo bảng verdict.                                           |
| Citation dòng của VAA-02/03/05                         | Nội dung đúng, số dòng lệch vài dòng.                                                                                                | Cập nhật theo số dòng verifier đọc được.                                           |
| "Test jsdom click là regression test cho VAA-02"       | Test tồn tại nhưng dispatch click tổng hợp, không đi qua pointer capture, nên không chống tái phát.                                  | Ghi rõ giới hạn này trong VAA-02.                                                  |
| "Static validation + CSP làm artifact an toàn"         | REJECTED — probe navigation chứng minh ngược lại.                                                                                    | Giữ nguyên kết luận rejected đã có; không thêm tuyên bố an toàn.                   |
| "Search ẩn node không khớp"                            | REJECTED — runtime dim, probe đếm 61 dim/0 hidden.                                                                                   | Giữ nguyên.                                                                        |
| "Video build đã network-isolated"                      | REJECTED — không có network isolation; DEC-0008 đã ghi.                                                                              | Giữ nguyên.                                                                        |

## Independent browser verification

Probe được đưa vào repo để kết quả tái lập được: `tools/cli/visual-artifacts/scripts/browser-probe.mjs`. Script nhận thư mục chứa `map.html` và `report.html`, mở qua `file://`, kiểm tra console/page error, request ngoài, click, keyboard, focus, zoom/fit, search, filter, empty state, live count và viewport 390px.

Lệnh chạy thật trong đợt này:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-graph --out /tmp/va-probe2/map.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build tools/cli/visual-artifacts/tests/.fixtures/report.source.fixture --out /tmp/va-probe2/report.html
node tools/cli/visual-artifacts/scripts/browser-probe.mjs /tmp/va-probe2
```

Kết quả: **28/28 check pass** trên output build từ code hiện tại — 62 node, drawer mở bằng click và Enter, focus close/restore đúng, zoom và fit đổi transform, search 62→1 project, không overflow ở 390px, report filter/empty state/live count đúng, không script error và không request ngoài.

Probe độc lập của verifier đạt 35/35 với bộ check rộng hơn (thêm pan, click ở viewport 390px, contrast badge report). Hai bộ check khác nhau về số lượng nhưng cùng kết luận hành vi; không bộ nào thay thế audit accessibility toàn trang.

## Trade-offs recorded

- **Browser verification thủ công**: chấp nhận trong đợt này vì E2E project riêng (roadmap 5.1) chưa tồn tại; probe trong repo giảm rủi ro "số liệu không tái lập" nhưng không phải CI gate.
- **VAA-08 hạ P1 → P2**: nợ kiến trúc chưa có consumer; giữ defer theo DEC-0013 nhưng không giữ mức ưu tiên P1.
- **VAA-11 giữ OPEN**: không thể đóng bằng static validation; chỉ đóng khi có runtime isolation hoặc viewer sandbox, thuộc roadmap 5.5.

## Verification note

Mọi verdict trong bảng trên đến từ verifier độc lập; con số probe và lệnh chạy trong mục "Independent browser verification" do lead chạy lại trên repo script sau khi verifier hoàn tất. Không có finding nào được đánh dấu đã đóng nếu chỉ có tài liệu mô tả.

## Phase 8 independent acceptance

Một subagent thứ hai, read-only, chạy acceptance sau khi mọi fix hoàn tất. Verifier không sửa file repo; nó tái tạo artifact trong `/tmp/va-accept` và tự chạy probe.

| #   | Hạng mục                                              | Verdict            | Bằng chứng chính                                                                                                                                                     |
| --- | ----------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Artifact envelope + registry key `(typeId, formatId)` | PASS               | `src/domain/artifact-model.ts:5-32`; `src/domain/registry.ts:13-20` (key `typeId\0formatId`)                                                                         |
| 2   | Ba type, ba cặp renderer                              | PASS               | `codebase-map.ts:179-181` (v2), `report.ts:224-226` (v1), `video.ts:58-60` (v1); `list --json` trả đúng ba cặp                                                       |
| 3   | CLI contract không đổi: 4 lệnh, exit 0/1/2            | PASS               | `src/commands/shared.ts:17-23`, `build.ts:188-190`, `src/index.ts:30-37`; `--version` → `0.3.0`                                                                      |
| 4   | Standalone `file://`, không request ngoài             | PASS               | `scripts/browser-probe.mjs /tmp/va-accept` → `28/28 checks passed`                                                                                                   |
| 5   | Responsive 390px không overflow                       | PASS               | Hai check 390px của probe pass (map + report)                                                                                                                        |
| 6   | Accessibility codebase-map                            | PASS               | role/aria-label `codebase-map-html.ts:519-521`, drawer `:571-575`, focus `:611`, Escape `:677-679`, restore `:620-624`, live region `:403-404`; contrast 4.60–6.92:1 |
| 7   | Security HTML, có công khai thiếu runtime isolation   | PASS               | CSP `html-document.ts:23`; sink/external scan `validators/html.ts:59-122,419-455`; không sandbox/iframe — khớp `architecture.md:68-78` và VAA-11                     |
| 8   | Video determinism, ffprobe, cleanup, signal           | PASS               | `tests/video.test.ts:226-291` (byte-identical + render block), cleanup `:593-606`, SIGINT `:889-992`; suite chạy thật, không skip                                    |
| 9   | Skill + mirror đồng bộ                                | PASS               | `SKILL.md` có trigger, preconditions, 4 lệnh, exit-code table, completion criteria; `cmp -s` cả hai mirror exit 0                                                    |
| 10  | Failure recovery                                      | PASS               | Payload sai schema → exit 2, không ghi file; format lạ → exit 2; test tại `tests/cli.test.ts:347-374`, `src/commands/commands.test.ts:153-175`                       |
| 11  | Design system reuse                                   | PASS (không reuse) | Renderer không import `libs/foundation/ui-foundation`, CSS hardcode hex — đúng như DEC-0015 mô tả                                                                    |

Mâu thuẫn tài liệu–code verifier tìm thấy và đã sửa ở nơi sở hữu quy tắc:

- `SKILL.md` nói wrapper có "exactly three top-level keys"; parser chỉ bắt buộc ba field và bỏ qua key thừa (`artifact-model.ts:14-32`). Sửa SKILL.md, re-sync mirror.
- `contracts.md` (normative) thiếu `video-project` trong `SourceRef` và trong CLI signature, thiếu `mp4` trong `--format`. Đã bổ sung theo `src/domain/types.ts:3-6` và README.
- `architecture.md` ví dụ cặp "codebase-map→video"; cặp thực tế là `(codebase-map, html)`, `(report, html)`, `(video, mp4)`. Đã sửa.

Giới hạn của acceptance: verifier không chạy lại `devtools install` (chỉ byte-compare mirror), không kiểm hành vi screen reader thật, và contrast được tính lại thủ công vì chưa có test tự động. Ba điểm này giữ nguyên là residual, không được ghi thành đã đóng.
