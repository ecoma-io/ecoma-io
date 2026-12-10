# Learning Video and Extended Motion — Capability and Limits

## Purpose and scope

Tài liệu này chốt ranh giới năng lực của pipeline `video-project` hiện có cho hai hướng mở rộng được yêu cầu: **learning video** (video hướng dẫn có narration, caption, cấu trúc scene) và **extended motion** (chuyển cảnh, choreography phức tạp). Mọi claim dưới đây đã đối chiếu trực tiếp với package `hyperframes` pinned (`hyperframes@0.10.25`, `dist/skills/hyperframes/references/`, `dist/docs/data-attributes.md`, `dist/chunk-*.js`) — không có feature nào được tuyên bố chỉ trên tài liệu marketing.

Kết luận chính: pipeline hiện có **đã đủ** để author learning video qua các cơ chế engine thật; những gì thiếu là năng lực của engine chứ không phải của CLI, và CLI không được tự chế attribute/flag thay thế.

## What the engine supports today (verified)

| Năng lực                  | Cơ chế engine thật                                                                                                                                                                     | Nguồn đã đối chiếu                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Cấu trúc scene/chương mục | Sub-composition qua `data-composition-src` trên element trong composition root                                                                                                         | `dist/docs/compositions.md`, `chunk-Y4LBINVU.js`                      |
| Caption/karaoke narration | Một sub-composition host `data-track-kind="captions"` chứa các caption group; mỗi group mở/đóng theo timing của lời nói                                                                | `dist/skills/hyperframes/references/captions.md`, `chunk-UVAT2PYM.js` |
| Transcript từ speech      | `hyperframes transcribe` (whisper) trả word-level timing; `--to srt`/`--to vtt` ghi sidecar (sidecar file, không phải burn-in)                                                         | `references/captions.md`                                              |
| Audio timing và mix       | `data-media-start` (trim offset, giây), `data-volume`, `data-fade-in`/`data-fade-out`, `data-automation` volume lane cho ducking                                                       | `dist/docs/data-attributes.md`                                        |
| Storyboard/planning       | `references/storyboard.md` — planning scene bằng composition, không có khái niệm "chapter marker" riêng                                                                                | `references/storyboard.md`                                            |
| Render pipeline của CLI   | build → `info --json` descriptor → `check` → `render --no-best-effort --no-browser-gpu` → ffprobe validate; mọi thứ trên dùng `docs/design/video.md` hiện hành, không cần sửa contract | `docs/design/video.md`                                                |

Về mặt CLI, learning video là một hyperframes project bình thường: adapter `video-project`, renderer `(video, mp4)`, validator ffprobe, sidecar `render` block — toàn bộ đã implement và đã review ở Phase 4. **Slice này không thêm code.**

## What the engine does NOT support (do not fabricate)

Những năng lực sau KHÔNG có trong engine ở version pinned; tự chế attribute/flag tương đương sẽ tạo payload/CLI không tương thích với engine và là functionality bị bịa ra:

- **Declarative transition attribute** (kiểu `data-transition="fade"`): không tồn tại — `references/format.md` và `references/storyboard.md` không nhắc; transition phải author bằng animation/timeline của composition (hoặc cắt giữa hai sub-composition).
- **Burn-in subtitle từ VTT/SRT**: engine render những gì DOM hiển thị; caption là HTML group do author dựng. File `.srt`/`.vtt` chỉ là sidecar do `transcribe` xuất, không phải đầu vào render.
- **Chapter markers / deck metadata**: không có khái niệm chapter trong payload descriptor (`info --json` không expose); navigation trong video output (MP4) cũng không phải mục tiêu của format.
- **Cross-machine determinism / seed**: không có `--seed`/`--repro`; byte-identity vẫn scoped cùng máy như `docs/design/video.md` đã công khai.

## Extended motion — workspace authoring rules

Motion tokens đã có ở `libs/foundation/ui-foundation` (`--ecoma-duration-*`, `--ecoma-ease-*`, `--ecoma-delay-*`, quy tắc choreography trong skill `ui-ux/motion.md`). Khi author learning video cho product Ecoma:

- Timing/easing trong composition phải lấy từ motion tokens, không hardcode ms/easing ngoài contract (trừ khi giả lập sample data).
- Enter-only vs enter+exit, `motion-safe:` gating, reduced-motion không mất state feedback — áp dụng đúng skill motion; trong video render, reduced motion không tự động áp dụng (render là một viewport cố định), author phải quyết định chủ đích.
- Caption group tuân theo hướng dẫn engine (`references/captions.md`): 2–6 từ mỗi group theo nhịp lời nói, hard kill sau exit bằng `tl.set`, fit text qua `window.__hyperframes.fitTextFontSize`, safe-area portrait 9:16.

## CLI contract impact

Không có. `build --source-type video-project`, `validate`, `inspect`, finding codes và trust model giữ nguyên như `docs/design/video.md`. Authoring guidance cho learning video sống ở tài liệu này và skill `visual-artifacts`, không thêm flag mới.

## Revisit conditions

Xem lại quyết định defer khi có ít nhất một điều kiện thật:

1. Một learning video thật cần transition nhất quán giữa nhiều scene và author thủ công trở thành chi phí lặp lại có đo được — khi đó đề xuất wrapper/scaffold sinh timeline transition, không phải attribute mới trong payload descriptor.
2. Engine pinned thêm feature chapter/transition khai báo — khi đó map trực tiếp, có test đối chiếu `info --json`.
3. Nhu cầu burn-in subtitle thật (ví dụ platform đích không render caption HTML) — khi đó đánh giá render caption ra overlay track qua engine thay vì tự decode VTT.
