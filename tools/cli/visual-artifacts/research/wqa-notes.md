# W-QA visual verification notes

Tài liệu này ghi lại những gì đã được kiểm chứng thật (không phải giả định), các quyết định thiết kế của harness `scripts/visual-regression.mjs`, và cách mở rộng khi có artifact type mới. Mọi lệnh dưới đây chạy từ workspace root trên đúng máy đã tạo golden.

## Verified environment

- Playwright driver: package `playwright` 1.65.1 có sẵn trong `node_modules` ở workspace root; harness import trực tiếp, không cần khai báo dependency mới.
- Browser: cached headless chromium, version `159.0.8154.6`, chạy được với `chromium.launch({ headless: true })` — xác nhận bằng cách audit thật cả 3 artifact (`a11y` in ra browser version này).
- `axe-core` không resolve được từ workspace root (chỉ tồn tại trong pnpm store như transitive dependency của Storybook addon), nên toàn bộ accessibility check được implement in-page bằng `getComputedStyle` và Tab traversal thật; không thêm dependency.
- `pngjs` không có trong node_modules, nên PNG decoding được implement tối giản trong repo bằng `node:zlib` (`inflateSync`): hỗ trợ bit depth 8, color type 0/2/3/4/6, đủ 5 loại scanline filter.
- Determinism: capture trên cùng máy cho kết quả byte-equal giữa hai browser launch riêng biệt; khi chạy full suite dưới tải CPU cao có thể xuất hiện lệch ±1 channel ở một số pixel antialiasing — nằm trong tolerance và `diffPixels` vẫn bằng 0.

## Screenshot harness

- Viewport cố định 1440×900, `deviceScaleFactor: 1`; context cố định `timezoneId: UTC`, `locale: en-US`, `reducedMotion: reduce`, `colorScheme: light`; launch args tắt hinting/LCD text/scrollbar và ép `srgb`.
- Chờ load xong: `load` → inject CSS tắt animation/transition → `document.fonts.ready` → hai `requestAnimationFrame` liên tiếp trước khi chụp.
- Fail closed: mọi network request ngoài `file:`/`data:`/`blob:` và mọi `pageerror`/console error đều bị coi là lỗi (exit 1).
- Convention: golden mặc định ở `tests/.snapshots/<case>.png`, manifest `<case>.json` cùng thư mục ghi viewport, hash PNG (sha256), kích thước ảnh, browser version và tolerance. `--update` ghi lại golden + manifest; không có `--update` mà thiếu golden thì exit 2 kèm hướng dẫn.
- So sánh: decode cả hai PNG rồi so từng pixel với hai ngưỡng — `channelTolerance` (mặc định 8/255) và `maxDiffRatio` (mặc định 0.001). Byte-equality tuyệt đối bị loại vì quá giòn (đã quan sát lệch ±1 channel khi máy bận); tolerance nhỏ này vẫn bắt được mọi thay đổi thị giác thật (test drift dùng thay đổi background cho diff ratio ~1).
- Exit codes: 0 pass, 1 lệch/vi phạm, 2 usage hoặc thiếu golden.

## Accessibility harness

Các check mà static validation trong `src/validators/html.ts` không thể làm được, chạy trên page thật:

- Keyboard reachability: liệt kê interactive candidates theo selector (native control, `[tabindex]`, role tương tác…), ép `Tab` thật qua `page.keyboard.press` và ghi lại element nhận focus; candidate không bao giờ được focus là violation.
- Focus visibility: snapshot computed style của element + descendants trước và sau khi keyboard-focus (các property outline/box-shadow/border/background/color/stroke/fill); focus không đổi bất kỳ property nào là violation — bắt được cả trường hợp `outline: none`.
- Heading structure: đếm h1 và kiểm tra heading level không nhảy; artifact type trong `REQUIRE_H1_ARTIFACT_TYPES` (report, design-tokens) bắt buộc có đúng một h1; codebase-map chỉ nhận advisory vì là graph view tương tác.
- ARIA misuse: unknown role, role cần accessible name mà không có, positive tabindex, `aria-labelledby`/`aria-describedby` trỏ id không tồn tại, `aria-hidden` chứa nội dung focusable, element `cursor: pointer` không có role/semantics (clickable div), image thiếu accessible name.
- Contrast: WCAG AA 4.5:1 cho text thường, 3:1 cho large text; tính bằng relative luminance từ computed color; background resolve bằng cách composite các lớp `backgroundColor` trong suốt lên nhau, có xử lý riêng cho SVG `<text>` (lấy `fill` và rect của ancestor `g`).

## Integration test

`tests/visual-regression.test.ts` build fixture thật qua CLI (`tsx index.ts build ...`) rồi spawn harness bằng `process.execPath`. Lý do phải spawn: tsconfig không bật `allowJs` nên test TypeScript không import trực tiếp được file `.mjs`; đồng thời spawn đảm bảo chạy đúng entry point như người dùng.

- Golden mặc định là 3 cặp artifact/fixture: `report-fixture`, `codebase-map-fixture` (inline fixture, không dùng live nx-graph), `design-tokens-fixture` (build từ ui-foundation tokens).
- Khi thiếu browser: mặc định fail với hướng dẫn cài (`pnpm exec playwright install chromium`); đặt `VA_VISUAL_HARNESS_ALLOW_NO_BROWSER=1` thì skip có lý do rõ ràng.
- Khi thiếu `libs/foundation/ui-foundation/src/styles/tokens.css` thì riêng các test design-tokens skip kèm message.
- Test negative cố tình mutate bản build (inject style/script) để xác nhận từng check thật sự bắt lỗi chứ không pass rỗng.

## Extension recipe

Khi thêm artifact type HTML mới:

1. Tạo fixture nguồn trong `tests/.fixtures/` và build thử: `pnpm exec tsx tools/cli/visual-artifacts/index.ts build tests/.fixtures/<name>.source.fixture --out /tmp/<name>.html`.
2. Chụp golden mới: `node tools/cli/visual-artifacts/scripts/visual-regression.mjs screenshot /tmp/<name>.html --case <name>-fixture --update`. Golden và manifest được ghi vào `tests/.snapshots/`.
3. Nếu artifact là document-like (có nội dung đọc như trang báo cáo) thì thêm type vào `REQUIRE_H1_ARTIFACT_TYPES` trong harness; nếu là view tương tác thì để advisory.
4. Chạy `a11y` trên artifact, sửa các violation thật (không suppress), rồi thêm test case tương ứng trong `tests/visual-regression.test.ts`.
5. Commit golden PNG + manifest cùng fixture; golden chỉ tái tạo trên cùng platform/browser build — máy khác phải chạy `--update` và review diff trước khi commit.

## Known limitations

- Golden gắn với đúng browser build + platform; nâng Playwright/chromium phải regenerate và review ảnh.
- Không dùng axe hay engine a11y bên ngoài: coverage ở mức các rule liệt kê ở trên, không phải toàn bộ WCAG.
- Background resolution cho SVG text dựa trên heuristic (rect của `g` gần nhất); gradient/image background không được mô hình hóa.
- `fullPage: true` chụp toàn trang nhưng viewport-height mặc định 900 nên golden thường là above-the-fold; nội dung dưới fold không được so sánh trừ khi dùng `--full-page`.
