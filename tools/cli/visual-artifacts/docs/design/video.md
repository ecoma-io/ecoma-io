# Video artifact contract (Phase 4)

Normative cho Phase 4. Bổ sung vào `contracts.md` (mọi quy tắc chung vẫn áp dụng: exit contract, channel contract, sidecar ownership, atomic write, canonical serialization). Video khác HTML ở chỗ: output là binary, KHÔNG nhúng được JSON metadata vào output — metadata chỉ sống ở sidecar; validation nguồn và output dùng engine và ffprobe. Đã qua adversarial review design (APPROVE WITH FIXES — fixes V-1–V-11 áp dụng).

## SourceRef extension

```ts
type SourceRef =
  | { kind: 'inline'; path: string }
  | { kind: 'nx-graph' }
  | { kind: 'video-project'; path: string };
```

- `video-project`: `<source>` (positional của `build`) là path tới **composition project directory** theo HyperFrames conventions — bắt buộc chứa `index.html` có đúng MỘT root element `[data-composition-id]`; thiếu hoặc nhiều hơn một → error finding `VA-VIDEO-SOURCE-MISSING`.
- **Artifact Model wrapper (V-3):** file wrapper KHÔNG áp dụng cho _source_ (source là directory, không phải JSON), nhưng **adapter output vẫn phải là wrapper** `{schema_version, artifact_type: 'video', payload: <descriptor>}` — y hệt nx-graph adapter; `build()` parse wrapper trước khi vào payload schema.
- `typeId` của video artifact là giá trị cấu hình cố định `video`.

## Payload schema (video descriptor, payload_schema_version 1)

Adapter đọc project và emit payload — dữ liệu mô tả, không phải nội dung video:

```json
{
  "title": "Ecoma onboarding tour",
  "compositionId": "main",
  "duration_s": 10,
  "width": 1920,
  "height": 1080,
  "fps": 30,
  "sourceDir": "videos/onboarding"
}
```

- `duration_s`, `width`, `height`, `fps` bắt buộc (`duration_s` > 0, kích thước > 0, `fps` > 0); `title`, `compositionId` bắt buộc non-empty. `sourceDir` là path tương đối: **dùng thật khi render** (I-6) — adapter resolve `ref.path` so với `context.workspaceRoot` và emit `sourceDir` relative với workspaceRoot; renderer resolve project dir qua `descriptor.sourceDir` so với `RenderContext.workspaceRoot` — field bắt buộc của RenderContext (contracts.md), do lệnh `build` set bằng `process.cwd()` và truyền qua `build()` (yêu cầu chạy từ workspace root đã document) — coupling được khai báo, không implicit.
- **Nguồn giá trị (V-5):** descriptor lấy từ `hyperframes info --json` chạy trên project (binary pinned; bỏ qua field `_meta.*` của output info) — KHÔNG regex-parse HTML (tránh lệch với model của engine: meta.json, nested compositions qua `data-composition-src`). `compositionId` lấy từ attribute `data-composition-id` của root composition element trong `index.html` — engine `info` không expose composition id (I-7); element chỉ tính là root nếu không có ancestor `[data-composition-id]` khác (inline-nested composition không phải second root). `fps`: `info` không có — parse `data-fps` của root composition element, fallback 30 (fallback được document của render). `title` = project name từ info. Trường nào vẫn thiếu và không suy ra được → finding `VA-VIDEO-SOURCE-MISSING`.
- `width`/`height`/`duration_s` trong payload là **mô tả** (render đọc kích thước từ composition; đối chiếu thật xảy ra ở ffprobe validation, không phải ở render flags). Ajv schema draft 2020-12, additionalProperties false.

## Adapter: video-project

- **Findings channel (V-2):** `AdapterOutput` mở rộng optional `findings?: Finding[]` (sửa contracts.md) — adapter là nguồn findings cho lỗi nội dung; `build()` merge findings của adapter vào tổng findings và dừng trước khi render nếu có error finding (không ghi file).
- Cơ chế: sao chép toàn bộ project dir sang temp dir của CLI (V-6 — cách ly source khỏi ghi đè của engine; fixture test cũng copy mỗi lần chạy). Trong temp dir:
  1. `hyperframes info --json` → descriptor (binary từ node_modules, cwd = temp project, timeout 60s, env `VA_VIDEO_CHECK_TIMEOUT_MS` override parseInt > 0). Exit ≠ 0 / spawn / timeout → finding `VA-VIDEO-SOURCE-MISSING` với message rút gọn stderr.
  2. `hyperframes check --no-cache --no-browser-gpu` (timeout 120s, cwd = temp project). Exit ≠ 0 → error finding `VA-VIDEO-CHECK-FAILED` (message chứa stderr rút gọn). Composition hỏng là **nội dung không hợp lệ → finding**, không phải IO error (đây là amendment có chủ đích so với F7 của nx-graph, nơi subprocess failure = IO).
  3. Check pass + descriptor hợp lệ → fingerprint nội dung được walk trên **temp copy** (không phải thư mục nguồn): fingerprint mô tả đúng bytes mà adapter đưa vào pipeline, không còn cửa sổ TOCTOU giữa walk và copy (`.hyperframes/` nơi engine ghi bị loại trừ; bước render copy một lần nữa từ thư mục nguồn — nguồn đổi giữa hai bước là residual hẹp được công khai); file đổi/không đọc được trong lúc walk → error finding `VA-VIDEO-SOURCE-CHANGED`. External-ref scan html chạy trên cùng copy (file `.html` symlinked được đi theo để scan).
  4. Emit wrapper payload + content fingerprint; findings là tổng các finding trên.
- Lỗi hạ tầng khi đọc/copy project (path không tồn tại, không đọc được) → `ArtifactError` exit 2 như mọi IO error.
- **Engine binary resolution (I-11):** binary resolve từ node_modules (package pinned exact); env `VA_HYPERFRAMES_BIN` override cho test seams (fake binary) — bypasses version pin, chỉ dùng trong test; `engine_version` trong sidecar vẫn ghi version của package pinned. Timeout: `VA_VIDEO_CHECK_TIMEOUT_MS` (parseInt > 0) chi phối cả `info` (default 60s) và `check` (default 120s).

## Renderer: (video, mp4)

- `renderer.render(payload, context)`:
  1. Sao chép project dir → temp dir mới (V-6: engine ghi `.hyperframes/*` vào project dir khi render — không tránh được bằng flag).
  2. Spawn `hyperframes render --fps <payload.fps> --no-best-effort --no-browser-gpu -o <temp>/artifact.mp4` (V-4: KHÔNG có flag width/height — kích thước do engine đọc từ composition; V-8: `--no-best-effort` chặn output degradation âm thầm; V-9: pin GPU probe; `-o` ghi đè tên timestamped mặc định; không dùng `renders/` của project).
  3. Spawn env: **allowlist đóng** (DEC-0008) — subprocess chỉ nhận env trong allowlist (PATH, HOME, TMPDIR, locale, display, proxy, CA variables, Windows system roots + prefixes `XDG_`/`LC_`/`HYPERFRAMES_`), cộng `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH` khi repo có `ffmpeg-static`/`ffprobe-static` trong node_modules (resolve path package); repository secrets không truyền trừ khi trùng tên allowlist; `HYPERFRAMES_CACHE_DIR` đi qua prefix allowlist và không bị CLI ghi đè.
  4. Chrome/headless-shell thiếu, FFmpeg thiếu, render exit ≠ 0, timeout (default 300s, env `VA_VIDEO_RENDER_TIMEOUT_MS` override parseInt > 0) → `ArtifactError` exit 2 (V-2: render failure là hạ tầng, không phải finding — message chứa hint tương ứng: `browser ensure` / env paths / stderr rút gọn). Render timeout kill **cả process group** của engine (SIGTERM → SIGKILL sau grace) — descendants không tồn dư (DEC-0008).
  5. Render thành công → đọc bytes từ temp file, xóa temp; trả `RenderedOutput { formatId: 'mp4', bytes, sidecarPatch }`. stdout/stderr capture của engine capped (`maxBuffer` per bước — render 16 MiB, info/check 4 MiB); output file đọc full (không cap).
- **Argv safety:** mọi engine invocation qua argv array (`execFile`/`spawn` không shell) — giá trị từ descriptor/source ref không bao giờ được nội suy vào shell string (DEC-0008).
- `sidecarPatch` (nested key `render`):

```json
{
  "render": {
    "engine": "hyperframes",
    "engine_version": "0.10.25",
    "format_id": "mp4",
    "fps": 30,
    "width": 1920,
    "height": 1080,
    "duration_s": 10,
    "composition_id": "main"
  }
}
```

- **Sidecar schema (V-7):** `SIDECAR_SCHEMA` thêm property `render` — object bắt buộc 8 keys trên, `additionalProperties: false` bên trong, property là OPTIONAL ở root → không breaking, không bump `schema_version`; sidecar cũ không có `render` vẫn validate.
- Render args deterministic: flags cố định, `-o` path cố định trong temp, KHÔNG timestamp. Byte-identity scope như DEC-0003: cùng source + cùng generator version + cùng engine version trên cùng máy.
- `typeId = 'video'`, `formatId = 'mp4'`. Format khác (webm/gif) là renderer pair mới — không đổi CLI contract.

## Output validator: (mp4)

`OutputValidator` cho `mp4` KHÔNG có embedded metadata; chạy trong `build()` TRƯỚC khi sidecar được ghi → mọi đối chiếu dùng dữ liệu in-memory (V-1):

1. **ffprobe container facts**: ffprobe bytes (binary cùng quy tắc resolve với renderer; spawn với env allowlist, timeout 60s, cap output); so với `renderedOutput.sidecarPatch.render` (expected): `duration` sai lệch > 0.1s, `width`/`height`/`fps` không khớp, codec không phải h264 → error finding `VA-VIDEO-OUTPUT-INVALID` (message nêu expected vs actual). Bytes không probe được → cùng code. Codec `h264` là điều kiện tường minh của format contract (renderer encode libx264) — format khác codec chỉ bị từ chối theo điều kiện contract này.
2. **Không có kiểm sidecar-on-disk trong build-time validator (V-1):** sidecar được ghi từ chính dữ liệu đã đối chiếu ở lớp 1 (F10 bảo vệ keys); mã `VA-SIDECAR-*` chỉ xuất hiện ở `inspect` (state invalid) hoặc ở `validate`.
3. **`validate` hỗ trợ mp4 (hardening 2026-12-10):** `validate` route theo extension qua validator registry (contracts.md CLI contract) — `.mp4` chạy ffprobe độc lập với chính engine đã render: duration/dimensions/fps/codec so với sidecar `render` block, cộng sidecar checks chung (`VA-SIDECAR-MISSING`/`INVALID`/`HASH-MISMATCH`). File mp4 hoặc sidecar bị thay sau build → `validate` bắt được (`VA-SIDECAR-HASH-MISMATCH`).

## New finding codes (catalog addition)

`VA-VIDEO-SOURCE-MISSING`, `VA-VIDEO-CHECK-FAILED`, `VA-VIDEO-OUTPUT-INVALID`. `VA-VIDEO-RENDER-FAILED` BỊ BỎ (V-2): render failure là hạ tầng → `ArtifactError` exit 2, không phải finding. (VA-SIDECAR-* dùng lại nghĩa hiện có.) Bổ sung hardening (DEC-0008): `VA-VIDEO-SOURCE-CHANGED` (error — source project đổi size/mtime hoặc không đọc được trong lúc fingerprint; build abort), `VA-VIDEO-EXTERNAL-REF` (**warning** — file html trong project copy tham chiếu URL http(s)/protocol-relative; build vẫn ghi vì render network-enabled: render phụ thuộc khả năng truy cập của tham chiếu đó).

## Execution trust model (DEC-0008)

- **Nền tảng trust:** hyperframes engine + render browser là tooling cục bộ đáng tin cậy về nguồn (pinned exact versions trong package.json); trust assumption được khai báo, không chứng minh.
- **Env:** mọi subprocess engine chạy với env allowlist đóng (DEC-0008; catalog biến ở architecture.md Security model video) — repository secrets không rò vào subprocess trùng tên allowlist.
- **Process lifecycle:** engine chạy trong process group riêng; timeout mỗi bước (`VA_VIDEO_CHECK_TIMEOUT_MS` cho info/check, `VA_VIDEO_RENDER_TIMEOUT_MS` cho render, 60s cho ffprobe trong validator); timeout kill cả group SIGTERM → SIGKILL sau grace. CLI nhận SIGINT/SIGTERM → kill children đã đăng ký trước khi thoát (exit 130/143).
- **Temp hygiene:** mọi temp dir của video pipeline được đăng ký và xóa trên success, failure và cancellation; source project không bao giờ bị engine ghi (render trên copy).
- **Network:** render browser có network như tiến trình thường — không có network isolation và không ai claim nó; external refs trong project html được scan và cảnh báo (`VA-VIDEO-EXTERNAL-REF`).
- **Output integrity:** ffprobe validate độc lập với engine; sidecar `render` block + `output_sha256` binding (DEC-0007) bắt output/sidecar bị thay sau build; source fingerprint content-based walk trên bản copy đã render — fingerprint bám đúng bytes đi vào video.

## CLI contract (unchanged general syntax)

- `build <project-dir> --source-type video-project --out <path>.mp4 [--format mp4]`: `--out` vẫn reject `.va.json`; extension `--out` KHÔNG bị ép (ghi đúng path user truyền, sidecar vẫn `<out>.va.json`).
- `inspect` (V-11) trên mp4: `metadata: null` (không có embedded block) + sidecar summary chứa `render` block — shape này là chủ đích, không phải bug. `list` hiển thị type `video` + pair `(video, mp4)`.
- Runtime requirements (README): `pnpm install` đủ cho ffmpeg/ffprobe (npm packages) + chrome-headless-shell cần `hyperframes browser ensure` một lần (cache `~/.cache/hyperframes`, chmod go-w hoặc `HYPERFRAMES_CACHE_DIR` private); CI cache cả hai; source dir không bị engine ghi đè (CLI render trên temp copy).
- Dependencies (V-10): devDependencies của project, pin exact: `hyperframes@0.10.25`, `ffmpeg-static@5.2.0`, `ffprobe-static@3.1.0` (add vào root package.json theo house pattern single-importer).

## Tests (tiering per AGENTS.md)

- Unit: parse descriptor từ output `info --json` dạng **string** (V-10 — không disk I/O ở unit tier), fps fallback, sidecarPatch shape, arg construction cho subprocess (doubles, không chạy thật hyperframes/ffprobe).
- Integration (`tests/`): subprocess thật với fixture project mini (composition 1s, blank trong `tests/.fixtures/`), copy sang temp mỗi lần chạy (V-6): build end-to-end ra MP4 thật, ffprobe thật kiểm duration/size; invalid composition → `VA-VIDEO-CHECK-FAILED`; root composition 0/nhiều → `VA-VIDEO-SOURCE-MISSING`; render failure (fake binary) → exit 2 ArtifactError.
- Browser/E2E: không cần — video không có runtime browser của chúng ta.
- Determinism check (integration): hai lượt build cùng project → byte-identical (scope cùng máy).

## Residual and scope

- Determinism cross-machine (`--docker` pin) ngoài phạm vi v1 — document là follow-up; GPU probe đã pin `--no-browser-gpu` cho finding determinism (V-9), byte-identity integration test re-verify sau khi pin.
- Audio track, template registry, capture subcommand: không dùng trong v1.
- hyperframes v0.x API churn: pin exact + engine_version trong sidecar giúp audit.
