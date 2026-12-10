# DEC-0008: Video execution trust model and content-based source fingerprint

Status: Accepted (post-merge hardening 2026-12-10, plan adversarial review: APPROVE WITH FIXES)

## Context

Video build chạy subprocess `hyperframes` (node + chrome-headless-shell + ffmpeg) trên một bản copy tạm của project nguồn. Recon (Agent C – Video) xác định: mọi subprocess kế thừa toàn bộ `process.env` (kèm credentials trong CI) trong khi binary hyperframes đóng gói module cloud/oauth/upload/telemetry; timeout chỉ SIGTERM một lần vào direct child (child bắt SIGTERM → treo vĩnh viễn; chrome/ffmpeg mồ côi); không có signal handler nên Ctrl-C rò rỉ temp dir; output buffer mặc định 1MiB thoát ra như unhandled `ProcessError` ngoài exit contract; và fingerprint nguồn chỉ dựa metadata (name/dimensions/duration/fps/composition-id) — sửa nội dung scene/CSS/asset không đổi fingerprint nên drift detection mislead.

## Decision

- **Env allowlist**: mọi engine subprocess (info/check/render) và ffprobe chạy với env được lọc allowlist: `PATH`, `HOME`, `TMPDIR`, `LANG`, `TZ`, display/dbus, CA/proxy vars, `XDG_*`, `LC_*`, `SYSTEMROOT`/`WINDIR`/`COMSPEC`/`PATHEXT` (Windows), `HYPERFRAMES_*` (FFMPEG_PATH/FFPROBE_PATH/CACHE_DIR). Mọi biến khác — trong đó có credentials CI — không vào process tree của engine. Đây là trust decision có chủ đích, không phải sandbox.
- **Process-group kill**: `run()` của `@workspace/process` nhận option additive `processGroup` (spawn detached, child tự làm group leader) và `killGraceMs`; timeout gửi SIGTERM vào cả nhóm (negative pid) rồi SIGKILL escalation. Child bắt SIGTERM không còn treo build; chrome/ffmpeg không bị mồ côi. Option không set → hành vi giữ nguyên.
- **Cancellation**: các temp dir và child đang chạy được đăng ký trong registry; CLI entry xử lý SIGINT/SIGTERM bằng cách kill nhóm process đang chạy rồi xoá temp dir trước khi exit theo signal mặc định. SIGKILL không thể xử lý — rò rỉ temp trên SIGKILL là giới hạn được công bố.
- **Output caps**: `maxBufferBytes` tường minh cho info/check (4MiB) và render (16MiB), ffprobe `maxBuffer` 16MiB; overflow trở thành `ArtifactError` (exit 2) thay vì unhandled rejection.
- **Network**: build video có network (compose source được phép kéo CDN theo DEC-0002). CLI không tuyên bố isolation mạng; cảnh báo tĩnh `VA-VIDEO-EXTERNAL-REF` (warning) báo khi project nguồn tham chiếu tài nguyên http(s) — informational, không phải gate.
- **Fingerprint nội dung**: fingerprint = sha256 của canonical JSON gồm descriptor (đÃ loại `sourceDir` để cùng nội dung ở đường khác cho cùng fingerprint) cộng manifest file: walk trên **bản temp copy** (chạy sau khi copy — fingerprint mô tả đúng bytes đã vào pipeline của adapter; thư mục `.hyperframes/` nơi engine ghi bị loại everywhere nên write của engine không đổi fingerprint), gồm dotfile, symlink không được follow (hash chuỗi link target, không đọc nội dung đích — không thể đọc ra ngoài root), path chuẩn hoá NFC + separator (`sep` → `/`) + case-preserving, hash nội dung file theo chunk 1MiB, danh sách sort theo path. File đổi size/mtime giữa pre/post stat → error finding `VA-VIDEO-SOURCE-CHANGED`, build không ghi gì.
- **Renderer resolve** `descriptor.sourceDir` theo `RenderContext.workspaceRoot` (trước đây là `process.cwd()` — hai giá trị chỉ trùng vì CLI set như vậy; library caller với workspaceRoot khác từng render nhầm thư mục).

## Alternatives

- Network isolation thật (network namespace, container): heavyweight, platform-specific, không verify được trong mọi môi trường CI — vi phạm nguyên tắc không thêm sandbox nặng khi chưa có by-proof; được để làm follow-up nếu nhu cầu thực xuất hiện. Tuyên bố "isolated rendering mode" mà không enforce là điều task cấm.
- Env scrub denylist (`GIT_*` kiểu gitEnv): denylist luôn thiếu; allowlist là chuẩn đúng cho trust boundary này.
- Fingerprint từ thư mục nguồn gốc: walk trước copy mở cửa sổ TOCTOU giữa walk và copy — fingerprint có thể mô tả nội dung khác với bytes đã được copy vào pipeline; walk trên temp copy gắn fingerprint vào bytes đó và write của engine không ảnh hưởng vì `.hyperframes/` bị loại everywhere.
- Node module như `tree-kill`: thêm dependency cho ~20 dòng; group-kill tự viết trong `@workspace/process` có test riêng.

## Consequences

- Credentials CI không còn chảy vào chrome/ffmpeg; nếu rendering trên máy nào cần biến ngoài allowlist, biến đó phải được thêm tường minh vào danh sách (thay đổi có review, không phải reset im lặng).
- Timeout thực sự có hiệu lực với child lì lợn; Ctrl-C dọn temp và không để orphan chrome.
- Drift detection cho video giờ phản ánh nội dung thật: đổi scene/CSS/asset → fingerprint đổi → drift báo đúng; move project sang đường khác (không đổi nội dung) không báo drift giả.
- Trust model được công bố: engine binary (pinned) + compose source (được phép network) nằm trong trusted set; artifact MP4 đầu ra vẫn là untrusted content như HTML.
