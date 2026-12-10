# Project State

Bản tóm tắt trạng thái dự án Visual Artifacts — cập nhật sau mỗi phase hoặc thay đổi quan trọng. Nhân vật quyết định cuối cùng của các phase là Lead Agent.

## Current phase

Post-merge hardening (2026-12-10) — HOÀN TẤT: PR #19 ready for review, CI green 9/9 (conformance, code-quality, code-review, gate, CodeQL, Trivy, gitleaks, osv-scanner, ecoma-code-review). Verify: Agent D re-check toàn bộ 10 fix CONFIRMED-FIXED không regression; Agent E verify 14/14 mục DoD PASS (434 tests uncached, zero suppressions mới, không test bị yếu đi).

## Current objective

Hardening bảo mật + toàn vẹn artifact sau khi PR #17 merge: HTML security boundary (3-layer contract), video execution trust model, storage publication integrity, content-based video fingerprint, MP4 validate độc lập. Follow-up dài hạn được ghi ở README Current limits và decisions (determinism cross-machine `--docker`, learning packages boundary, artifact types mới qua registry, isolated preview runtime).

## Completed work

- Phase 0 Approved (adversarial review APPROVE WITH FIXES, fixes áp dụng).
- Phase 1 Approved: domain model + contracts (`docs/design/`) — reviewer verify nx dist source (graph JSON shape, dependency types static|dynamic|implicit, externalNodes tách biệt), house precedent (channels/exit), CSP coherence; fixes F1–F15 áp dụng (bao gồm `</script>` escaping rule, grouping = dirname(root), Artifact Model wrapper cho source JSON, exit/channel contract, sidecar ownership, adapter failure contract, finding-code catalog).
- Lead decision: Phase 2+3 gộp một lượt implement (một writer), ACs verify riêng.
- Adversarial review Phase 2+3 (reviewer độc lập): Phase 2 APPROVE WITH FIXES (F-5 drift reporting, F-6 exit codes, F-7 layering test); Phase 3 REJECT — hai bypass của validation gate chứng minh được trong Chromium: `<noscript>` parser differential (F-1) và sink scan bỏ qua script type executable lạ (F-2); kèm F-3 external-ref gaps, F-4 computed-member sinks, F-10 test gaps. Lead adjudicate: chấp nhận toàn bộ F-1–F-10; contracts.md đã sửa (catalog thêm `VA-HTML-NOSCRIPT`, `VA-HTML-RESTRICTED-ELEMENT`; scan scope deny-by-default; drift reporting shape; ELK defaults verbatim; kind mapping wording).
- Fix round 2 (impl-cli) verified độc lập bởi Lead: battery uncached 3/3 (217 tests), 10/10 attack variants của reviewer bị bắt với finding code đúng (noscript → VA-HTML-NOSCRIPT, ecmascript/computed → VA-HTML-SINK, srcdoc/object → VA-HTML-RESTRICTED-ELEMENT, template/style → EXTERNAL-REF/SINK), hai build hostile-inert vẫn exit 0, byte-identity giữ nguyên, drift live (unchanged → `[]`, changed → `["inline"]`, human line `; drift: inline`), no-argv exit 2, `build --version` → 0.1.0. Deviations adjudicated: sidecar root schema mở cho patch keys (contracts.md restated), env `NX_GRAPH_TIMEOUT_MS` (restated), meta.version = version string, jsdom d.ts types. **Phase 2+3: Approved.**
- HyperFrames smoke test (entry gate Phase 4, DEC-0002): PASS — byte-identical render 2 lần, headless trên Node 24, FFmpeg provision qua `ffmpeg-static`/`ffprobe-static` + env paths, chrome-headless-shell qua `browser ensure`; chi tiết trong DEC-0002.
- Phase 4 design: `docs/design/video.md` viết, adversarial review APPROVE WITH FIXES (V-1–V-11: findings channel interface extension, wrapper cho adapter output, `info --json` thay vì parse HTML, exact render flags `--no-best-effort --no-browser-gpu -o`, temp-copy cách ly engine writes, validator in-memory, sidecar `render` schema optional). Fixes áp dụng vào video.md + contracts.md (AdapterOutput.findings, adapter findings channel, F7 nx-graph unchanged). **Phase 4 design: Approved**.
- Phase 4 implementation (impl-cli): adapter `video-project`, renderer `(video, mp4)`, mp4 validator, sidecar `render` schema, CLI wiring. Adversarial review implementation: APPROVE WITH FIXES — I-1 project.json truthfulness + I-2 CI/browser provisioning (test-side self-provision `ensureRenderBrowser`), I-3 format pre-check trước engine work, I-4 test gaps, I-5 ffprobe spawn → ArtifactError, I-7 inline-nested roots, I-8 `VA_VIDEO_RENDER_TIMEOUT_MS`, I-9 env parity, I-10 nullable cleanup; 9 deviations accepted. Lead verify fix round: battery 3/3 (258 tests), wrong-format fast-fail exit 2, byte-identity giữ nguyên, nullable/PATH-fallback đã mất, project.json truthful. **Phase 4: Approved.**
- Post-DoD increment (2026-12-09, yêu cầu của user): cơ chế lưu trữ chuẩn `build --slug` → `<artifacts-root>/<utc-timestamp>-<slug>/<slug>.<format>` (default `.visuals-artifacts`, env `VA_ARTIFACTS_DIR`); drift `--slug` so với sidecar mới nhất của cùng slug; contracts.md + README + SKILL.md cập nhật, mirrors re-synced byte-identical; deep review đối kháng 5 repo cảm hứng (bản deep trong `docs/inspiration-research.md` — 12/15 claim CONFIRMED, 11 adopt candidates: 0 adopt-now / 3 follow-up / 8 reject). Dogfood: map toàn workspace qua skill vào `.visuals-artifacts/20261209T082026Z-workspace-system-map/`, validate exit 0.
- Payload v2 curation upgrade (2026-12-09, rút kinh nghiệm từ quá trình authoring map archify): payload schema `codebase-map` lên v2 additive — `boundaries` (vùng subsystem có nhãn, wrap ≥2 node, mỗi node tối đa một boundary), node `sublabel`/`tag`, edge `label`/`variant` (emphasis = primary path, async = non-blocking, control = configuration); `description` trở thành optional và adapter `nx-graph` enrich từ `project.json` metadata (bỏ qua khi thiếu); renderer vẽ boundary regions qua ELK hierarchical layout (`INCLUDE_CHILDREN`, spacing 24/56, padding `[top=32,left=18,bottom=18,right=18]`), sublabel dòng thứ hai, edge label tại midpoint, legend thêm ý nghĩa variant + boundary hint; v1 payload cũ vẫn render và validate như trước. SKILL.md thêm step "Choose what to depict" (slice-not-inventory, reader question, no padding, reader check), mirrors re-synced byte-identical; contracts.md có mục "Codebase-map payload schema (v2)".
- Post-merge hardening (2026-12-10): (1) HTML gate mở rộng qua adversarial tests — CSP meta ngoài `<head>` (`VA-HTML-CSP-PLACEMENT`), navigation sinks (`window.open`, gán/navigate `location`), obfuscation (`String.fromCharCode`, `atob`, `unescape`, quoted-member mở rộng), `<base>`/`<portal>`, URL trong `speculationrules` (`VA-HTML-DATA-BLOCK-URL`), srcset token parsing, animate/set attributeName=href, CSS escape/comment normalization; residual được công khai tường minh (không runtime isolation). (2) Video trust model (DEC-0008): env allowlist đóng cho engine subprocess, process-group kill với grace, temp dirs registered + cleanup mọi đường thoát, SIGINT/SIGTERM handling (exit 130/143), `@workspace/process` mở rộng additive (`processGroup`/`killGraceMs`/`runGrouped`). (3) Storage integrity (DEC-0007): exclusive mkdir + millisecond fallback cho slug collision, staged publication temp→fsync→rename sidecar-last, `output_sha256` binding. (4) Content fingerprint video: sha256 canonical JSON của descriptor + file list, symlink không được theo (hash chuỗi target), `.hyperframes/` loại trừ, stat consistency check → `VA-VIDEO-SOURCE-CHANGED`. (5) MP4 validate độc lập: `validate` route theo extension qua validator registry, ffprobe so sidecar `render` block, `VA-SIDECAR-HASH-MISMATCH`. Generator `0.2.0`.

## Pending work

- (không có — dự án foundation hoàn thành; Phase 6: workspace battery 171/171 uncached exit 0, docs accuracy pass, Phase 6 ACs MET)

## Current architecture

Xem `docs/architecture.md` + `docs/design/contracts.md` (normative cho implement). Tóm tắt: domain (registry, schemas ajv, fingerprint sha256 canonicalized, canonical CSP, serialization `</script>`-safe) ← adapters (nx-graph subprocess adapter, HTML renderer với elkjs build-time layout, HTML OutputValidator) ← CLI citty (build/validate/inspect/list, exit 0/1/2, --json machine mode, findings→stdout).

## Active constraints

- Deps được duyệt: elkjs (root package.json); hyperframes defer đến Phase 4. Scoped eslint overrides cho layering (F1) thuộc phạm vi đã duyệt.
- Zero discretionary comments; English runtime strings/test titles; metadata project.json ≤120 chars/item.
- Environment: Node 24, pnpm 12.23, không ffmpeg (không liên quan Phase 2+3).

## Known risks

- nx graph subprocess timeout 60s / empty workspace → adapter failure contract đã định nghĩa (F7).
- `</script>` breakout đã có serialization rule + fixtures (F1).

## Open decisions

- (không có)

## Next actions

1. Lead: verification battery (nx lint/test/typecheck cho `visual-artifacts-cli` + `process`, run-many affected) — XONG 2026-12-10: suite 406/406, affected 28/28, lint/typecheck sạch.
2. Adversarial review toàn bộ diff hardening → resolve findings — XONG: F1–F13 adjudicate, các fix (sink scan 3-variant, speculationrules JSON.parse, navigation sinks, SIGKILL escalation qua polling sweep, readlink fail-closed, fingerprint trên temp copy, symlinked html scan, dọn thư mục slug rác, normalize path separator, mp4 validator gate bởi sidecar) đã áp dụng và test lại.
3. Verify độc lập theo DoD checklist → commit → PR draft → ready — XONG: PR #19 (ecoma-io/ecoma-io), CI green, docs DEC-0008 được sửa khớp quyết định walk-on-temp-copy thực thi.

## Unmet acceptance criteria

- (không có — toàn bộ AC Phase 0–6 đạt; chi tiết verify từng phase trong `implementation-plan.md`)
