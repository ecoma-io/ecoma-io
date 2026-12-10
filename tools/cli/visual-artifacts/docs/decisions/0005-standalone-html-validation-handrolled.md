# DEC-0005: Standalone-HTML validation is hand-rolled static analysis

Status: Accepted (adversarial review Phase 0: APPROVE WITH FIXES)

## Context

HTML artifact phải standalone: không network, không server, tự chứa runtime. Nghiên cứu tooling cho thấy không có npm tool thống trị cho "validate file HTML thực sự standalone"; chuẩn ecosystem là build-time inlining + static analysis tự viết; các tool rời rạc (html-validate, strict-csp, csp_evaluator) chỉ phủ từng slice. Repo có jsdom/happy-dom (direct) và parse5 (transitive — không deep-import được).

## Decision

Tự viết validator tier trong CLI (static analysis): scan mọi `src`/`href`/`poster`/`srcset` và inline script text cho external references (http(s), protocol-relative //) và runtime sinks đầy đủ (adversarial review F3): `fetch`, `XMLHttpRequest`, `WebSocket`, `Worker`, dynamic `import()`, `eval`/`new Function`, string `setTimeout`/`setInterval`, `document.write`, `navigator.sendBeacon`, `meta http-equiv=refresh`, URL `javascript:`, inline event handlers (`on*=`). Yêu cầu mọi script inline. Assert `<meta http-equiv="Content-Security-Policy">` **exact match** với canonical CSP của architecture.md (validator từ chối CSP yếu hơn hoặc khác). Check metadata block bắt buộc. HTML parse dùng jsdom (đã có).

## Alternatives

- Thêm `html-validate` (MIT, 11.27): linter cấu trúc HTML5 offline — không kiểm remoteness, thêm dep cho một phần nhỏ.
- Playwright-based runtime validation: nặng, không deterministic bằng static check; giữ làm kiểm chứng thủ công/skill workflow, không làm gate chính.

## Consequences

- Validator là pure functions dễ unit test (fixture HTML hợp lệ/vi phạm từng rule).
- Static analysis không chứng minh runtime an toàn tuyệt đối — security model phải nêu rõ trust boundary và giới hạn này (documented, không tuyên bố quá). Residual risk mạnh nhất được công khai (F3): CSP không chặn top-level navigation (`window.location` exfiltration); CSP meta bỏ qua `frame-ancestors`/`report-uri`/`sandbox`; giá trị thực của canonical CSP là runtime-block network egress qua `connect-src 'none'`.

## Addendum (hardening 2026-12-10)

Danh sách sink ở phần Decision là trạng thái lúc quyết định; catalog hiện hành và normative nằm ở `docs/design/contracts.md` (Canonical CSP + sink list). Hardening mở rộng scan: navigation sinks (`window.open`, `open(` không định tính, gán `location`/`location.href`, `location.assign/replace`), obfuscation sinks (`String.fromCharCode`, `atob`, `unescape`, quoted-member access mở rộng `open`/`assign`/`replace`/`href`), elements `base`/`portal`, CSP meta phải nằm trong `<head>`, URL scan cho `speculationrules` data blocks (JSON.parse rồi scan dạng stringified, fallback raw + decode escape), CSS `url()`/`@import` sau khi normalize comments + decode escapes. Sink scan chạy trên biến thể textContent đã decode `\uXXXX`/`\xXX` escape và đã strip block comment — chặn identifier escape (`window.open`), quoted-member escape (`["location"]`) và comment insert (`window/*x*/.open(`). Residual được công khai: scan là regex, không phải JS parser — member access ghép chuỗi runtime (`window["fe"+"tch"]`), line-comment insert và cấu trúc ngữ pháp phức tạp vẫn nằm ngoài khả năng; mXSS ngoài khả năng static gate; navigation qua user gesture (click link) không bị CSP hay sink scan chặn — không có lớp runtime isolation (architecture.md Security model).
