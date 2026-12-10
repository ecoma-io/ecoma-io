# Design Tokens Artifact Design

## Purpose and scope

`design-tokens` là artifact type thứ ba của Visual Artifacts: một trang catalog HTML của design tokens thật từ `libs/foundation/ui-foundation`, sinh tự động qua source adapter `ui-foundation` — không có payload viết tay, không có `<source>` positional (giống `nx-graph`). Adapter đọc `libs/foundation/ui-foundation/src/styles/tokens.css`, parse các block token và tính ma trận contrast WCAG 2.2 bằng toán màu public của `@workspace/ui-foundation` (`parseCssColor`, `contrastRatio`), nhờ vậy công thức contrast không bị nhân bản giữa story test và artifact.

Adapter này là bước "narrow" của DEC-0015: nó sinh phần **token** của catalog một cách machine-readable và có digest, nhưng chưa gồm component variants; phần đó vẫn defer cho đến khi có renderer thứ hai thật cần nó.

## Data flow

1. CLI `build --source-type ui-foundation --out tokens.html` không nhận `<source>` argument.
2. Adapter đọc `tokens.css` relative to workspace root; file thiếu hoặc không đọc được → `ArtifactError` (`cannot read ui-foundation tokens file …`), build thất bại mà không ghi file nào.
3. Parser (`src/domain/tokens-css.ts`, pure, không I/O) tách comment, quét block theo depth brace (nhận biết at-rule), map selector → bin: `:root` → motion, `:root,.light` → light (tách brand theo prefix `--ecoma-brand-`), `.dark` → dark. Selector lạ chứa `--ecoma-` là lỗi; block không phải token bị bỏ qua; token block nằm trong at-rule (ví dụ `@media`) bị từ chối fail-closed; một token tên trùng trong cùng bin — kể từ hai block khác nhau — là lỗi nêu cả hai selector.
4. Mỗi cặp token cùng theme được tính `contrastRatio` và làm tròn 2 chữ số thập phân.
5. Payload qua schema + semantic validation như mọi artifact, rồi render HTML standalone deterministic.

## Schema payload (version 1)

Top-level object, `additionalProperties: false`, tất cả field bắt buộc:

| Field      | Ý nghĩa                                                                      |
| ---------- | ---------------------------------------------------------------------------- |
| `title`    | Tiêu đề catalog, 1–200 ký tự                                                 |
| `source`   | Đường dẫn tokens file relative to workspace root                             |
| `digest`   | SHA-256 hex 64 ký tự của nội dung tokens file                                |
| `motion`   | Token timing/easing theme-independent, ít nhất một phần tử                   |
| `brand`    | Token brand (product identity), ít nhất một phần tử                          |
| `themes`   | Mảng theme `id: light \| dark`, mỗi theme ít nhất một token                  |
| `contrast` | Mảng entry `{theme, foreground, background, ratio}`, ratio trong khoảng 1–21 |

Token name bắt buộc khớp `^--ecoma-[a-z0-9-]+$`; value là string 1–200 ký tự. Mỗi mảng có `uniqueItems`. Semantic gate: entry `contrast` phải tham chiếu token **có tồn tại** trong theme tương ứng, và theme id không được lặp — một ratio trỏ vào token không có trong payload bị từ chối trước khi render.

## Renderer HTML

`design-tokens-html` dùng `renderStandaloneHtml` chung: DOCTYPE, canonical CSP, metadata JSON, payload JSON escaped, style/runtime inline, output deterministic. Trang gồm:

- Dòng `source` + `digest` ngay dưới `h1` — người đọc đối chiếu được tokens file.
- Brand tokens dạng swatch card.
- Motion tokens dạng bảng name/value (không swatch).
- Mỗi theme: bảng semantic tokens kèm cột swatch, rồi ma trận contrast tam giác trên (foreground × background) với nhãn tier `≥7 AAA · ≥4.5 AA · ≥3 AA large · <3 fail`.

Brand tokens **không** nằm trong ma trận contrast: chúng là product identity, chưa được verify accessibility cho đến khi một product re-point semantic token vào brand token và chứng minh các cặp kết quả (quy tắc governance của `libs/ui`). Legend cuối trang ghi rõ điều này.

## Determinism and trust boundary

- Adapter throw trên I/O failure; parser và renderer là pure functions đã test không I/O. Output chỉ phụ thuộc nội dung tokens file và render context.
- Hai dấu vết source trong sidecar là hai hash của hai dữ liệu khác nhau, đúng theo `contracts.md` (owner của contract drift): `digest` trong payload là sha256 của **bytes tokens file**; `source_fingerprints['ui-foundation']` là sha256 của payload canonicalized. Drift được **`build`** báo khi rebuild (so `source_fingerprints` với sidecar lần trước) — `validate` không re-run adapter và không tự phát hiện tokens file đã đổi; chạy lại `build` để làm mới catalog.
- Payload là output của adapter, không phải đầu vào tác giả; schema vẫn chặt vì artifact có thể được re-render từ payload inline, và renderer phải từ chối payload không hợp lệ thay vì tin!

## Authoring workflow

Không có payload để viết — workflow chỉ là build và kiểm tra:

1. `pnpm exec tsx src/index.ts build --source-type ui-foundation --out tokens.html --json` (hoặc qua binary đã build).
2. Build thất bại với `ArtifactError` → kiểm tra tokens file có tồn tại và đúng cấu trúc block (`:root` motion, `:root,.light` light+brand, `.dark` dark).
3. Dùng `validate` trên output và `inspect` để đọc sidecar (`source_fingerprints`, `output_sha256`).

## Limits and non-goals

- Chỉ parse đúng ba selector block đã biết; token định nghĩa ở file khác (theme.css, product override) không vào payload.
- Ma trận chỉ gồm màu **opaque**: token màu có alpha (ví dụ `oklch(0 0 0 / 40%)`) bị từ chối ngay khi build với `ArtifactError` nêu đúng tên token — thay vì crash từ thư viện contrast. Composite-over nền khác (scrim, overlay) chưa được mô hình hóa; foundation có `compositeOver` nhưng story ContrastMatrix dùng nó theo ngữ cảnh riêng.
- Component variants, typography scale và sound presets chưa vào catalog — phần "components" của DEC-0015 vẫn defer.
- Chỉ có format `html`; JSON export thêm khi có consumer thật.
