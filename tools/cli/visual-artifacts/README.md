# Visual Artifacts

Nền tảng tạo, quản lý, kiểm tra và trình diễn artifact trực quan cho Ecoma workspace: artifact là sản phẩm đầu ra có cấu trúc, có thể kiểm tra (validate) và quản lý phiên bản, phục vụ Domain Engineering, Software Engineering, Research, Security, Learning và Product Design.

## Goals

- Tạo artifact trực quan từ nguồn dữ liệu có cấu trúc, render ra định dạng standalone, validate trước khi phân phối.
- Kiến trúc mở rộng được theo artifact type và format mà không sửa core cho từng loại mới.
- CLI là giao diện thực thi và quản lý duy nhất; Agent Skill là giao diện điều phối AI, không chứa implementation riêng.

## Supported formats

- HTML standalone: định dạng chủ đạo (chi tiết xem `docs/architecture.md`).
- Code-based video: render MP4 (h264) từ một hyperframes project — xem `docs/design/video.md` cho video contract.
- Learning package (H5P/SCORM/xAPI): chỉ thiết kế boundary, không thuộc phạm vi phiên bản đầu tiên.

## Artifact types

- `codebase-map` — workspace/project graph, payload schema v2 (nodes, edges, boundaries, layout options). Renderer HTML.
- `report` — evidence-backed review report, payload schema v1 (findings, severity, status, confidence, evidence, sections). Renderer HTML. Build resolve evidence `file`/`artifact`/`commit` trên workspace root và hủy build khi evidence không tồn tại (DEC-0016). Authoring: `docs/design/report.md`.
- `design-tokens` — catalog HTML của design tokens thật từ `libs/foundation/ui-foundation`, payload schema v1 (motion, brand, themes light/dark, ma trận contrast WCAG 2.2). Sinh qua source adapter `ui-foundation`, không cần payload viết tay (DEC-0017). Authoring: `docs/design/design-tokens.md`.
- `video` — hyperframes video project, payload schema v1. Renderer MP4.

Loại trừ có chủ đích: Markdown/PDF làm artifact output, document/slide/video editor, LMS.

## CLI usage

CLI cung cấp bốn lệnh: `build`, `validate`, `inspect`, `list`, kèm hai flag `--help` (in usage) và `--version` (in `0.4.0`) trên mọi lệnh. Chạy từ workspace root qua tsx:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts <command> [args]
```

Bắt buộc chạy từ workspace root: tsx resolve các package `@workspace/*` qua `tsconfig.base.json` paths, không qua node_modules. Các path `source`/`out` được resolve theo cwd của tiến trình.

### build

```text
visual-artifacts build [<source>] [--source-type inline|nx-graph|ui-foundation|video-project] (--out <path>|--slug <name>) [--format html|mp4] [--json]
```

Đọc source theo `--source-type`, render theo artifact type và format, validate trước khi ghi. Output được ghi tại `--out`, kèm sidecar tại `<out>.va.json`. Khi validator báo error finding, không file nào được ghi. Nếu sidecar của lần build trước tồn tại, so `source_fingerprints` với lần này: source nào đổi sẽ được báo drift (`; drift: <sourceType>` trên dòng summary, `driftedSources` trong `--json`). Cờ:

- `--source-type inline|nx-graph|ui-foundation|video-project`: source adapter id, mặc định `inline`; giá trị khác sẽ bị từ chối (exit 2).
- `<source>`: path tới file JSON nguồn dạng Artifact Model wrapper, bắt buộc khi source type là `inline`; path tới thư mục hyperframes project, bắt buộc khi source type là `video-project`.
- `--source-type nx-graph` không nhận `<source>`: adapter chạy `pnpm exec nx graph` từ workspace root (cwd của tiến trình), nên chạy lệnh từ repo root để build đúng workspace.
- `--source-type ui-foundation` không nhận `<source>`: adapter đọc `libs/foundation/ui-foundation/src/styles/tokens.css` từ workspace root và sinh artifact `design-tokens`; file thiếu hoặc không đọc được → lỗi exit 2, không ghi file nào.
- `--out`: path file output; kết thúc bằng `.va.json` sẽ bị từ chối vì path đó dành cho sidecar.
- `--slug <name>`: thay cho `--out` — lưu artifact theo cấu trúc chuẩn `<artifacts-root>/<utc-timestamp>-<slug>/<slug>.<format>` (sidecar nằm cùng thư mục). `<artifacts-root>` mặc định `.visuals-artifacts` dưới cwd, override bằng env `VA_ARTIFACTS_DIR`; `<utc-timestamp>` dạng `YYYYMMDDTHHMMSSZ` (UTC); `<slug>` là kebab-case chữ thường (`[a-z0-9]+(-[a-z0-9]+)*`, sai → exit 2). Thư mục được cấp phát loại trừ (exclusive `mkdir`): nếu thư mục giây đã tồn tại, timestamp fallback `YYYYMMDDTHHMMSS.mmmZ` — hai build cùng slug trong cùng giây không ghi đè nhau (chi tiết DEC-0007); build fail (error findings hoặc lỗi publication) không để lại thư mục trống. `--out` và `--slug` không dùng cùng lúc (exit 2). Rebuild cùng slug tạo thư mục timestamped mới; drift được so với sidecar mới nhất của cùng slug trong các thư mục trước đó và báo như với `--out`.
- `--format`: format id, mặc định `html`; dùng `mp4` cho artifact type `video`.
- `--json`: in một JSON document duy nhất ra stdout thay vì dòng text + từng finding.

Ví dụ:

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build source.json --out map.html
```

```text
wrote map.html (0 errors, 0 warnings)
```

Ví dụ lưu theo cấu trúc chuẩn với `--slug` (tạo `.visuals-artifacts/<utc-timestamp>-workspace-map/workspace-map.html`):

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-graph --slug workspace-map
```

```text
wrote .visuals-artifacts/20261209T143205Z-workspace-map/workspace-map.html (0 errors, 0 warnings)
```

### Video build

Build một hyperframes project thành MP4 — `build` chạy `hyperframes info` và `hyperframes check` trên bản copy tạm của project (thư mục nguồn không bị thay đổi), rồi render qua `hyperframes render` và kiểm chứng MP4 đầu ra bằng ffprobe (duration chênh ≤ 0.1s, width/height/fps khớp descriptor, codec h264):

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type video-project tools/cli/visual-artifacts/tests/.fixtures/video-mini --out clip.mp4 --format mp4
```

```text
wrote clip.mp4 (0 errors, 0 warnings)
```

Yêu cầu runtime:

- `ffmpeg`/`ffprobe` static: có sẵn qua `pnpm install` (devDependencies `ffmpeg-static`, `ffprobe-static`), CLI tự trỏ `HYPERFRAMES_FFMPEG_PATH`/`HYPERFRAMES_FFPROBE_PATH` tới chúng cho mọi subprocess của engine.
- Render browser: chạy một lần `pnpm exec hyperframes browser ensure` để tải chrome-headless-shell vào cache (`~/.cache/hyperframes`). Nếu thư mục cache là shared và group-writable, chrome từ chối chạy — chmod lại `go-w` hoặc đặt `HYPERFRAMES_CACHE_DIR` trỏ tới thư mục riêng của user. Suite integration tự chạy `hyperframes browser ensure` trước khi render (idempotent, có cache), nên CI chỉ cần giữ cache đó tồn tại giữa các lần chạy nếu muốn tránh tải lại; không có network/cache ghi được thì suite fail với message hướng dẫn provisioning.
- Project nguồn cần đúng một root composition `[data-composition-id]` trong `index.html` (phần tử composition lồng nhau bên trong một composition khác không bị tính là root); 0 hoặc nhiều hơn một root composition sẽ bị báo `VA-VIDEO-SOURCE-MISSING`, composition fail engine check sẽ bị báo `VA-VIDEO-CHECK-FAILED` — cả hai đều là error findings, không file nào được ghi.
- Env override timeout: `VA_VIDEO_CHECK_TIMEOUT_MS` cho `hyperframes info` (mặc định 60000) và `hyperframes check` (mặc định 120000); `VA_VIDEO_RENDER_TIMEOUT_MS` cho `hyperframes render` (mặc định 300000). Giá trị là số mili-giây nguyên dương, không hợp lệ thì dùng mặc định.
- Môi trường subprocess: mọi tiến trình engine chỉ nhận biến môi trường trong allowlist đóng (PATH, HOME, TMPDIR, locale, display, proxy, CA, prefix `XDG_`/`LC_`/`HYPERFRAMES_` — chi tiết DEC-0008), nên secret của repository không rò vào subprocess trừ khi trùng tên allowlist.
- Cảnh báo external reference: file `.html` trong project tham chiếu URL http(s) hoặc protocol-relative sẽ được báo warning `VA-VIDEO-EXTERNAL-REF` — build vẫn chạy vì render browser có network; video phụ thuộc khả năng truy cập của tham chiếu đó. Không có network isolation và tool không tuyên bố nó.
- Cập nhật (Ctrl-C, SIGTERM): CLI kill các tiến trình engine còn chạy (SIGTERM cả process group, leo thang SIGKILL sau grace cho tiến trình nuốt SIGTERM), dọn temp dir rồi thoát với exit 130 (SIGINT) hoặc 143 (SIGTERM); publication bị ngắt giữa chừng để lại cặp nhất quán hoặc sidecar vắng mặt — không bao giờ cặp lệch trông giống hợp lệ (chi tiết DEC-0007).
- File nguồn đổi giữa chừng (size/mtime lệch trước/sau khi fingerprint) → error `VA-VIDEO-SOURCE-CHANGED`, build abort thay vì ghi fingerprint sai.

Metadata render (engine, version, format, fps, kích thước, duration, composition id) được ghi vào sidecar ở trường `render`, kèm `output_sha256` (hash bytes output) và được kiểm chứng lại ngay trong lần build. `validate` hỗ trợ MP4: chạy ffprobe độc lập đối chiếu sidecar `render` block, kiểm `output_sha256` — output hoặc sidecar bị thay sau build sẽ bị báo `VA-SIDECAR-HASH-MISMATCH` (exit 1).

Ví dụ với `--json`:

```json
{
  "written": true,
  "outputPath": "map.html",
  "sidecarPath": "map.html.va.json",
  "findings": [],
  "sourceFingerprints": { "inline": "sha256:…" },
  "driftedSources": []
}
```

### validate

Chạy lại output validator trên một file đã build. Format được chọn theo extension qua validator registry — hiện hỗ trợ `.html` và `.mp4`; extension khác (không có validator) → exit 2 với danh sách format được hỗ trợ. Kiểm tra gồm: format validator (html: CSP canonical + vị trí trong `<head>`, external refs, restricted sinks/elements, embedded metadata và payload; mp4: ffprobe container/codec/duration/kích thước/fps so với sidecar `render` block), ràng buộc `output_sha256` giữa sidecar và bytes output (`VA-SIDECAR-HASH-MISMATCH` khi thiếu hoặc lệch), tồn tại của sidecar (`VA-SIDECAR-MISSING`) và — chỉ với html — so khớp static metadata giữa embedded và sidecar trên các field `schema_version`, `artifact_type`, `generator`, `generator_version`, `payload_schema_version`. Cờ:

- `<output>`: path file output đã build, bắt buộc.
- `--json`: in một JSON document duy nhất ra stdout.

Mỗi finding in dạng `<path>: <severity> <code>: <message>`; không có finding thì stdout rỗng. Ví dụ với `--json`:

```json
{
  "valid": false,
  "outputPath": "map.html",
  "sidecarPath": "map.html.va.json",
  "findings": [
    {
      "code": "VA-HTML-CSP-MISMATCH",
      "severity": "error",
      "path": "meta[content]",
      "message": "Content-Security-Policy meta does not match the canonical CSP"
    }
  ]
}
```

### inspect

In metadata nhúng và tóm tắt sidecar của một output, không validate. Pretty JSON mặc định; `--json` in một dòng compact. Ví dụ:

```json
{
  "outputPath": "map.html",
  "metadata": {
    "schema_version": 1,
    "artifact_type": "codebase-map",
    "generator": "visual-artifacts",
    "generator_version": "0.4.0",
    "payload_schema_version": 2
  },
  "sidecar": {
    "path": "map.html.va.json",
    "state": "valid",
    "reason": null,
    "metadata": { "…": "sidecar JSON đầy đủ khi state = valid, ngược lại null" }
  }
}
```

Với output MP4, `metadata` luôn `null` (MP4 không nhúng metadata); tóm tắt sidecar vẫn đầy đủ, gồm trường `render`:

```json
{
  "outputPath": "clip.mp4",
  "metadata": null,
  "sidecar": {
    "path": "clip.mp4.va.json",
    "state": "valid",
    "reason": null,
    "metadata": {
      "…": "sidecar JSON đầy đủ, chứa render: { engine, engine_version, format_id, fps, width, height, duration_s, composition_id }"
    }
  }
}
```

### list

In registry hiện tại: artifact types (kèm payload schema version và authoring ref), formats và renderer pairs. `--json` in một dòng JSON compact. Hiện tại: types `codebase-map`, `report`, `design-tokens` và `video`, formats `html` và `mp4`, renderer pairs `(codebase-map, html)`, `(report, html)`, `(design-tokens, html)` và `(video, mp4)`.

### Exit codes

- `0`: thành công, không error finding.
- `1`: chạy xong nhưng có ít nhất một error finding (build, validate).
- `2`: usage error hoặc lỗi IO/source — thiếu argument/option, `--out` kết thúc `.va.json`, source không đọc được hoặc JSON hỏng, payload vi phạm schema, output file không đọc được, cặp artifact type/format không có renderer, `validate` trên extension không có validator, render video thất bại (thiếu browser/ffmpeg, exit khác 0, timeout), ffprobe không chạy được khi kiểm chứng MP4.

## Agent Skill usage

Skill `.agents/skills/visual-artifacts` điều phối agent qua CLI: trigger conditions, workflow bốn lệnh, preconditions (workspace root, browser ensure cho video), exit-code handling, hard rules (không hand-edit output/sidecar, không tuyên bố valid khi chưa chạy `validate`, artifact là untrusted content) và completion criteria. Nội dung xem `SKILL.md`; mirrors `.claude/`/`.opencode/` được sync bằng `devtools install`.

## Implementation status

Phase 2 (CLI foundation), Phase 3 (HTML artifact vertical slice) và Phase 4 (video artifact) đã hoàn thành theo `docs/architecture.md`, `docs/design/contracts.md` và `docs/design/video.md`: domain layer (registry, schema validation draft 2020-12, canonicalization + fingerprint, embedded JSON serializer, canonical CSP, sidecar atomic write, version guard), source adapters `inline`, `nx-graph` (enrich `description` từ `project.json` metadata) và `video-project`, HTML renderer codebase-map (elkjs layout, boundary regions, sublabel, edge label/variant, pan/zoom, hover highlights, details drawer, tìm kiếm, legend filter), video renderer MP4 (hyperframes render + ffmpeg/ffprobe static), HTML output validator, MP4 output validator (ffprobe container facts), và bốn lệnh CLI trên. Payload `codebase-map` là schema v2 (curated semantics: `boundaries`, `sublabel`/`tag`, edge `label`/`variant` — chi tiết trong `docs/design/contracts.md`, mục payload schema v2; payload v1 cũ vẫn build/validate được). Kiểm thử: unit colocated trong `src/` và integration trong `tests/`.

Increment hardening post-merge (generator `0.2.0`): cấp phát thư mục slug loại trừ + staged publication với `output_sha256` (DEC-0007), trust model video (env allowlist, process-group kill, temp cleanup, signal handling) + fingerprint nội dung source video (DEC-0008), validator MP4 độc lập ffprobe và `validate` hỗ trợ `.mp4`, HTML gate mở rộng (CSP placement, navigation/window.open sinks, CSS escape normalization, `base`/`portal`, speculationrules URL scan) — residual được công khai ở architecture.md.

Increment platform proof (generator `0.3.0`): artifact type `report` (payload schema v1) với evidence-backed finding, semantic gate file/commit/url/resolved, renderer HTML standalone có filter/search/empty state (DEC-0010); shared standalone HTML document shell dùng chung cho hai renderer, hỗ trợ `<html lang>` từ payload report (DEC-0011); codebase-map runtime sửa pointer-capture chặn click và rò trạng thái pan khi thả ngoài viewport, thêm zoom/fit bằng button, focus management cho drawer, role/aria-label, live region và contrast AA cho node fill lẫn boundary label (DEC-0012). Kiểm chứng bằng Chromium thật trên output `file://` qua `scripts/browser-probe.mjs`: 28/28 check (click, keyboard, Escape, zoom/fit, search, responsive 390px, không page error, không request ngoài); chi tiết trong `docs/review/`.

Increment validation gate + design tokens (generator `0.4.0`, chưa release): content-check extension point trên `ArtifactTypeEntry` (DEC-0016) — build chạy check sau schema validation, trước render; report type đăng ký check `evidence-resolution` resolve `file`/`artifact`/`commit` evidence trên workspace root, error finding hủy build không ghi file nào, symlink resolve ra ngoài workspace root bị coi như file không tồn tại. Artifact type `design-tokens` + source adapter `ui-foundation` (DEC-0017): catalog HTML sinh tự động từ `libs/foundation/ui-foundation/src/styles/tokens.css`, digest sha256 của tokens file, ratio contrast tính bằng `parseCssColor`/`contrastRatio` của `@workspace/ui-foundation`, brand tokens nằm ngoài ma trận (product identity, chưa verify accessibility).

## Current limits

- Bốn artifact type: `codebase-map` (payload schema v2), `report` (payload schema v1), `design-tokens` (payload schema v1) và `video` (payload schema v1); hai format: `html` và `mp4`.
- `design-tokens` chỉ parse đúng ba selector block top-level đã biết của `tokens.css` (token block trong at-rule, token trùng tên và màu có alpha đều bị từ chối khi build); token ở file khác (theme.css, product override) không vào payload; component variants chưa vào catalog (DEC-0015 vẫn defer nửa component).
- `validate` route theo extension (`.html`, `.mp4`); chưa có cờ chọn format.
- Determinism video cùng máy; cross-machine (`--docker` pin) là follow-up.
- HTML: không có runtime isolation — static validation + CSP là toàn bộ gate; navigation exfiltration và mXSS là residual risk được công khai (architecture.md Security model). Mở artifact trong browser profile cách ly.
- Video: engine subprocess không có network isolation (browser render có network như tiến trình thường); trust model khai báo ở DEC-0008.
- Sidecar schema cho phép `output_sha256` vắng mặt (không breaking với sidecar cũ) — sidecar thiếu field sẽ fail `validate` với `VA-SIDECAR-HASH-MISMATCH`; build từ version 0.2.0 luôn ghi field này.
