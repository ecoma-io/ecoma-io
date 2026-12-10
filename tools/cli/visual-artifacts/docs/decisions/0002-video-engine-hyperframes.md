# DEC-0002: Code-based video engine is HyperFrames

Status: Accepted (smoke test entry gate PASS — xem phần Smoke test)

## Context

Phase 4 cần một video engine theo mô hình code-based video. Tiêu chí bắt buộc: license company-use, headless CI rendering, determinism, programmatic API từ CLI của chúng ta, dependency footprint, maintenance. Nghiên cứu ngày 2026-12-09 (npm registry, GitHub API, docs chính thức) cho ba ứng viên.

## Decision

Chọn **HyperFrames** (heygen-com/hyperframes, Apache-2.0, v0.10.25): CLI-first (`npx hyperframes lint / check / render`, `--json`), determinism contract có tài liệu + `--docker` pin Chromium/fonts/FFmpeg, artifact source là HTML thuần + data attributes + GSAP (GSAP đã có trong root deps), zero install footprint trong artifact project, xuất MP4/MOV/WebM/GIF/PNG.

## Alternatives

- **Remotion 4.0.549**: API library tốt nhất, nhưng license hai tầng — for-profit >3 nhân sự bắt buộc mua Company License (v5 còn tính cả contractor) → rào cản pháp lý có điều kiện; bundled FFmpeg là GPLv2+.
- **Motion Canvas 3.17.2**: bị loại — không có headless rendering (open issue #415, render qua editor), npm đình trừ từ 2024-12, không có CLI package trên npm.

## Consequences

- HyperFrames v0.x → chấp nhận API churn, pin version trong root package.json.
- **Fallback trigger** (adversarial review F7): smoke test đầu Phase 4 phải verify pinned CLI — determinism contract và headless CI render trên Node 24 của repo; nếu determinism hoặc headless fail và không pin-able xung quanh, mở lại quyết định engine (fallback: đánh giá lại theo tiêu chí Phase 4, Remotion chỉ nếu license company-use được giải quyết).
- FFmpeg không có sẵn trên máy dev (repo không có) — HyperFrames CLI cảnh báo và có install route với cache; phải document runtime requirement và cache trong CI.
- Browser render qua Chrome for Testing (~209MB) — cache `PUPPETEER_CACHE_DIR` trong CI.
- "Video source là HTML" khớp định hướng HTML-first của toàn dự án: một artifact có thể có interactive HTML và video render từ cùng nguồn.

## Smoke test (entry gate, 2026-12-09, Node 24.20)

Kết quả: **PASS** — không mở lại quyết định engine.

- Pin exact `hyperframes@0.10.25` chạy được trên Node 24: `init` (scaffold blank), `check` (gate lint/runtime/layout/motion/contrast/craft/audio, 0 errors), `render` (MP4 10s, 29 KB, ~7s) đều thành công headless.
- **Determinism:** hai lượt render liên tiếp trên cùng máy cho file **byte-identical** (cmp). Contract cùng máy đạt; determinism cross-machine cần `--docker` pin — verify khi tích hợp thật ở Phase 4.
- **FFmpeg:** không có sẵn, không cần sudo — provision được qua npm package `ffmpeg-static@5.2.0` + `ffprobe-static@3.1.0`, trỏ vào bằng env `HYPERFRAMES_FFMPEG_PATH` / `HYPERFRAMES_FFPROBE_PATH` (đây là route cấu hình chính thức trong code, không phụ thuộc PATH). CI cache: node_modules thường.
- **Chrome for Testing:** `hyperframes browser ensure` tự cài chrome-headless-shell 158 vào `~/.cache/hyperframes`. Lưu ý CI: CLI từ chối cache dir group-writable (chmod `go-w` cho `~/.cache` hoặc đặt `HYPERFRAMES_CACHE_DIR` trỏ vào dir private, parents cũng phải private).
- Compose source pull GSAP từ CDN — external dep nằm ở **source** (được phép), không phải artifact output; video MP4 output không chứa executable content.
- Scaffold sinh npm scripts dạng `npx --yes hyperframes@0.10.25` — integration của chúng ta phải gọi binary pinned từ node_modules, không dùng scripts sinh sẵn.

## Addendum: execution trust model (hardening 2026-12-10)

Quyết định engine không đổi. Bổ sung mô hình thực thi (normative ở DEC-0008): mọi subprocess engine chạy với env allowlist đóng (không kế thừa env hệ thống — thay thế hành vi "giữ nguyên env" thời smoke test), process-group kill khi timeout/cancel, temp dirs registered, timeout override `VA_VIDEO_CHECK_TIMEOUT_MS`/`VA_VIDEO_RENDER_TIMEOUT_MS`. Network: render browser có network như tiến trình thường — `--docker` pin chưa áp dụng, không có network isolation; source pull GSAP từ CDN (ghi ở smoke test) là External ref ở source và vẫn được cảnh báo qua `VA-VIDEO-EXTERNAL-REF` khi xuất hiện trong file html của project.
