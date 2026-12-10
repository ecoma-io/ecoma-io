# Visual artifacts platform expansion — deliverables

Tài liệu tổng hợp (synthesis) cấp platform của đợt mở rộng Visual Artifacts
(W1–W7 + W-QA), viết tại commit `2b80341` trên nhánh `va/platform-core`,
ngày 2026-12-10; cập nhật lần 1 ngày 2026-12-11 sau khi W1 landed trên
platform-core (`27aa18a`) — mọi số liệu inventory dưới đây đã được đồng bộ
lại theo registry thật tại commit cập nhật (25 types / 12 source types).
Tài liệu này không thay thế research doc của từng workstream;
nó tổng hợp lại kết quả đã landed, quy nguồn về từng workstream, và ghi rõ
những gì chưa landed thay vì giả định là có.

## 0. Scope, method, inputs

- Mọi claim về capability trong tài liệu này được đối chiếu trực tiếp với code
  đã landed trong worktree này: chạy
  `pnpm exec tsx tools/cli/visual-artifacts/index.ts list --json` (25 artifact
  types, 12 source types, 2 formats tại lần cập nhật) và đọc trực tiếp các file
  `tools/cli/visual-artifacts/src/**` được dẫn nguồn.
- Market research được quy nguồn về research doc của từng workstream. Hiện chỉ
  có hai doc research đã commit trong repo: `research/w4-arch-viz.md`
  (commit `b9e7d14` trên `va/w4-impl`, merged vào platform-core qua `b5eca36`)
  và `tools/cli/visual-artifacts/research/wqa-notes.md` (commit `e3e623f` trên
  `va/wqa-impl`). Research của W2, W3, W5, W6, W7 nằm ở dạng scratch chưa
  commit trên nhánh impl tương ứng (`research/w2-eng-reports.md`,
  `research/w3-research-reports.md`, `research/w5-learning.md`,
  `research/w6-video.md`, `research/w7-design-ui.md`); các claim thị trường
  dưới đây được trích từ nội dung các doc đó do workstream tự xác nhận, và cần
  được commit lên repo nếu muốn trích dẫn vĩnh viễn.
- W1 (PR-walkthrough family) đã landed trên platform-core: implementation
  gốc ở `0514aef` trên `va/w1-impl` (đối chiếu byte-identical với platform-core
  cho toàn bộ file W1-owned), registration áp vào `src/index.ts` qua `27aa18a`,
  research doc được chuyển về
  `tools/cli/visual-artifacts/research/w1-pr-walkthrough.md` qua `25b4cf6`,
  section SKILL được hợp nhất vào `.agents/skills/visual-artifacts/SKILL.md`
  qua `eebb2b9`. Trạng thái chi tiết ở mục 1.2, mục 2.8 và mục 4.

## 1. Capability inventory

### 1.1 Registered artifact types (25)

Số liệu lấy trực tiếp từ `list --json` tại lần cập nhật của tài liệu này
(trước đó là commit `2b80341` với 24 types): 25 types
(24 cặp `(type, html)` + 1 cặp `(video, mp4)`), `payloadSchemaVersion` là 1
cho mọi type mới, riêng `codebase-map` và `video` là 2. Danh sách đăng ký nằm
trong `src/index.ts`.

| Family                          | Types                                                                                                   | Format                             | Gate chính của family                                                                                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Architecture visualization (W4) | `architecture-map`, `context-map`, `domain-model`, `flow-map`, `timeline`                               | html                               | Schema AJV + parse invariants theo từng type; findings từ adapter (`VA-ADR-UNPARSED`,…)                                                                                     |
| Engineering reports (W2)        | `architecture-assessment`, `audit-report`, `code-quality-report`, `dependency-audit`, `security-report` | html                               | Kernel dùng chung `createEngineeringReportRenderer` đăng ký 5 lần qua `renderers/engineering-report/*-view.ts`; contentChecks evidence + semantics + subject/records        |
| Research/investigation (W3)     | `research-report`, `investigation-report`                                                               | html                               | claim-graph, claim-questions, claim-evidence-resolution, source-registry, root-cause/timeline/experiment checks                                                             |
| Learning (W5)                   | `lesson`, `interactive-book`, `branching-scenario`, `quiz`                                              | html                               | Schema + parse blocks dùng chung `learning-shell`; khối `diagram` reserved bị từ chối tại parse time                                                                        |
| UI (W7)                         | `ui-catalog`, `feature-design`, `ui-prototype`, `accessibility-review`                                  | html                               | source/markup checks cho catalog; component reference checks (`VA-UI-COMPONENT-*`); semantics + evidence checks cho accessibility-review                                    |
| Base                            | `codebase-map` (v2), `report`, `design-tokens`, `video` (v2)                                            | html với 3 type đầu, mp4 cho video | Evidence gate của report; digest + contrast matrix của design-tokens; fingerprint + ffprobe của video                                                                       |
| PR walkthrough (W1)             | `pr-walkthrough`                                                                                        | html                               | Source-type gate `git-pr` (`VA-SOURCE-TYPE-DISALLOWED`) + probe interpretation: verbatim quote, fact_ref, file-at-revision, line range trong hunk, oid divergence, byte cap |

### 1.2 Source types (12)

`SourceAdapter` khai báo `sourceArgument: 'none' | 'file' | 'directory'`
(`src/domain/types.ts`); `build` đọc metadata này thay vì if/else theo từng
source (`src/commands/build.ts`), mặc định là `'file'` khi không khai báo.

| Source type         | sourceArgument | Nguồn dữ liệu thật                                                                                                |
| ------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------- |
| `inline` (mặc định) | `file`         | File JSON Artifact Model wrapper (`schema_version`, `artifact_type`, `payload`)                                   |
| `nx-graph`          | `none`         | Live Nx workspace graph, enrich metadata từ `project.json`                                                        |
| `ui-foundation`     | `none`         | `libs/foundation/ui-foundation/src/styles/tokens.css`, sinh payload + contrast matrix                             |
| `adr-log`           | `file`         | Convention `docs/decisions/*.md`; file lệch convention sinh warning `VA-ADR-UNPARSED`, không đoán                 |
| `git-history`       | `none`         | `git log` qua `gitEnv()` đã scrub env, bucket theo ISO week × project                                             |
| `nx-architecture`   | `none`         | Pure mapping từ `nx graph` sang skeleton architecture-map                                                         |
| `package-graph`     | `file`         | Slice dependency graph ra payload codebase-map                                                                    |
| `context-inventory` | `none`         | Inventory bounded context cho context-map                                                                         |
| `ui-component`      | `none`         | Discover primitives dưới `libs/ui`, compile SFC build-time, SSR renderToString                                    |
| `video-project`     | `directory`    | Hyperframes project (temp-copy info + check trước render)                                                         |
| `video-storyboard`  | `file`         | Storyboard document được compile thành video payload đã gate                                                      |
| `git-pr`            | `none`         | Commit range `--base..--head` thật + gh PR facts khi authenticated; interpretation được probe theo facts thu được |

Trạng thái W1 (đã landed): adapter `git-pr` (`src/sources/git-pr.ts` +
`git-diff-parse.ts`), artifact type `pr-walkthrough` và renderer html đã đăng
ký trong `src/index.ts` từ commit `27aa18a`; implementation W1-owned trên
platform-core đã được đối chiếu byte-identical với commit gốc `0514aef` trên
`va/w1-impl`. Suite W1 green độc lập trên nhánh impl: 578/578 tests, lint +
typecheck xanh, smoke build thật trên range `origin/main..HEAD` kèm
`validate` exit 0.

### 1.3 Output formats (2)

- `html`: standalone document qua shell dùng chung
  (`renderers/html-document.ts` + `renderers/shared/html-shell.ts`), canonical
  CSP nhúng trong `<head>`, metadata nhúng, payload nhúng qua
  `serializeEmbeddedJson` với ký tự nhỏ hơn được escape sang dạng unicode.
- `mp4`: render qua hyperframes `0.10.25` được pin ở root `package.json`,
  validate container bằng ffprobe và so khớp khối `render` trong sidecar.

### 1.4 Shared evidence/source-registry gate

Bề mặt public duy nhất nằm ở `src/domain/evidence.ts` (được tái export qua
`report-evidence.ts`):

- `EvidenceRef` + `EVIDENCE_SCHEMA_V2`, `SourceRecord`,
  `SOURCE_CLASSIFICATION_BY_KIND` (file/commit/artifact → primary,
  url → external, observation → testimonial, command → derived).
- `EvidenceProbe` (`fileExists`, `lineCount`, `commitExists`) với implement
  thật ở `evidence-probe-fs.ts`: path safety (`isSafeEvidencePath` chặn `..`,
  absolute path, windows drive), containment qua `realpath`, cap 5 MB cho
  line-count, `commitExists` chạy `git cat-file -e` với env đã scrub.
- `checkEvidenceAt(path, evidence, probe)` — primitive;
  `checkEvidence(containerLabel, entityId, index, evidence, probe)` — wrapper
  5 tham số; `EvidenceGroup` + `checkEvidenceGroups` — theo nhóm;
  `checkSourceRegistry(sources, referencedSourceIds, probe)` — gate source
  registry (classification bắt buộc khớp kind, warning khi source không được
  trích dẫn, warning khi url thiếu `provenance.contentSha256`, gate capture
  note phải tồn tại trong workspace).

Consumer: `report` (v1), cả 5 engineering reports (qua `engineering-report.ts`
và các check `engFinding*`), research/investigation (qua `claim-evidence.ts`:
`checkClaimEvidenceResolution`, `runClaimGraphChecks`,
`checkClaimSourceRegistry`, URL probe). Các type W4 đã landed không gắn evidence
chip vào payload (khác proposal gốc của W4) — được ghi ở mục 4.

### 1.5 Per-family gates

- Report v1: `contentChecks` gồm evidence check và semantic check trên
  findings.
- Engineering (W2): mỗi type khai báo bộ check riêng
  (`finding-evidence`, `finding-semantics`, `subject-commit`,
  `control-evidence`,…) dựng trên `checkEvidenceGroups`; kernel
  `engineering-report.ts` định nghĩa vocabulary đóng (severity/status/
  confidence/verification, `ENG_REFERENCE_PATTERNS` cho CWE, OWASP Top 10,
  ASVS, CVE, GHSA, SPDX,…) và yêu cầu `disposition_rationale` cho các status
  accepted/false-positive/not-applicable.
- Research/investigation (W3): claims là đơn vị audit (kind discriminant +
  evidence bắt buộc), claim graph kiểm tra link/cycle/kind-rule, source
  registry kiểm tra classification + provenance, URL probe warning-only
  env-gated `VA_VERIFY_URLS` (cap 20 URL, timeout 5s).
- Learning (W5): một shell runtime dùng chung cho 4 type, byte-identical
  giữa các rebuild; khối `diagram` được reserved trong schema nhưng bị từ chối
  tại parse time chờ contract diagram của W4.
- UI (W7): `ui-catalog` check source + markup render lại khớp;
  `feature-design` và `ui-prototype` check component reference + prop
  declaration (`VA-UI-COMPONENT-UNKNOWN`, `VA-UI-COMPONENT-PROP-UNKNOWN`);
  `accessibility-review` check semantics + evidence grep-backed vào source
  primitive.
- Video: storyboard checks (`VA-STORYBOARD-*`) ở source adapter, fingerprint
  và ffprobe validator ở output, khối `render` trong sidecar phải khớp bytes.

## 2. Market research comparison

Phần này tổng hợp findings của từng workstream; không phát sinh claim thị
trường mới ngoài các doc đã nêu ở mục 0. Trạng thái commit của từng doc được
ghi ngay đầu mỗi mục.

### 2.1 W4 — architecture visualization

Nguồn: `research/w4-arch-viz.md` (đã commit). Đã khảo sát: Structurizr DSL,
LikeC4, C4-PlantUML, D2, Mermaid (flowchart + architecture-beta),
CodeBoarding, Cartograph, Understand-Anything, IcePanel, Gource, dòng code-city
(SeeSoft → CodeCity), và research in-repo về Archify/Floorplan/project-map.

- Kết luận được platform hấp thụ: model/view split (Structurizr, LikeC4) là
  câu trả lời duy nhất biết được cho "nhiều loại diagram mà không nhân bản
  schema"; typed JSON IR + validation field-precise; build-time layout với toạ
  độ nhúng; provenance/evidence gắn trên từng element; ADR là first-class
  citizen derivable từ `docs/decisions`.
- Bị loại và lý do: LLM-authored diagram text làm contract (Cartograph,
  Understand-Anything — không schema, không determinism); một generic graph
  schema (D2, Mermaid — semantics biến thành author discipline); runtime
  layout (non-deterministic, CSP-hostile); manual layout write-back (phá
  byte-identity).
- Quyết định taxonomy: 13 diagram kinds gộp thành 6 types (giữ `codebase-map`,
  thêm 5) theo phép thử "cùng semantic model thì cùng type"; landed đủ 5 type
  mới qua `6f948dc` + đăng ký tại `2b80341`. Các phương án bị loại khi
  taxonomy: một type per kind (lặp carrying cost của Archify),
  `dependency-map` tách type (adapter mới là đủ), sequence-diagram cho code
  flow, `context-map` làm tag của architecture-map, tách `timeline` thành hai
  type (deferred-split kèm trigger).

### 2.2 W2 — engineering reports

Nguồn: workstream note `research/w2-eng-reports.md` (chưa commit, nhánh
`va/w2-impl`). Đã khảo sát trên chính repo: osv-scanner 2.7.1, trivy 0.77.0,
opengrep 2.1.0, gitleaks 8.30.1, CodeQL, code-review CLI, eslint flat config,
vitest coverage, `nx graph`/`nx conformance`, commitlint, language-policy,
db-migrator, devtools, `pnpm audit`; chuẩn áp dụng: CWE, OWASP Top 10, ASVS
5.0, CVE, GHSA, CVSS 4.0, SPDX.

- Kết luận: scanner-native JSON khác nhau từng tool còn SARIF là tool-centric
  (không narrative, không disposition rationale, không remediation/verification
  semantics) — nên W2 giữ schema-first workspace payload và normalize output
  của tool vào đó; SARIF chỉ là interchange format của CI, không phải contract
  của artifact. Severity/status/confidence/verification được tách thành 4 trục
  độc lập vì các tool hiện có hay gộp chung.
- Bị loại: SARIF làm payload on-disk; một renderer per type (chọn một engine
  `createEngineeringReportRenderer` đăng ký 5 lần); timestamp trong payload
  (phá byte-identity — freshness neo vào `subject.commit` + sidecar);
  severity/status free-form; audit history free-text; gọi scanner từ CLI
  (CLI build/validate artifact, authoring mới chạy tool).

### 2.3 W3 — research/investigation reports

Nguồn: workstream note `research/w3-research-reports.md` (chưa commit, nhánh
`va/w3-impl`). Đã khảo sát: Perplexity Deep Research, NotebookLM, Elicit,
Consensus (+ Consensus Meter), Hebbia, Google SRE postmortem template,
incident.io, Jeli (PagerDuty), PRISMA 2020, Event Tree Analysis/RCA,
ISO/IEC 31010.

- Kết luận: đơn vị audit là claim (không phải đoạn văn) — platform chọn claims
  kernel với kind discriminant và evidence bắt buộc; citation theo mô hình
  source registry cục bộ kèm provenance thu nhận (sha256 của nội dung capture)
  để citation sống sót khi trang gốc rot; từ chối aggregate certainty kiểu
  Consensus Meter (percentage dễ bị over-trust) — thay bằng per-claim
  confidence + số đếm evidence/support/contradiction có nhãn n; timeline có
  phase kiểu Jeli, rootCause là một hypothesis trong các phương án cạnh tranh
  (`alternative_to`), followUps mang metadata kiểu Google SRE.
- Bị loại: per-kind top-level arrays (năm id-space làm cross-kind link mơ
  hồ); free-form blocks với claim annotation inline (không validate được);
  URL probe là error gate lúc validate (hai validation states, ship citation
  chưa check); live fetch+hash error-gated trong build (phá determinism);
  xác suất kiểu ETA (không có nguồn trung thực trong software investigation).
- Cơ chế đã chọn: provenance digest tại author-time (mặc định,
  deterministic) kết hợp với opt-in HEAD reachability probe warning-only lúc
  build (`--verify-urls`, env `VA_VERIFY_URLS=1`, cap 20 URL / 5s) — không bao
  giờ là error, sidecar giữ byte-stable, một code path duy nhất owns network
  egress.

### 2.4 W5 — learning

Nguồn: workstream note `research/w5-learning.md` (chưa commit, nhánh
`va/w5-impl`). Đã khảo sát: H5P (.h5p, semantics.json, xAPI, branching
scenario), Articulate Rise/Storyline 360, iSpring, Genially, Moodle Lesson,
SCORM, xAPI (IEEE 9274.1.1-2023), cmi5, LTI 1.3, GitBook, MDN, freeCodeCamp,
StackBlitz WebContainers.

- Kết luận: authoring tool chính thống là hosting-first WYSIWYG; H5P gần mô
  hình single-file trung thực nhất nhưng vẫn phụ thuộc runtime library;
  Moodle Lesson xác nhận mô hình page/playbook; curriculum md-as-code xác nhận
  content-in-repo nhưng không phải interactivity.
- Bị loại: playground code-execution thật (artifact tĩnh không thể trung thực
  nhận mình chạy code — thay bằng simulated terminal có nhãn cố định
  "authored transcript, not live execution"); emit xAPI/SCORM/cmi5 (cần
  backend/LRS — deferred thành boundary metadata); nhúng video/iframe trong
  learning blocks (sẽ phải đổi `media-src` của platform); tự chế runtime riêng
  từng type (chọn MỘT shared learning-shell runtime, chứng minh byte-identical
  trên cả 4 type).
- Hạn chế đã biết của family: không LMS interop; progress chỉ localStorage
  best-effort kèm degradation notice; khối `diagram` reserved nhưng bị từ chối
  tại parse chờ contract diagram của W4.

### 2.5 W6 — video

Nguồn: workstream note `research/w6-video.md` (chưa commit, nhánh
`va/w6-impl`). Đã khảo sát: hyperframes (Apache-2.0, pin `0.10.25`) và docs
của nó (html-schema, determinism, rendering, captions, hyperframes-vs-remotion,
catalog), block `code-diff` (Shiki Magic Move), GSAP, FFmpeg, Remotion,
Motion Canvas, Lottie, Web Speech API.

- Kết luận: hyperframes đã có trong platform nên hướng đúng là extend, không
  thay framework; Remotion bị loại vì license không OSI (giới hạn công ty ≤ 3
  người, "Automators" tính phí theo render) và paradigm React-frame khác;
  Motion Canvas chỉ lấy ý tưởng generator step-through; GSAP là animation
  primitive không tự render MP4; Lottie deferred (không audio, authoring cần
  After Effects); Web Speech API bị loại vì `speechSynthesis` phát ra thiết bị
  OS, headless Chrome không capture được — narration là file audio ngoài,
  captions là mặc định (WCAG 1.2.2).
- Lựa chọn kiến trúc (Candidate A): storyboard JSON → compiler sinh hyperframes
  project → renderer hiện có. Candidate B (hand-authored project + convention,
  không compiler) bị loại vì caption timing/audio overflow/id uniqueness phụ
  thuộc tác giả — "contract không validate được chỉ là documentation"; vẫn tồn
  tại như escape hatch qua `--source-type video-project`. Candidate C (tự viết
  GSAP host cạnh tranh) bị loại vì trùng lặp bài toán mà hyperframes đã giải.
- Determinism: cùng máy mới byte-stable (headless browser + viewport cố định +
  integer frame clock + atomic frame capture + FFmpeg); cross-machine cần
  `--docker` của hyperframes, chưa wire.

### 2.6 W7 — UI

Nguồn: workstream note `research/w7-design-ui.md` (chưa commit, nhánh
`va/w7-impl`). Đã khảo sát: Storybook 11 (blog + a11y/docs), Figma Dev Mode,
UXPin Merge, zeroheight, Backlight (trang mang shutdown notice), Tokens Studio,
v0, Lovable, Bolt, Framer, Anima, componentdriven.org.

- Kết luận: không ai ship standalone HTML CSP-safe tự chịu mà nội dung render
  từ component library thật — Storybook gần nhất về fidelity nhưng cần dev
  server chạy; hướng 2026 là agent-facing context + self-verification
  (Storybook 11 MCP/skills, zeroheight agent context) — artifact evidence-gated
  trên đĩa của Ecoma là đối xứng đúng, không clone workshop; DTCG là lingua
  franca của token — payload `design-tokens` hiện có giữ vai trò nguồn token
  duy nhất cho mọi artifact W7.
- Bị loại: Web Components viết lại từ primitives (hai nguồn sự thật, drift
  chắc chắn); Storybook snapshot scraping (không hermetic, cần browser + server
  lúc build, CSS lossy); full Vue runtime (chứa `new Function` — vi phạm sink
  scan hard-forbidden).
- Quyết định fidelity: dual-mode trên một substrate real-source — static SSR
  (build-time `@vue/server-renderer`) là mặc định cho mọi type, live runtime
  bundle chỉ cho `ui-prototype` và chỉ khi tương tác không biểu diễn được tĩnh.

### 2.7 W-QA — visual verification

Nguồn: `tools/cli/visual-artifacts/research/wqa-notes.md` (đã commit).
Playwright driver 1.65.1 có sẵn trong `node_modules`, chromium headless cached
159.0.8154.6; không thêm dependency: `axe-core` không resolve được từ workspace
root nên accessibility check được implement in-page bằng `getComputedStyle` và
Tab traversal thật; PNG decode tự implement bằng `node:zlib`. Harness fail
closed (mọi network request ngoài `file:`/`data:`/`blob:` và mọi pageerror là
lỗi), so sánh pixel với tolerance (channel 8/255, max diff ratio 0.001),
golden gắn máy + browser build.

### 2.8 W1 — PR walkthrough (landed)

Nguồn: `tools/cli/visual-artifacts/research/w1-pr-walkthrough.md` (commit gốc
`0514aef` trên `va/w1-impl`, đưa về platform-core qua `25b4cf6`). Doc
chứa mục market research với các external tools/standards kèm URL index, mục
so sánh adversarial giữa các phương án kiến trúc, và mục risks/limits/open
questions — phần định lượng của so sánh thị trường cần đọc doc đó, tài liệu
này chỉ ghi lại quyết định đã chốt.

- Phương án được chọn (Option B trong doc): collect-first facts + agent-authored
  interpretation + probe-gated evidence — bộ thu gửi fact thật, phần diễn giải
  là file authoring riêng, và mọi evidence đi qua gate probe; các phương án còn
  lại bị bác với lý do ngay trong doc (mục "Alternative architectures").
- Đã land trên platform-core: contract `git-pr` trong `SourceRef`, options của
  `build`, vocabulary `WALK_*` trong `codes.ts` (commit nền `4bdc8d5`), rồi
  implementation đầy đủ (adapter, type, renderer, html-runtime, tests) qua
  `27aa18a` — byte-identical với `0514aef`; section hướng dẫn authoring hợp
  nhất vào SKILL.md qua `eebb2b9`.
- Deferred trong doc (future work, chưa bắt đầu): GitLab collector, mp4
  walkthrough renderer, architecture delta maps, coupling mining, tích hợp
  nx-affected.

## 3. Architecture decisions

### 3.1 Registry-driven source arguments

Đã landed: `SourceAdapter.sourceArgument: 'none' | 'file' | 'directory'` và
`artifactTypeIds` trong `src/domain/types.ts`; `listSourceTypes()` trong
`registry.ts`; dispatch generic trong `commands/build.ts` (chặn positional
cho `'none'`, yêu cầu positional cho còn lại; `git-pr` đi đường option riêng).
Xuất phát từ proposal §8 của W4 (delta 1–3), được hợp nhất qua `844b7f0` +
`2b80341`.

Phương án thay thế đã bị bỏ: union hardcoded `'inline' | 'nx-graph' |
'video-project'` của v1 kèm if/else per source; mỗi workstream tự fork
`build.ts`. Lý do chọn: thêm source trở thành additive (file adapter + một
dòng đăng ký), CLI validate từ registry nên `list` không bao giờ nói dối, và
bảy workstream không đụng độ nhau trên shared file — chỉ có một diff shared
duy nhất do integrator áp.

### 3.2 Single evidence public surface

Đã landed: một bề mặt duy nhất ở `evidence.ts` (`checkEvidenceAt` primitive,
`checkEvidence` 5 tham số, `EvidenceGroup` + `checkEvidenceGroups`,
`checkSourceRegistry`, `EvidenceProbe` implement ở `evidence-probe-fs.ts`);
`report-evidence.ts` chỉ tái export; engineering kernel và claim kernel dựng
lên đó. Lịch sử: W2 ship gate riêng (`8b88bff` trên `va/w2-impl`), integrator
tách thành shared gate qua `9146c2b`.

Phương án thay thế đã bị bỏ: mỗi family tự giữ validator evidence riêng (drift
giữa các family về path safety và commit verification là rủi ro thật — cùng một
`../` escape sẽ được chặn ở family này mà lọt family kia); giữ source registry
của W3 tách rời evidence của W2. Lý do chọn: một probe, một bộ code
(`VA-REPORT-EVIDENCE-*`, `VA-ENG-*`, `VA-RESEARCH-*`), một vocabulary — mọi
family gate đúng một chuẩn.

### 3.3 Canonical CSP + standalone HTML

Đã landed: `CANONICAL_CSP` duy nhất ở `domain/html.ts`; shell dùng chung
(`html-document.ts`, `shared/html-shell.ts`) là chủ sở hữu duy nhất của CSP
head, metadata block, payload block và escaping; validator HTML
(`validators/html.ts`) quét external refs (mọi attribute dẫn ngoài chỉ chấp
`data:` cho image), restricted elements (iframe/object/embed/…), sink list cho
inline script (fetch, eval, `Function(`, dynamic import, `document.write`,
`sendBeacon`, `location` assignment, `atob`,…), `speculationrules` và data
block URL. Mọi family html đều đi qua shell này, kể cả live bundle của
`ui-prototype` (inline script vẫn chịu cùng CSP + sink scan).

Phương án thay thế đã bị bỏ: CSP riêng từng family (mỗi validator một độ
chặt); hosted viewer/web app (mất standalone-first và `file://`); nới lỏng
validator cho W7 live mode. Lý do chọn: một hợp đồng bảo mật để audit; rủi ro
còn lại (không runtime isolation, navigation exfiltration, mXSS) được công bố
minh bạch trong SKILL.md thay vì giấu.

### 3.4 Build-time-only compilation

Đã landed: elkjs chạy lúc build (`shared/layout.ts`, option mặc định cố định,
positional payload nhúng); Vue SFC compile (`@vue/compiler-sfc`) + SSR
(`@vue/server-renderer`) qua esbuild vào temp dir lúc build
(`component-compiler.ts`), alias pin về `vue.runtime.esm-bundler` và
`__VUE_OPTIONS_API__: false` và production defines; Tailwind CSS 4 compile lúc
build (`compileFoundationCss` quét class candidates từ markup); live runtime
bundle IIFE minified chỉ cho `ui-prototype` opt-in. Root `package.json` thêm
`@vue/server-renderer` như build-time devDependency (`9c4b8f9`);
`project.json` non-responsibilities chốt: không ship Vue runtime/component
library/Tailwind runtime, không layout runtime cho artifact.

Phương án thay thế đã bị bỏ: full Vue build ở runtime (chứa `new Function` —
vi phạm sink scan); Web Components viết lại (drift); runtime layout
(non-deterministic, CSP-hostile; Archify đã đảo chiều quyết định này và tự ghi
là dead end). Lý do chọn: runtime của artifact là vanilla JS + CSS tĩnh,
byte-identity kiểm chứng bằng test (`tests/engineering-reports.test.ts`,
`tests/learning.test.ts`, `tests/w7-ui.test.ts`,
`tests/video-storyboard.test.ts` đều assert byte-identical rebuild), và không
thêm runtime dependency nào cho consumer.

### 3.5 Atomic publish + sidecar

Đã landed: `writeArtifactFiles` (`sidecar.ts`) ghi output + sidecar qua temp
file `fsync` rồi `rename`, output publish trước sidecar, rollback discard cả
hai khi lỗi, sidecar có danh sách field được bảo vệ (patch renderer không ghi
đè được); slug store (`artifact-storage.ts`) cấp directory
`<utc-timestamp>-<slug>` bằng `mkdirSync` bắt EEXIST (tối đa 5 lần thử với
precision mili-giây) — race giữa hai build cùng slug không ghi đè nhau; drift
report đối chiếu fingerprint với sidecar gần nhất cùng slug.

Phương án thay thế đã bị bỏ: ghi trực tiếp đích (crash để lại cặp file lệch
nhau); sidecar ghi sau output không rollback; cấp tên file cố định. Lý do
chọn: build chỉ ghi khi zero error findings, cặp output+sidecar luôn nhất quán
về mặt quan sát được, và timestamp directory biến câu hỏi "build nào là mới
nhất" thành sort tên thư mục.

### 3.6 Git env scrubbing (layered fix)

Đã landed: `gitEnv()` trong `evidence-probe-fs.ts` strip mọi biến `GIT_*` trừ
`GIT_CONFIG_GLOBAL/SYSTEM/NOSYSTEM`, dùng cho `commitExists`; adapter
`git-history` dùng lại cùng helper; fix gốc ở probe qua `dc5b359`, harden
sha SHA-256 (7–64 hex) ở `049c3fb` trên `va/w4-impl`; tầng thứ ba ngoài CLI:
`devtools` scrub git-exported env khỏi hook job spawns qua `e180720`
(`githook.spawn` đặt `cmd.Env = gitrun.Env()`).

Phương án thay thế đã bị bỏ: env surgery tại từng call-site; bỏ hẳn git probe
(mọi commit evidence rơi về warning "unverified" — mất gate thật); tin vào
env kế thừa (GIT_DIR kế thừa làm probe cat-file vào sai repo — root cause thật
của các kết quả sai trong worktree). Lý do chọn: một helper cho toàn workspace,
áp đồng nhất ở probe, adapter và devtools hook; hành vi deterministic trong
worktree.

## 4. Known limitations

Ghi nhận trung thực từ code, SKILL.md và research notes; không mục nào dưới
đây đã được giải quyết trong commit nền `2b80341`.

- HTML artifact nói chung: không có runtime isolation; navigation exfiltration
  và mXSS là disclosed residual risks (SKILL.md Hard rules); CSP chừa
  top-level navigation mở nên evidence chips là text, không phải link.
- UI (W7): component phụ thuộc provider (ví dụ `EcomaToast` không có
  `ToastProvider`) SSR-render rỗng ở static mode; navigation trong artifact
  dùng button `data-va-goto`/`data-va-go` thay vì fragment anchors vì
  validator cấm mọi href không phải `data:`; live mode ghép bytes bundle với
  phiên bản vue/reka-ui/primitives (mitigate bằng dependency versions trong
  sidecar + bundle digest + sink scan mỗi build, không loại trừ được); static
  mode là markup đông cứng về behavior — flow modal/overlay/roving keyboard
  phải dùng live mode theo policy.
- Research/investigation (W3): fabrication residue (quote bịa, observation bịa,
  digest ghi mà không capture nội dung) không thể phát hiện offline — mitigated
  bằng honesty gate nơi probe được và authoring discipline; citation rot được
  mitigate bằng provenance chứ không giải quyết triệt để; URL probe env-gated
  `VA_VERIFY_URLS=1`, warning-only, cap 20 URL/5s; citation render là text
  (clickable citation đòi hỏi đổi validator + CSP một cách chủ đích).
- Engineering (W2): không có live scanner integration (payload ghi command +
  tool version, CLI không chạy tool); evidence `observation` được chấp nhận
  nhưng không probe được; CVSS chỉ check consistency declared-version vs
  vector-prefix, không tính score; exception expiry gated bằng commit existence
  chứ không wall-clock; không có report-to-report diffing.
- Architecture visualization (W4): adapter `nx-architecture` shells ra full
  `nx graph` và chỉ được test pure mapping, chưa end-to-end; các type W4 landed
  không mang evidence chip (lệch so với proposal `EvidenceRef` của W4) — cần
  named consumer trước khi thêm; elkjs là layout engine duy nhất (không
  radial/force); timeline chỉ linear/ordinal, không zoomable time axis.
- Learning (W5): không LMS interop (SCORM/xAPI/cmi5/LTI deferred); progress
  localStorage-only kèm degradation notice; khối `diagram` reserved nhưng bị
  từ chối tại parse time.
- Video (W6): determinism chỉ same-machine; catalog 8 scene template là
  internal phải maintain (drift risk, mitigate bằng static contract check +
  `hyperframes lint/check` + golden fixture); diagram scene chạy elkjs lúc
  compile nên bị cap ~60 node; audio provenance/licensing là trách nhiệm tác
  giả; coupling semantics với `hyperframes@0.10.25`.
- W-QA: golden gắn máy + browser build (nâng Playwright/chromium phải
  regenerate và review); không axe-core (coverage là 5 nhóm check in-page,
  không phải toàn bộ WCAG); nền SVG text resolve bằng heuristic (rect của `g`
  gần nhất); mặc định chụp above-the-fold (viewport 900) trừ `--full-page`;
  nhiễu antialiasing ±1 channel dưới tải cao nằm trong tolerance.
- W1: family PR-walkthrough đã landed trên platform-core qua `27aa18a`;
  vocabulary `WALK_*` có consumer thật trong `src/domain/types/pr-walkthrough.ts`
  (khối import từ `codes.ts`). Suite green độc lập trên `va/w1-impl` (`0514aef`):
  578/578 tests, lint + typecheck xanh, smoke build thật trên real range với
  `validate` exit 0.
- Consolidation đã đóng: 4 hằng từng trùng (`VA-RESEARCH-URL-UNREACHABLE`,
  `VA-INV-EXPERIMENT-HYPOTHESIS-UNKNOWN`, `VA-INV-ROOTCAUSE-NOT-CONFIRMED`,
  `VA-INV-TIMELINE-ORDER`) đã single-source về `codes.ts` từ `f44fce7`;
  `claim-evidence.ts` không còn khai báo trùng (đã xác minh rg zero hit).

## 5. Roadmap

Các bước ngắn, theo thứ tự ưu tiên quan sát được; không mục nào là cam kết
đã duyệt ngoài W1.

1. ~~Land W1~~ — Đã xong: `27aa18a` đăng ký adapter `git-pr`, type
   `pr-walkthrough`, renderer html; inventory đóng vòng 25 types; research doc
   về `tools/cli/visual-artifacts/research/` qua `25b4cf6`; SKILL section qua
   `eebb2b9`.
2. ~~SKILL.md assembly~~ — Đã xong: `b1d2194` áp toàn bộ draft của W4 và các
   family khác; `eebb2b9` bổ sung section `pr-walkthrough` của W1 (25 types /
   12 sources).
3. W-QA extension sang family mới: `a11y` command vốn type-agnostic nên chỉ
   cần fixture + golden mới cho từng type (recipe ở wqa-notes.md); cân nhắc thêm
   các type document-like (research/investigation/engineering reports) vào
   `REQUIRE_H1_ARTIFACT_TYPES`.
4. ~~Codes consolidation~~ — Đã xong: `f44fce7` single-source toàn bộ hằng
   `VA-*` về `codes.ts`, bỏ khai báo trùng trong `claim-evidence.ts`
   (61 chuyển + 8 gộp).
5. Các deferred kèm trigger đã chốt: `integration-map` standalone (khi có
   contract source: OpenAPI/AsyncAPI/proto), `iac-inventory` adapter (khi iac
   mang topology máy đọc được), sequence diagram, TTS + transcription,
   cross-machine video qua `--docker`, khối `diagram` của learning, clickable
   citations (đổi validator + CSP), evidence chips cho W4 types (khi có named
   consumer).
6. Publishing/distribution: hiện là non-responsibility của CLI; seam hiện có
   là slug store + sidecar (`.visuals-artifacts`, override bằng
   `VA_ARTIFACTS_DIR`). Quyết định câu chuyện distribution (ai tiêu thụ
   artifact, lưu ở đâu, chia sẻ thế nào) là open question chưa có chủ sở hữu.

## 6. Sources

- In-repo, đã commit: `research/w4-arch-viz.md`, `research/skill-w4.md`
  (commit `b9e7d14` / merged `b5eca36`);
  `tools/cli/visual-artifacts/research/wqa-notes.md` (commit `e3e623f`);
  `tools/cli/visual-artifacts/research/w1-pr-walkthrough.md` (gốc `0514aef`
  trên `va/w1-impl`, chuyển về path chuẩn qua `25b4cf6`);
  `tools/cli/visual-artifacts/research/w1-build-notes.md` (commit `27aa18a`);
  `.agents/skills/visual-artifacts/SKILL.md`;
  `tools/cli/visual-artifacts/project.json` (metadata responsibilities/
  non-responsibilities).
- Workstream notes chưa commit (nội dung được workstream xác nhận, cần commit
  để trích dẫn lâu dài): `research/w2-eng-reports.md` (va/w2-impl),
  `research/w3-research-reports.md` (va/w3-impl), `research/w5-learning.md`
  (va/w5-impl), `research/w6-video.md` (va/w6-impl),
  `research/w7-design-ui.md` (va/w7-impl).
- Draft SKILL của W1 vẫn tracked tại `research/skill-w1.md` (commit
  `27aa18a`, cùng `research/w1-smoke-interpretation.json` là input của smoke
  build); nội dung draft đã hợp nhất vào `.agents/skills/visual-artifacts/
SKILL.md` qua `eebb2b9` — giữ lại làm bản ghi gốc của W1.
- Code nền `2b80341`: `tools/cli/visual-artifacts/src/**` (đặc biệt
  `src/index.ts`, `src/domain/{registry,types,build,evidence,evidence-probe-fs,
sidecar,artifact-storage,html,canonical,codes,engineering-report,
claim-evidence,component-compiler}.ts`, `src/commands/build.ts`,
  `src/validators/html.ts`, `src/renderers/{html-document,engineering-report-html,
shared/*}.ts`, `src/sources/*`).
- Commit mối: `6f948dc` (W4 types), `8d72c65` (W2 types + renderer),
  `22d3ef1` (W3 types), `1874b6e` (W5 family), `9146c2b` (tách shared evidence
  gate), `d625300` (storyboard compiler), `3eb0a3a` (W7 dual-mode),
  `9c4b8f9` (`@vue/server-renderer` devDependency), `844b7f0` + `2b80341`
  (wire source argument contract + đăng ký toàn bộ family),
  `dc5b359` (probe git env), `e180720` (devtools git env scrubbing).
