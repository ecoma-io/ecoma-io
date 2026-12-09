# Implementation Plan

Trạng thái các phase của dự án Visual Artifacts. Mỗi phase phải đạt toàn bộ acceptance criteria trước khi chuyển tiếp; Lead Agent là người phê duyệt chuyển phase sau khi có adversarial review độc lập.

## Phase 0 – Repository Reconnaissance

Status: **Approved** (Lead phê duyệt sau adversarial review verdict APPROVE WITH FIXES — fixes F1–F10 đã áp dụng vào docs)

Tasks:

- [x] Recon cấu trúc repository, Nx conventions, CLI patterns hiện có (Go: devtools, code-review, db-migrator; TS: language-policy), testing/lint/format pipeline → `docs/reconnaissance.md`.
- [x] Recon dependencies khả dụng liên quan → `docs/reconnaissance.md` (section Relevant dependencies).
- [x] Nghiên cứu tooling bên ngoài: video engine, graph layout, schema validation, standalone-HTML validation → `docs/decisions/0002..0005`.
- [x] Nghiên cứu 5 repo cảm hứng do user chỉ định → `docs/inspiration-research.md`.
- [x] Architecture proposal → `docs/architecture.md`.
- [x] Adversarial review (verdict APPROVE WITH FIXES); Lead đã resolve: F1 enforcement cơ chế (eslint scoped overrides + import test), F2 renderer registry keyed (typeId, formatId) → DEC-0006, F3 canonical CSP exact-match + sink list đầy đủ, F4 created_at sidecar-only + scope byte-identity + drift chỉ so source fingerprint, F5 mechanism `nx graph --file` + fingerprint sha256 canonicalized output, F6 video validation semantics, F7 fallback trigger HyperFrames, F8 reword citty subCommands, F9 đóng integration-test placement theo AGENTS.md, F10 version contract normative. F11 informational (language-policy CLI đang ramp 0% — không phải gate).

Decisions accepted: TS/citty CLI (DEC-0001), HyperFrames video engine (DEC-0002), elkjs layout (DEC-0003), ajv validation (DEC-0004), hand-rolled standalone-HTML validator (DEC-0005), renderer composition (DEC-0006). CLI commands v1 approved: build/validate/inspect/list. Vertical slice type: codebase map từ Nx project graph.

Dependencies đề xuất (thêm vào root package.json, lý do trong decision records): elkjs (layout), hyperframes (Phase 4, video). Không thêm: schema validation (ajv có sẵn), CLI parsing (citty có sẵn), HTML parse (jsdom có sẵn).

Phân công subagent: A=recon (xong), tooling-research (xong), inspiration-research (xong), B=domain & architecture review (Phase 1), C=CLI/runtime implementation (Phase 2–4), D=skill (Phase 5), E=adversarial reviewer (mỗi phase gate), F=verification (Phase 6).

Blockers: none

## Phase 1 – Foundation Design

Status: **Approved** (adversarial review verdict APPROVE WITH FIXES; fixes F1–F15 áp dụng vào `docs/design/contracts.md` + `domain-model.md` + architecture.md)

Tasks:

- [x] Domain model (`docs/design/domain-model.md`): concepts→code mapping, invariants, lifecycle.
- [x] Contracts (`docs/design/contracts.md`): types (SourceRef, AdapterContext, EmbeddedMetadata, registry entry, finding codes), metadata/sidecar schema, fingerprint + canonical serialization, interfaces (SourceAdapter/Renderer/OutputValidator), exit & channel contract, canonical CSP + sink list, HTML output structure + serialization rule (`</script>` escape), codebase-map payload schema (grouping rule dirname), nx-graph adapter failure contract, CLI contract.
- [x] Review: reviewer độc lập verify nx dist source, house precedent, process helper; 7 mandatory + 8 recommended fixes all applied.

Lead execution note: Phase 2 và Phase 3 gộp thành một lượt implement (một subagent C, một writer) vì cùng gate review; ACs của cả hai phase verify riêng lẻ sau implement.

Acceptance criteria:

- [x] Domain model mô tả rõ ràng, không có abstraction thiếu bằng chứng nhu cầu.
- [x] Schema/contract cho artifact metadata.
- [x] Contract cho generation và validation.
- [x] Phân biệt rõ artifact type và artifact format.
- [x] Dependency diagram.
- [x] Extension strategy: thêm artifact type không sửa core; thêm format không đổi CLI contract.
- [x] Security model cho HTML artifact.
- [x] Adversarial review hoàn tất.
- [x] Interfaces đủ ổn định để implement song song.

Blockers: none

## Phase 2 – CLI Foundation

Status: **Approved** (implement + adversarial review APPROVE WITH FIXES; fixes F-5/F-6/F-7 áp dụng và Lead re-verify độc lập: battery uncached 3/3, drift/exit/version verified live)

Tasks:

- Scaffold bằng generator `@workspace/nx-plugin-generators:cli`, viết lại metadata đầy đủ (≤120 ký tự/item).
- Implement CLI skeleton: help, version, error handling, exit contract 0/1/2, JSON output mode cho automation.
- Implement 4 lệnh approved: build, validate, inspect, list.
- Enforce layering (F1): scoped `no-restricted-imports` overrides trong root eslint.config.ts cho domain/commands + unit test import-graph. Đây là thay đổi shared config thuộc phạm vi đã duyệt.
- Test thực nghiệm hành vi citty subCommands (help/error/exit-code) — F8.

Acceptance criteria:

- [x] Nx project đăng ký đúng conventions, metadata đầy đủ.
- [x] CLI build thành công, chạy bằng command đã khai báo.
- [x] Tests cho command parsing, validation, error handling.
- [x] Integration test cho workflow chính.
- [x] Không dependency cycle, không shared config bị đổi ngoài phạm vi.
- [x] Documentation cho commands đã triển khai.

Blockers: none

## Phase 3 – HTML Artifact Vertical Slice

Status: **Approved** (reviewer REJECT ban đầu vì hai bypass gate chứng minh được trong Chromium — `<noscript>` parser differential, script type executable lạ — đã fix round 2: VA-HTML-NOSCRIPT, deny-by-default scan scope, VA-HTML-RESTRICTED-ELEMENT, quoted-member sinks; Lead re-verify 10/10 attack variants bị bắt với code đúng, inert builds vẫn pass, byte-identity giữ nguyên)

Tasks:

- Implement một artifact type đầu tiên (ứng viên: interactive codebase map từ Nx project graph).
- Workflow: Source Data → Artifact Model → HTML Renderer → Validation → Standalone Output.
- Validation: metadata bắt buộc, không phụ thuộc server/network, asset resolution, security constraints.

Acceptance criteria:

- [x] Một artifact type hoạt động end-to-end.
- [x] Schema rõ ràng cho artifact.
- [x] Tạo artifact bằng CLI được.
- [x] Mở output bằng trình duyệt được.
- [x] Automated test kiểm tra output.
- [x] Phát hiện được artifact thiếu metadata hoặc không hợp lệ.
- [x] Tests cho input không hợp lệ, asset resolution, server-independence, regeneration, security constraints.
- [x] Artifact không phải HTML template tĩnh (có navigation/interaction thật).
- [x] Documentation và ví dụ.

Blockers: none

## Phase 4 – Code-Based Video Foundation

Status: **Approved** (smoke gate PASS → DEC-0002 Accepted; design `docs/design/video.md` adversarial review APPROVE WITH FIXES V-1–V-11 áp dụng; implementation adversarial review APPROVE WITH FIXES I-1–I-11 — I-1/I-2 mandatory + I-3–I-10 áp dụng trong fix round, I-6/I-11 là doc fixes Lead; Lead verify độc lập: MP4 thật h264, byte-identical, source dir untouched, fast-fail exit 2 wrong format)

Tasks:

- [x] Smoke test entry gate (F7 trigger): verify HyperFrames pinned CLI — determinism render + headless trên Node 24; fail không pin-able → mở lại DEC-0002.
- [x] Định nghĩa video artifact: source project (HTML scenes + timeline JSON schema), render config, validation semantics (source + config + sidecar; binary checks delegate `hyperframes lint/check` — F6).
- [x] Vertical slice: source → render → output video, kiểm chứng headless.

Acceptance criteria:

- [x] Một video artifact vertical slice end-to-end.
- [x] Source project chỉnh sửa được; render lại được.
- [x] Kiểm tra được source project và output video.
- [x] Tests cho invalid scene và invalid configuration.
- [x] Kiểm chứng chạy headless trong môi trường được hỗ trợ; tài liệu runtime requirements.
- [x] Kiểm chứng determinism trong phạm vi khả thi.
- [x] Không xây dựng video editor/renderer riêng nếu có engine phù hợp.

Blockers: none

## Phase 5 – Agent Skill

Status: **Approved** (adversarial review APPROVE WITH FIXES — S-1 completion criteria cho mp4 + S-3 drift nuance + S-4 wrapper keys áp dụng; S-2 skip có chủ đích: description đã đủ trigger, tránh churn harness listing; mirrors re-synced byte-identical, `nx lint agents-configs` 1/1 uncached; harness đã listing skill)

Tasks:

- [x] Implement `.agents/skills/visual-artifacts` theo conventions hiện có.
- [x] Workflow: nhận diện nhu cầu → chọn type → xác định nguồn → build qua CLI → validate → sửa lỗi → regenerate → báo cáo.

Acceptance criteria:

- [x] Đặt đúng vị trí, frontmatter hợp lệ, agent phát hiện được.
- [x] Trigger conditions, workflow, preconditions, completion criteria rõ ràng.
- [x] Skill dùng CLI đã triển khai, không trùng lặp logic.
- [x] Hướng dẫn xử lý lỗi và giới hạn phạm vi.
- [x] Kiểm chứng workflow bằng một artifact thực tế.

Blockers: none

## Phase 6 – Integration & Adversarial Verification

Status: **Approved** (workspace-wide `nx run-many -t lint test typecheck --skip-nx-cache`: 171/171 tasks succeeded exit 0; adversarial review chạy ở mọi phase gate — Phase 0 F1–F11, Phase 1 F1–F15, Phase 2+3 F-1–F-10, Phase 4 design V-1–V-11, Phase 4 impl I-1–I-11, Phase 5 S-1–S-4 — toàn bộ đã apply hoặc adjudicate; HTML output verified trong headless Chromium (zero console errors, zero non-file requests), video output verified bằng ffprobe thật, skill verified live trong harness; docs đã quét stale claims)

Tasks:

- [x] Kiểm tra dependency graph, artifact lifecycle, CLI–Skill integration, HTML standalone behavior, video generation, security constraints, Nx integration, conventions, tài liệu, giới hạn đã công bố.
- [x] Adversarial review độc lập; verifier chạy kiểm tra trực tiếp.

Acceptance criteria:

- [x] Toàn bộ AC các phase trước đạt.
- [x] Build, lint, format check, unit tests, integration tests xanh.
- [x] nx affected / run-many phù hợp được chạy.
- [x] Kiểm chứng HTML output, video output, Skill.
- [x] Không có critical/high-severity issue chưa xử lý.
- [x] Không có TODO/placeholder giả làm hoàn chỉnh.
- [x] Tài liệu phản ánh đúng implementation; project-state.md cập nhật cuối.

Blockers: none

## Open decisions

- (không có — các decision Phase 0 đã đóng: commands v1, vertical slice type, integration tests tại `tests/` theo AGENTS.md Test tier rules F9)
