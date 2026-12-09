# Inspiration Research

Tổng hợp nghiên cứu 5 repository do user chỉ định làm nguồn cảm hứng. Round 1 (2026-12-09): đọc GitHub API/raw. Round 2 (2026-12-09, deep review đối kháng): 5 agent trích xuất đọc source qua shallow clone (read-only), sau đó 1 challenger độc lập verify claim bằng `file:line`, `gh api` và git history — 12/15 CONFIRMED, 3 PARTIALLY. Mục đích: rút bài học kiến trúc cho Visual Artifacts, không copy code.

## Archify (tt-a1i/archify) — largest and richest reference

- 106,460 stars, 31 releases, ~3,344 commits (2026-04-15 → 2026-12-09), peak ~40 commits/day (Sep–Oct). License MIT → Apache-2.0 tại v3.3.0.
- Skill + zero-dependency Node CLI: agent viết typed JSON IR → validate schema ajv (pre-compiled standalone) → renderer tính geometry → delivery có gate `validate → deliver → check → browser-check` → một file HTML self-contained kèm viewer; export PNG/WebM/MP4 tùy chọn.
- 13 artifact schemas (`common.schema.json` là shared $defs, không phải artifact type): 10 diagram types (architecture, workflow v1/v2, sequence, dataflow, lifecycle v3, erd, tree, class, timeline, waterfall) + explainer + pr-pack + story-choreography; `compare architecture` (delta) không có schema; code-analysis module có thêm 5 schema nội bộ.
- Lifecycle là state machine trên filesystem: exclusive `wx` lock cấp ownership + journal `.delivery-pending.json` ghi **trước** render + provenance sidecar (`receiptId`, sha256 của specification và artifact) + `recover-output.mjs` (guard inode+digest) + `--candidate-sha256` buộc run khớp exact candidate bytes; browser evidence bind vào bytes nên mỗi candidate đổi là một thư mục `review-<n>` mới.
- Lịch sử "đã từng là rất tốt" — verified: guided views + Story v2 (Story Shelf/Director Strip/Beat Navigator/Share-ready chapters, era v2.12–v2.16, ~2 tháng build) bị **REMOVED wholesale** trong v3.0.0 (commit `fca0dc2f`, 2026-09-25, −99,820 lines kể cả 10 test files); v3.3.0 ship story system **mới khác thiết kế** (scan/draft/attach → choreography → WebCodecs MP4/WebM 1080p60, không ffmpeg). ROADMAP gọi auto-layout dagre/elk là "a dead end" (`ROADMAP.md:104`) rồi v3.3.0 ship `layout.mode:"auto"` và thú nhận reversal (`:178`). Dọn dẹp không hết: `viewer/guided-views.js` (1,732 lines) orphan tại HEAD, `guidedViews` $defs còn trong schema.
- Nhận định pre/post-v3.0: bằng chứng nghiêng nhẹ về "healthy pruning" — removal đi kèm redesign bù đắp và lịch sử minh bạch, nhưng capability story bị trả giá hai lần. Bài học: prune features nhưng đừng chôn lại file chết.

## Floorplan (haydenschmitty/floorplan) — strongest reference

- 7,796 stars, 25 releases (0.1.0 → 0.11.0), 253 commits trong 2026-10-27 → 11-16 gồm hai burst (126 + 127), sau đó dormant ~3 tuần. Claude Code/Codex plugin, zero deps có tripwire test (`tests/supply-chain.test.mjs`).
- Pipeline: scanner (imports/endpoints/web requests/fingerprints, regex đa framework) → AI chỉ viết 3 file JSON → build validate per-field (kèm Levenshtein "did you mean", secret scrubbing, jargon warnings) → `index.html` self-contained + viewer.
- Two-tier fingerprints: `h` = sha1 cả file vs `sig` = hash của symbols + `METHOD /path` routes + docstring (`scan.mjs:99-100`) — edit cosmetic không trigger re-describe.
- `workflow.json` khai báo toàn bộ agent pipeline (`onlyChange` field-diff guard, `repeat` retries, `optional` + `restore` snapshots) → chạy unattended được, model-agnostic.
- Viewer (2,516 lines + `assets/ui/*`): drill-down + breadcrumbs, search palette, Ask bar (SSE → `claude -p`/`codex exec` read-only), health panel có dismiss persistence, screens lens (11 framework), recent work, export CSP `connect-src 'none'`, guided flows + tour, editor deep-links validate whitelist.

## Project-map (perweum/project-map) — closest to our vertical slice

- Python stdlib only; nguyên repo viết trong một ngày (15 commits, 2026-11-03, 1 star) nhưng 10 test methods chất lượng (version guard, save-security, redaction).
- `map.json` versioned; strict validate-then-render — invalid thì exit 1, không ghi gì, lỗi field-precise (node id + field + allowed set).
- Drift là file-**existence** only (không content hash): `--check` exit 1 cho CI, `--baseline` ghi `ignore` list, red badge trong viewer nhúng drift-at-render-time.
- Nested inner maps ≤4 levels; Arrange mode persist layout qua server: positions phải cover **đúng hết** node ids, `|x|,|y| ≤ 5000`, atomic `os.replace` + `.bak`, random token + Host/Origin allowlist (`board.py:246-293`).
- Viewer: pan/zoom/hover/trace BFS/details drawer/search/legend filter; live board 127.0.0.1 với secret redaction; trap: cố hardcode port 8765 trong artifact.

## CodeBoarding (mirror h1r9do/codeboarding @ 0.10.0; upstream CodeBoarding/CodeBoarding v0.14.3, 2,713 stars)

- LSP static analysis (pyright/tsls/gopls/jdtls/intelephense) → community clustering seeded → LLM chỉ đặt tên/nhóm cluster → mọi thứ khác được rebuild deterministic từ CFG.
- Validation layer tốt nhất trong 5 repo: weighted validators, best-of-3 attempts, fuzzy auto-correction (SequenceMatcher ≥ 0.75) trước khi đổ lỗi cho model (`agents/agent.py:247-331`).
- Trap verified: incremental diagram path là dead code — `generate_analysis_smart()` chạy full analysis (`diagram_generator.py:480-482`) trong khi flag `--incremental` và manifest v2 vẫn được quảng cáo; chỉ static-analysis cache là incremental thật.

## Understand-Anything — given URL is a stale fork

- `jaccas/understand-anything` là **fork đóng băng**: `fork: true`, created + pushed 2026-04-02, 1 star. Upstream thật: `Egonex-AI/Understand-Anything` (95,942 stars, v2.9.8 2026-11-15).
- Fork HEAD: core engine deterministic (433 tests: graph-builder, layer-detector, tour-generator, staleness) ship nhưng gần như unwired — pipeline runtime là LLM agent + regex scripts do agent tự viết; tree-sitter chỉ cấu hình cho TS/JS. Dashboard dùng `core/search` + `core/schema`; SKILL.md dùng `buildFingerprintStore`.
- Cơ chế đáng lấy: 4-tier LLM-JSON acceptance (sanitize → alias-normalize → autoFix → validate+drop với referential integrity); dual registry TS data + markdown prompt snippets cùng ids; fingerprints + quyết định SKIP/PARTIAL/FULL.
- README overstated: "see its code" không load source; "Semantic Search" chạy cùng Fuse.js engine với fuzzy, không có embedding producer.

## Synthesis — common patterns (updated after deep review)

1. Mechanical làm việc nặng, AI chỉ là authoring layer và bị validate cơ học trước khi tin (floorplan, archify, codeboarding cùng kiểu này).
2. JSON intermediate versioned là contract; validate strict, lỗi field-precise, schema_version policy additive-only.
3. Self-contained HTML dominant: data nhúng qua marker, không CDN, `file://` chạy được; CSP canonical hoặc per-block sha256.
4. Provenance + drift ở mọi mức; phổ fingerprint trải từ whole-file sha256 → structural sig → file-existence.
5. Registry per artifact type = schema + validator + renderer + fixture + authoring doc.
6. Transactional delivery + evidence binding vào exact bytes — archify là repo duy nhất làm trọn vẹn.

## Adoption verdicts for our foundation

Challenger đối kháng từng candidate theo ràng buộc foundation (determinism, no-LLM critical path, standalone HTML, security gate, least code):

| Candidate                                                       | Verdict                                                                                                                                     | Trigger                                                                                                        |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Structural sig drift + SKIP/PARTIAL/FULL (floorplan/ua)         | Reject — không có LLM để trả phí cosmetic churn; whole-file sha256 là receipt mạnh hơn                                                      | Drift trở thành blocking gate và cosmetic churn làm ngập nó                                                    |
| `--check` CI gate + ignore list (project-map)                   | Follow-up                                                                                                                                   | Có CI workflow thực sự consume `.va.json` và cần block merge theo staleness                                    |
| Viewer Arrange write-back (project-map)                         | Reject — phá byte-identity, tạo untrusted-input sink; nếu cần hand-tune thì dùng authored positions trong source JSON (mô hình archify)     | Không có cho write-back                                                                                        |
| Supply-chain tripwire test (floorplan)                          | Reject — trùng gates hiện có, fire vào mọi dep addition hợp lệ                                                                              | Bằng chứng dep lọt qua gates hiện có                                                                           |
| Multi-type registry expansion (archify)                         | Reject — capability đã có sẵn; carrying cost mỗi type lớn; chưa có consumer                                                                 | Một artifact type thứ hai với consumer được nêu tên                                                            |
| Delivery transaction lock/journal/recovery (archify)            | Reject — build là một lệnh ngắn, sidecar write đã atomic, 0 thực tế failure                                                                 | Demonstrated clobber hoặc concurrent builds thật (một exclusive lock là subset tối đa)                         |
| Automated real-browser CI gate (archify)                        | Follow-up — case against yếu (workspace đã có Playwright)                                                                                   | Consumer thật đầu tiên của codebase-map HTML hoặc layout regression lọt ra; bắt đầu bằng single-viewport smoke |
| Rich viewer: tour/deep links/code-on-click (archify/ua)         | Reject — code-on-click phình surface untrusted-JS (ua chứng minh feature này decay); deep links là candidate rẻ nhất nếu consumer xuất hiện | Consumer nêu tên một interaction còn thiếu                                                                     |
| WebCodecs MP4 thay hyperframes (archify)                        | Reject — encode tại view-time = non-deterministic, phụ thuộc platform, không ffprobe-verifiable tại build                                   | Không có — phải giữ build-time                                                                                 |
| AI-enhancement layer + weighted validators (codeboarding/ua)    | Reject — vi phạm ràng buộc no-LLM; stack đó tồn tại vì LLM output unreliable, input ajv-gated của ta đạt chất lượng đó miễn phí             | Owner platform xem lại ràng buộc no-LLM                                                                        |
| Health/lint lens làm artifact type mới (floorplan/codeboarding) | Follow-up                                                                                                                                   | Consumer yêu cầu findings artifact có thể navigate; thử fold vào codebase-map trước khi đăng ký type mới       |
