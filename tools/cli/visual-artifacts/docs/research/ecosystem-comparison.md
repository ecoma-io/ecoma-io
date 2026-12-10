# Ecosystem Comparison: Developer Visualization Tools

## Executive summary

Báo cáo này so sánh Ecoma Visual Artifacts với bốn hệ thống visualization/architecture tool bên ngoài: Archify, Understand Anything, Floorplan và CodeFlow. Mục tiêu là xác định hệ thống nào đã giải quyết bài toán tương tự, phần nào đáng adopt, phần nào nên defer hoặc reject, và công nghệ bổ sung nào cần cho các khoảng trống mà bốn hệ thống trên không phủ.

Phương pháp: đọc trực tiếp README, schema, tài liệu contract và metadata GitHub của từng repository tại thời điểm 2026-12-10; đối chiếu với code và tài liệu hiện có của Ecoma tại HEAD `8b3fc2e` trên branch `sabrefish`. Mọi con số star, license và version là snapshot, sẽ thay đổi theo thời gian. Không có benchmark nào được chạy; báo cáo chỉ mô tả năng lực đã được công bố trong tài liệu và code công khai.

Kiểm chứng lại bằng GitHub REST API ngày 2026-12-10 (review độc lập của người viết báo cáo, không phải subagent): cả bốn repository, license và version khớp với bảng; star hiện tại là Archify 107.191, Understand Anything 96.055, Floorplan 7.848, CodeFlow 5.934; CodeFlow trả về danh sách release rỗng. Hai tuyên bố không kiểm chứng được đã bị xoá khỏi báo cáo: CLI `storybook tools docs …` và tuỳ chọn `repro` của Remotion.

Kết luận ngắn: Ecoma không cạnh tranh ở năng lực phân tích code, mà ở artifact lifecycle — schema hóa payload, registry theo cặp `(typeId, formatId)`, validator cho output, sidecar fingerprint và drift detection. Archify là hệ thống gần Ecoma nhất về delivery contract và provenance; Floorplan gần nhất về pipeline file-based có validation; Understand Anything mạnh nhất về knowledge graph và incremental analysis; CodeFlow yếu nhất về artifact contract vì phân tích hoàn toàn trong browser và không có IR được version hóa.

Bốn khoảng trống được xác định cho Ecoma: evidence resolution cho report, HTML runtime isolation, machine-readable design-system catalog, và artifact composition. Bốn công nghệ bổ sung được chọn tương ứng: SARIF 2.1.0, HTML `sandbox` (iframe attribute và CSP directive), Storybook Component Story Format, và OCI Artifacts/Referrers API. Video determinism được giữ làm follow-up nội bộ, không gắn với công nghệ ngoài nào trong phạm vi báo cáo này.

## Comparison matrix

| System              | Định vị chính                                                         | Artifact / IR model                                                                                                                                         | Validation và provenance                                                                                                                                                                     | Extension points                                                                                            | Output, license, snapshot                                                                                        |
| ------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Archify             | Agent Skill kèm Node CLI sinh diagram và explainer cho codebase       | Typed JSON IR, 10 kiểu diagram cùng explainer/pr-pack/story-choreography; mỗi schema có `schema_version` và `$defs` dùng chung                              | ajv draft 2020-12 standalone, strict và allErrors; kiểm tra layout ở renderer; chuỗi deliver/check/browser-check/visual-check; sidecar sha256 cho specification và artifact; lock và journal | Schema theo từng kiểu artifact; renderer theo kiểu; locale catalog; brand catalog; cross-HTML drilldown     | HTML self-contained; export PNG/WebM/MP4; Apache-2.0; 107.191 star; v3.3.5                                       |
| Understand Anything | Claude Code plugin đa nền tảng xây knowledge graph cho codebase       | `.ua/knowledge-graph.json` với Zod schema; node/edge có layer, tour, domain; 38 edge type thuộc 9 nhóm                                                      | Zod parse, sanitize alias và kiểm tra referential integrity; fingerprint để chạy incremental; không có provenance trên byte output                                                           | Framework/parser registry; plugin registry; MCP server; graph JSON commit được                              | Dashboard qua local viewer server; graph JSON; MIT; 96.055 star; v2.9.8                                          |
| Floorplan           | Plugin cho Claude Code/Codex sinh app map và blueprint                | `architecture.json`, `descriptions/*.json`, `graph.json`, `plan.json`, `recent-work.json`; không công bố `schema_version` cho toàn bộ                       | Validate từng field khi build, có gợi ý did-you-mean; masking secret; fingerprint hai tầng; không có hash output hay receipt                                                                 | `workflow.json` mô tả pipeline; `references/schema.md`; script Node thuần; local server                     | `index.html` self-contained kèm local server; export HTML; MIT; 7.848 star; v0.11.0                              |
| CodeFlow            | Web app, CLI và GitHub Action phân tích codebase trong browser        | Không có IR được version hóa; analysis object sống trong browser; export JSON report; card history JSON                                                     | Analyzer dùng heuristic; không schema, không provenance, không validation gate                                                                                                               | Không có plugin API; dependency vendored và pin SHA-256; GitHub Action inputs; CLI flags                    | Browser-only, share link chạy lại analysis; export JSON/SVG/PDF/Markdown/text; MIT; 5.934 star; không có release |
| Ecoma               | CLI và Agent Skill sinh artifact có lifecycle, dùng cho review nội bộ | Artifact Model wrapper `{schema_version, artifact_type, payload}`; hiện có codebase-map, report (working tree) và video; registry theo `(typeId, formatId)` | ajv cho payload; output validator cho HTML/MP4 và ffprobe; canonical CSP kèm sink scan; sidecar `output_sha256` và `source_fingerprints`; staged publication                                 | Registry cho artifact type, renderer, validator và source adapter; payload schema version; kind enum; skill | HTML standalone và MP4; sidecar `.va.json`; nội bộ, không publish; HEAD `8b3fc2e`, report còn ở working tree     |

## Archify

### Identity

Canonical repository: <https://github.com/tt-a1i/archify>. Tại snapshot: Apache-2.0, 107.191 star, version mới nhất v3.3.5 (published 2026-12-06). Đây là repository gốc, không phải fork; tài liệu trong repo mô tả một Agent Skill kèm Node CLI, không phải web app độc lập.

### What it is

Archify tạo diagram và explainer cho codebase từ một typed JSON IR. Điểm mạnh không nằm ở thuật toán phân tích code, mà ở việc chuẩn hóa đầu vào thành JSON có schema, render ra HTML self-contained, rồi kiểm tra output bằng nhiều tầng trước khi giao. Hệ thống có 10 kiểu diagram, cùng các artifact dạng explainer, pr-pack và story-choreography.

### Artifact / IR model

Mỗi kiểu diagram có JSON schema riêng, có `schema_version` và dùng chung `$defs`. Schema được validate bằng ajv draft 2020-12 ở chế độ standalone, strict và allErrors, nghĩa là lỗi được báo đầy đủ thay vì dừng ở lỗi đầu tiên. Renderer nhận JSON đã validate và sinh HTML; sau đó layout được kiểm tra lại để tránh tràn hoặc chồng lấn. Đây là mô hình hai lớp: semantic validation ở schema và geometric validation ở renderer.

### Implemented capabilities

Các năng lực đáng chú ý gồm: 10 kiểu diagram; cross-HTML drilldown giữa các trang; locale catalog và brand catalog; chuỗi delivery gồm deliver, check, browser-check và visual-check; sidecar provenance chứa sha256 của specification và artifact; lock và journal cho quá trình giao; story video. browser-check và visual-check cho thấy hệ thống không chỉ tin vào schema mà còn kiểm tra artifact trong môi trường thật.

### Contract and extension points

Extension point nằm ở schema theo kiểu artifact, renderer theo kiểu, locale catalog, brand catalog và cơ chế drilldown. Đây là các điểm mở rộng có contract rõ ràng, không phải hook tùy ý. Cách tổ chức này phù hợp với Ecoma vì cùng dùng registry và cùng tách payload khỏi renderer.

### Limitations

Bề mặt schema lớn: 10 kiểu diagram cộng nhiều artifact phụ tạo ra chi phí bảo trì đáng kể. Hệ thống gắn chặt với Node CLI và quy trình delivery riêng, khó nhúng vào một pipeline khác nếu không mang theo lock/journal. Phần video dùng công nghệ browser để encode, nên phụ thuộc runtime browser và không phù hợp với môi trường chỉ có ffmpeg. Tài liệu không công bố benchmark về độ chính xác của layout hay chất lượng diagram.

### Adopt / not adopt for Ecoma

Adopt có chọn lọc: mô hình evidence gắn với repository và commit cho report; cách tách semantic validation khỏi output validation; sidecar chứa sha256 của cả specification lẫn artifact. Ecoma đã có `output_sha256` và `source_fingerprints`, nhưng chưa có hash cho payload đã submit, nên đây là phần có thể bổ sung khi report trở thành artifact chính thức.

Không adopt: toàn bộ bộ 10 schema, lock/journal delivery, và story video dựa trên browser. Ecoma không có consumer cho 10 kiểu diagram, và thêm schema khi chưa có consumer sẽ vi phạm nguyên tắc giải quyết đúng phạm vi. Lock/journal chỉ cần khi có nhiều writer hoặc publish lên registry, hiện chưa có.

### Evidence

- <https://github.com/tt-a1i/archify>
- <https://github.com/tt-a1i/archify/blob/main/archify/schemas/README.md>
- <https://github.com/tt-a1i/archify/blob/main/archify/references/delivery-contract.md>

## Understand Anything

### Identity

Canonical repository: <https://github.com/Egonex-AI/Understand-Anything>. Tại snapshot: MIT, 96.055 star, version mới nhất v2.9.8. Có một fork cũ `jaccas/understand-anything` từng được nhắc trong tài liệu nội bộ; fork này không phải upstream và không được dùng làm nguồn. Độ tin cậy định danh cao vì repo upstream có plugin manifest, schema và release trùng khớp.

### What it is

Understand Anything là plugin cho Claude Code và các agent khác, xây knowledge graph của codebase qua pipeline nhiều agent. Hệ thống kết hợp tree-sitter để parse cấu trúc với LLM để bổ sung ngữ nghĩa, rồi lưu kết quả vào `.ua/knowledge-graph.json`. Kèm theo là viewer dashboard chạy local và MCP server để agent khác truy vấn graph.

### Artifact / IR model

IR là một file JSON duy nhất, được định nghĩa bằng Zod. Graph có node và edge với 38 edge type thuộc 9 nhóm, cùng các khái niệm layer, tour và domain. Zod schema đóng vai trò contract; alias được sanitize và referential integrity được kiểm tra để tránh edge trỏ tới node không tồn tại. Fingerprint được dùng để chạy incremental, tức là chỉ phân tích lại phần thay đổi.

### Implemented capabilities

Năng lực chính gồm: multi-agent pipeline; knowledge graph có layer và tour; incremental analysis dựa trên fingerprint; MCP server cho agent khác; viewer dashboard local; graph JSON có thể commit vào repo. Điểm mạnh nhất là mô hình graph giàu ngữ nghĩa và khả năng tái sử dụng graph ngoài viewer.

### Contract and extension points

Extension point gồm framework/parser registry, plugin registry, MCP server và bản thân graph JSON. Vì graph là JSON có schema, consumer bên ngoài có thể đọc mà không cần chạy lại pipeline. Đây là contract mạnh hơn CodeFlow và gần với cách Ecoma tách payload khỏi renderer.

### Limitations

LLM nằm trong critical path của pipeline, nên kết quả phụ thuộc model, prompt và ngữ cảnh; không có gì đảm bảo graph ổn định giữa các lần chạy nếu input không đổi. Hệ thống không tạo artifact HTML self-contained cho report hay review; viewer là local server, không phải file giao được. Không có provenance trên byte output, không có output validator kiểu HTML/MP4, và không có cơ chế drift detection theo artifact.

### Adopt / not adopt for Ecoma

Adopt có chọn lọc: sanitize alias và kiểm tra referential integrity cho các ID trong report; fingerprint để incremental khi graph trở thành input của artifact; mô hình MCP server để agent khác đọc artifact metadata. Ecoma hiện chưa có alias map hay kiểm tra tham chiếu giữa finding và evidence, nên đây là phần có thể học.

Không adopt: đưa LLM vào critical path của artifact generation, và dùng local viewer server làm artifact. Ecoma cần artifact tất định, mở được offline, nên LLM chỉ nên là input do người dùng cung cấp hoặc bước enrichment tách biệt, không nằm trong build path.

### Evidence

- <https://github.com/Egonex-AI/Understand-Anything>
- <https://github.com/Egonex-AI/Understand-Anything/blob/main/understand-anything-plugin/packages/core/src/schema.ts>
- <https://github.com/jaccas/understand-anything> (fork cũ, chỉ dùng để đối chiếu định danh)

## Floorplan

### Identity

Canonical repository: <https://github.com/haydenschmitty/floorplan>. Tại snapshot: MIT, 7.848 star, version mới nhất v0.11.0. Độ tin cậy định danh cao: README mô tả plugin cho Claude Code/Codex, có `workflow.json` và local server trùng khớp với tài liệu.

### What it is

Floorplan sinh app map và blueprint cho codebase. Pipeline gồm nhiều bước ghi ra file trung gian, validate từng bước, rồi dựng HTML self-contained kèm local server để xem. Hệ thống có các view health, screens, recent work, Ask và blueprint.

### Artifact / IR model

Các file chính gồm `architecture.json`, `descriptions/*.json`, `graph.json`, `plan.json` và `recent-work.json`. Không có `schema_version` công bố cho toàn bộ artifact; contract nằm ở `references/schema.md` và ở code validate. `graph.json` được dựng cho layout, còn `workflow.json` mô tả pipeline và là điểm mở rộng chính.

### Implemented capabilities

Năng lực chính gồm: validate từng field khi build với gợi ý did-you-mean; masking secret trước khi ghi output; fingerprint hai tầng; layout bằng ELK chạy trong browser; local server; các view health, screens, recent work, Ask và blueprint; export HTML. Điểm mạnh là pipeline file-based rõ ràng và thông báo lỗi thân thiện.

### Contract and extension points

Extension point gồm `workflow.json`, `references/schema.md` và các script Node thuần. Vì pipeline là file-based, từng bước có thể thay thế tương đối độc lập. Tuy nhiên contract không được version hóa như Archify hay Ecoma, nên thay đổi schema có thể làm hỏng consumer mà không có dấu hiệu rõ ràng.

### Limitations

Layout chạy bằng ELK trong browser, nên kết quả phụ thuộc runtime browser và không tất định tuyệt đối giữa các môi trường. Không có hash output hay receipt, không có provenance cho từng finding. Một số view như Ask phụ thuộc local server và LLM, không phù hợp với artifact offline. Dữ liệu cá nhân và recent work nằm trong thư mục riêng, không commit, nên khó tái lập trên máy khác.

### Adopt / not adopt for Ecoma

Adopt có chọn lọc: validate từng field với gợi ý did-you-mean cho payload report; masking secret cho evidence detail; fingerprint hai tầng nếu sau này Ecoma cần incremental analysis; mô hình `workflow.json` nếu pipeline có nhiều bước và cần thay thế từng bước.

Không adopt: layout ELK trong browser cho artifact cần tất định, local server làm artifact, và Ask bar phụ thuộc LLM. Ecoma đã chọn render HTML tĩnh với layout tính trước, nên giữ nguyên hướng đó.

### Evidence

- <https://github.com/haydenschmitty/floorplan>
- <https://github.com/haydenschmitty/floorplan/blob/main/docs/how-it-works.md>
- <https://github.com/haydenschmitty/floorplan/blob/main/docs/project-files.md>

## CodeFlow

### Identity

Canonical repository được chọn: <https://github.com/braedonsaunders/codeflow>. Tại snapshot: MIT, 5.934 star, không có release. Độ tin cậy định danh trung bình vì tên "CodeFlow" được nhiều dự án dùng. Các ứng viên khác đã kiểm tra và loại: `raviattrash-pro/codeflow-studio`, `cutehackers/codeflow`, `AKSarav/CodeFlowMap`, `RTinkslinger/codeflow`. Lý do chọn repo này: topic architecture, codebase-visualization và single-file khớp với mô tả "developer/architecture visualization", README mô tả browser-only analysis, D3 graph và GitHub Action card.

### What it is

CodeFlow là web app kèm CLI và GitHub Action phân tích codebase ngay trong browser. Người dùng mở repo hoặc upload code, hệ thống dựng graph bằng D3 và hiển thị các view health, blast radius, security và patterns. Kết quả có thể export và có thể chia sẻ qua link chạy lại analysis.

### Artifact / IR model

Không có IR được version hóa. Analysis object sống trong browser trong suốt phiên; export JSON report là snapshot, không phải contract có schema công bố. Card history được lưu thành JSON nhưng chỉ phục vụ UI. Không có `schema_version`, không có registry theo artifact type, không có payload schema.

### Implemented capabilities

Năng lực chính gồm: phân tích browser-only; D3 graph; health score; blast radius; security view; patterns; export JSON, SVG, PDF, Markdown và text; GitHub Action card; dependency vendored và pin SHA-256. Điểm mạnh là trải nghiệm nhanh, không cần cài đặt, và có export đa định dạng.

### Contract and extension points

Gần như không có plugin API. Extension point chỉ là GitHub Action inputs và CLI flags. Dependency được vendored và pin SHA-256, phù hợp cho single-file distribution nhưng không tạo ra contract cho bên thứ ba. Đây là khác biệt căn bản so với Ecoma, nơi registry và payload schema là contract công khai trong repo.

### Limitations

Phân tích dùng heuristic, không có schema hay provenance, nên không thể tái lập chính xác kết quả hoặc xác minh một finding. Security view không có evidence resolution kiểu file/line/commit. Không có output validator, không có drift detection, không có sidecar. Browser-only nghĩa là kết quả phụ thuộc môi trường và không phù hợp cho CI gate cần artifact tất định.

### Adopt / not adopt for Ecoma

Adopt có chọn lọc: cấu trúc nội dung của report — health, blast radius, ownership, security finding — như gợi ý cho payload report; cách pin dependency bằng SHA-256 như một thực hành supply chain. Ecoma đã pin dependency qua lockfile, nên phần này không cần thêm.

Không adopt: phân tích browser-only, security scanner heuristic không có evidence, và export-only report. Ecoma cần artifact có thể validate và drift-detect, nên report phải đi qua schema và validator như mọi artifact khác.

### Evidence

- <https://github.com/braedonsaunders/codeflow>
- <https://github.com/braedonsaunders/codeflow/blob/main/card/README.md>
- <https://codeflow-five.vercel.app>

## Ecoma Visual Artifacts

### Identity

Project nội bộ `visual-artifacts-cli` tại `tools/cli/visual-artifacts`. HEAD được đối chiếu là `8b3fc2e` trên branch `sabrefish`. Tại HEAD, project có codebase-map và video; report là thay đổi trong working tree, chưa commit, nên mọi kết luận về report được ghi rõ là "working tree".

### What it is

Ecoma Visual Artifacts là CLI và Agent Skill sinh artifact trực quan từ source data. Pipeline gồm Source Data, Source Adapter, Artifact Model, Renderer, Standalone Output và Validator. CLI có các lệnh build, validate, inspect và list; artifact được lưu theo slug cùng sidecar `.va.json`.

### Artifact / IR model

Artifact Model là wrapper `{schema_version, artifact_type, payload}`. Registry key theo cặp `(typeId, formatId)`. Hiện có ba artifact type: `codebase-map` với payload schema v2 và output HTML; `report` với payload schema v1 và output HTML, có evidence ref; `video` với payload schema v1 và output MP4. Sidecar chứa `output_sha256`, `source_fingerprints`, `sources`, `formats` và block `render` tùy chọn.

### Implemented capabilities

Năng lực chính gồm: schema hóa payload bằng ajv; registry cho type/renderer/validator; output validator cho HTML và MP4, dùng ffprobe cho video; canonical CSP kèm sink scan; staged publication để tránh ghi dở; version guard; drift detection dựa trên fingerprint; exit code 0/1/2 phân biệt thành công, lỗi validation và lỗi runtime.

Report trong working tree có `EvidenceRef` với các kind file, commit, command, url, artifact và observation; `ReportFinding` có severity, status, confidence, summary, impact, resolution, tags và evidence. Validation hiện chỉ kiểm tra hình dạng: file phải có path, commit phải là hex sha, url phải là http(s), finding resolved phải có resolution, id phải unique. Chưa có bước resolve evidence với filesystem hay git.

### Contract and extension points

Extension point gồm registry cho artifact type, renderer, validator và source adapter; payload schema version; các enum kind; và skill mô tả cách agent dùng CLI. Đây là contract nội bộ nhưng có cấu trúc, cho phép thêm artifact type mà không sửa pipeline lõi.

### Limitations

Chưa có composition giữa các artifact; chưa resolve evidence; HTML chỉ được bảo vệ bằng static validation và CSP, không có runtime isolation; chưa có machine-readable design-system catalog; chưa có browser/a11y/visual regression tự động; source intelligence còn nằm lẫn trong nx-graph adapter. Video chỉ được đảm bảo tất định trên cùng một máy, chưa có contract cross-machine.

> Cập nhật trạng thái sau review (cùng ngày): hai gap trong danh sách trên đã đóng một phần — evidence resolution cho report qua content check (DEC-0016) và nửa token của design-system catalog qua adapter `ui-foundation` (DEC-0017); nửa component catalog và các gap còn lại giữ nguyên trạng thái defer.

### Repository evidence

- `tools/cli/visual-artifacts/docs/architecture.md`
- `tools/cli/visual-artifacts/docs/design/contracts.md`
- `tools/cli/visual-artifacts/docs/design/domain-model.md`
- `tools/cli/visual-artifacts/src/domain/types/report.ts`
- `tools/cli/visual-artifacts/src/domain/types.ts`
- `tools/cli/visual-artifacts/src/index.ts`
- `tools/cli/visual-artifacts/docs/review/baseline-inventory.md`

## Gap analysis

Bảng dưới đây map từng khoảng trống của Ecoma với hệ thống hoặc công nghệ đã giải quyết, kèm đề xuất và điều kiện kích hoạt. Cột "trigger" quan trọng: không adopt trước khi có consumer thật, để tránh thêm bề mặt bảo trì vô ích.

| Gap                              | Hiện trạng Ecoma                                                                  | Hệ thống/công nghệ liên quan                                                                                   | Đề xuất                                                                                                                                    | Trigger                                                       |
| -------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Evidence resolution              | `EvidenceRef` chỉ validate hình dạng, không kiểm tra file/line/commit/url tồn tại | SARIF 2.1.0 với `physicalLocation`, `fingerprints`, `codeFlows`; Archify gắn evidence với repository và commit | Resolve evidence ở build time: file tồn tại, line trong range, commit reachable, url kiểm tra opt-in; thêm fingerprint ổn định cho finding | Report đầu tiên được dùng làm review gate                     |
| HTML runtime isolation           | Static validation và canonical CSP, không có sandbox                              | iframe `sandbox` attribute; CSP `sandbox` directive                                                            | Bọc artifact trong viewer dùng `iframe sandbox="allow-scripts"` không kèm `allow-same-origin`; giữ artifact gốc không đổi                  | Mở artifact từ nguồn không tin cậy hoặc nhúng vào web UI      |
| Design-system catalog            | Không có catalog machine-readable                                                 | Storybook CSF 4 (typed, versioned component metadata)                                                          | Sinh catalog từ CSF khi có consumer cần đọc component metadata                                                                             | UI platform hoặc artifact design-system cần dữ liệu component |
| Artifact composition             | Không có tham chiếu giữa artifact                                                 | Archify cross-HTML drilldown; OCI `subject` và Referrers API                                                   | Nếu cần, dùng manifest local trước; chỉ dùng OCI khi có registry thật                                                                      | Có artifact cần trỏ tới artifact khác                         |
| Video determinism                | Tất định trên cùng máy theo DEC-0002; chưa có cross-machine                       | Không có công nghệ ngoài nào được chọn trong phạm vi 4 công nghệ                                               | Giữ contract same-machine; ghi follow-up cross-machine khi có nhu cầu                                                                      | Cần tái lập video trên máy khác hoặc CI khác                  |
| Source intelligence              | `nx-graph` adapter vừa scan vừa map                                               | Floorplan tách pipeline file-based; Understand Anything tách parser và graph                                   | Tách scanner và mapper khi artifact thứ hai cần cùng graph                                                                                 | Artifact thứ hai tiêu thụ cùng source graph                   |
| Browser/a11y/visual verification | Không có kiểm tra tự động                                                         | Archify browser-check và visual-check                                                                          | Thêm output validator tùy chọn khi HTML phức tạp hơn                                                                                       | HTML có interaction hoặc layout dễ vỡ                         |

### Evidence resolution

Đây là khoảng trống quan trọng nhất. Report hiện có evidence nhưng evidence chưa được kiểm chứng, nên một finding có thể trích dẫn file không tồn tại hoặc commit không reachable mà vẫn build thành công. SARIF giải quyết đúng bài toán này ở mức dữ liệu: `physicalLocation` mô tả file và region, `fingerprints` tạo identity ổn định cho result, `codeFlows` mô tả luồng. Ecoma không cần adopt toàn bộ SARIF; chỉ cần học ba ý tưởng: resolve vị trí, fingerprint ổn định, và mô tả luồng khi finding phức tạp.

### HTML runtime isolation

Artifact HTML là standalone và mở offline. Canonical CSP đã chặn network, form, object và base, nhưng script inline vẫn chạy với origin của file. Nếu artifact đến từ nguồn không tin cậy, script có thể đọc dữ liệu trong cùng origin. Cách rẻ nhất là viewer bọc artifact trong iframe có `sandbox="allow-scripts"` và không có `allow-same-origin`, hoặc dùng CSP `sandbox` directive. Không cần sửa artifact gốc, nên không phá contract hiện tại.

### Design-system catalog

Ecoma đã có Storybook tại `tools/workbenches/storybook` và `ui-foundation`, nhưng chưa có catalog machine-readable để artifact đọc. Storybook CSF 4 cung cấp metadata component có kiểu và có version của format, nên catalog có thể sinh từ story thay vì viết tay. Cách đọc catalog cụ thể chưa được xác minh trong đợt này và chỉ cần chốt khi có consumer. Hiện chưa có consumer, nên defer là hợp lý; adopt bây giờ sẽ tạo thêm pipeline không ai dùng.

### Artifact composition

Ecoma chưa có cách để một artifact trỏ tới artifact khác. Archify giải quyết bằng cross-HTML drilldown; OCI giải quyết bằng `subject` descriptor và Referrers API. Với Ecoma, một manifest local là đủ nếu chỉ cần liên kết trong cùng workspace; OCI chỉ đáng dùng khi có registry thật và cần phân phối. Defer cho đến khi có nhu cầu cụ thể.

### Video determinism

Video hiện được đảm bảo tất định trên cùng một máy theo DEC-0002. Không có hệ thống nào trong bốn hệ thống trên cung cấp contract cross-machine. Không công nghệ ngoài nào trong phạm vi báo cáo được chọn cho khoảng trống này, vì chưa có bằng chứng công bố về tất định byte-for-byte qua nhiều môi trường. Giữ nguyên contract hiện tại và ghi follow-up khi có nhu cầu tái lập trên CI khác.

## Additional technologies for uncovered gaps

Bốn công nghệ dưới đây được chọn vì mỗi công nghệ map vào một khoảng trống mà bốn hệ thống trên không phủ đầy đủ. Không thêm công nghệ thứ năm để giữ phạm vi đúng yêu cầu.

### SARIF 2.1.0

SARIF là định dạng trao đổi kết quả phân tích tĩnh. Schema 2.1.0 định nghĩa `physicalLocation` với artifact location và region, `fingerprints` là tập string tạo identity ổn định cho result, `codeFlows` mô tả luồng thực thi, và `ruleId` liên kết finding với rule. Đây chính là những gì Ecoma report thiếu: vị trí kiểm chứng được, identity ổn định qua các lần chạy, và mô tả luồng khi finding không nằm gọn trong một dòng.

Áp dụng cho Ecoma: không thay `ReportPayload` bằng SARIF, vì SARIF là format trao đổi chứ không phải payload của report. Chỉ adopt các field ý tưởng: thêm `fingerprint` cho finding, resolve `path` và `line` khi build, và thêm `flow` tùy chọn cho finding phức tạp. Cách này giữ report dễ đọc cho người và vẫn machine-readable.

Bằng chứng: <https://github.com/oasis-tcs/sarif-spec> và <https://github.com/oasis-tcs/sarif-spec/blob/main/sarif-2.1/schema/sarif-schema-2.1.0.json>.

### HTML sandbox: iframe sandbox attribute and CSP sandbox directive

MDN mô tả `sandbox` attribute trên iframe là cơ chế sandbox toàn bộ executable content, và CSP `sandbox` directive áp dụng cùng mô hình cho document. Đây là công nghệ chuẩn, không cần dependency, và giải quyết đúng khoảng trống runtime isolation của Ecoma.

Áp dụng cho Ecoma: thêm viewer wrapper tùy chọn bọc artifact trong iframe có `sandbox="allow-scripts"` và không có `allow-same-origin`; có thể kèm CSP `sandbox` trong document wrapper. Không sửa artifact gốc, không thêm dependency, không phá contract HTML hiện tại. Đây là thay đổi nhỏ nhất giải quyết được rủi ro.

Bằng chứng: <https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe> và <https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox>.

### Storybook Component Story Format (CSF)

CSF 4 là format chuẩn hóa và có kiểu cho metadata component trong Storybook. Ecoma đã có Storybook và `ui-foundation`, nên chi phí adopt thấp về hạ tầng; chi phí thật nằm ở việc duy trì catalog và consumer. Cách đọc metadata bằng công cụ (CLI hay file index do build sinh ra) chưa được xác minh trong đợt này; chỉ cần chốt khi adopt.

Áp dụng cho Ecoma: defer. Chỉ adopt khi có artifact hoặc UI platform cần đọc component metadata. Khi đó, sinh catalog từ CSF và lưu thành artifact type riêng, không nhúng vào codebase-map.

Bằng chứng: <https://github.com/storybookjs/storybook> và <https://storybook.js.org/docs/api/csf>.

### OCI Artifacts and Referrers API

OCI Artifacts repository đã archived; guidance được chuyển vào image-spec. Manifest có `artifactType` cho artifact không phải container image, và `subject` descriptor trỏ tới manifest khác. `subject` được Referrers API dùng để liệt kê các manifest tham chiếu tới một digest. Đây là mô hình composition chuẩn, có content addressing.

Áp dụng cho Ecoma: defer. Ecoma chưa có registry và chưa cần phân phối artifact qua registry. Nếu chỉ cần liên kết artifact trong workspace, một manifest local với sha256 là đủ và rẻ hơn nhiều. Chỉ adopt OCI khi có registry thật và cần phân phối cross-repo.

Bằng chứng: <https://github.com/opencontainers/artifacts> (archived), <https://github.com/opencontainers/image-spec/blob/main/manifest.md> và <https://github.com/opencontainers/distribution-spec/blob/main/spec.md#enabling-the-referrers-api>.

## Adopt / defer / reject

| Quyết định | Hạng mục                                                     | Nguồn                          | Lý do                                                        | Điều kiện                                            |
| ---------- | ------------------------------------------------------------ | ------------------------------ | ------------------------------------------------------------ | ---------------------------------------------------- |
| Adopt      | Resolve evidence cho report: file, line, commit, fingerprint | SARIF; Archify                 | Report hiện chỉ validate hình dạng, evidence chưa kiểm chứng | Report đầu tiên dùng làm review gate                 |
| Adopt      | Viewer wrapper với iframe sandbox và CSP sandbox             | MDN                            | Giải quyết runtime isolation mà không sửa artifact gốc       | Mở artifact từ nguồn không tin cậy hoặc nhúng web UI |
| Defer      | Machine-readable design-system catalog từ CSF 4              | Storybook                      | Chưa có consumer; chi phí duy trì catalog chưa đáng          | UI platform cần đọc component metadata               |
| Defer      | Artifact composition manifest, có thể theo OCI `subject`     | Archify; OCI                   | Chưa có registry; manifest local đủ cho nhu cầu hiện tại     | Có artifact trỏ tới artifact khác                    |
| Defer      | Cross-HTML drilldown                                         | Archify                        | Hữu ích nhưng chưa có nhiều artifact để liên kết             | Có từ hai artifact trở lên trong cùng bộ             |
| Defer      | MCP server đọc artifact metadata                             | Understand Anything            | Chưa có agent khác cần truy vấn                              | Có consumer MCP thật                                 |
| Defer      | Browser/a11y/visual regression cho HTML                      | Archify                        | HTML hiện đơn giản; kiểm tra tự động chưa tương xứng chi phí | HTML có interaction hoặc layout dễ vỡ                |
| Defer      | Tách scanner và mapper khỏi nx-graph adapter                 | Floorplan; Understand Anything | Chưa có artifact thứ hai dùng cùng graph                     | Artifact thứ hai tiêu thụ cùng source graph          |
| Reject     | LLM trong critical path của build                            | Understand Anything; Floorplan | Phá tính tất định và khả năng tái lập của artifact           | Không áp dụng                                        |
| Reject     | Phân tích codebase trong browser                             | CodeFlow                       | Không phù hợp CI gate, không có artifact contract            | Không áp dụng                                        |
| Reject     | Local server làm artifact, kèm Ask bar                       | Floorplan                      | Artifact phải offline và self-contained                      | Không áp dụng                                        |
| Reject     | Mở rộng bộ 10 schema diagram                                 | Archify                        | Không có consumer, tăng bề mặt bảo trì                       | Không áp dụng                                        |
| Reject     | Delivery lock và journal                                     | Archify                        | Chưa có nhiều writer hoặc publish registry                   | Không áp dụng                                        |
| Reject     | Story video dựa trên browser                                 | Archify                        | Phụ thuộc runtime browser, không phù hợp ffmpeg-only         | Không áp dụng                                        |

## Evidence appendix

### Canonical URLs

Archify:

- <https://github.com/tt-a1i/archify>
- <https://github.com/tt-a1i/archify/blob/main/archify/schemas/README.md>
- <https://github.com/tt-a1i/archify/blob/main/archify/references/delivery-contract.md>

Understand Anything:

- <https://github.com/Egonex-AI/Understand-Anything>
- <https://github.com/Egonex-AI/Understand-Anything/blob/main/understand-anything-plugin/packages/core/src/schema.ts>
- <https://github.com/jaccas/understand-anything> (fork cũ, không phải upstream)

Floorplan:

- <https://github.com/haydenschmitty/floorplan>
- <https://github.com/haydenschmitty/floorplan/blob/main/docs/how-it-works.md>
- <https://github.com/haydenschmitty/floorplan/blob/main/docs/project-files.md>

CodeFlow:

- <https://github.com/braedonsaunders/codeflow>
- <https://github.com/braedonsaunders/codeflow/blob/main/card/README.md>
- <https://codeflow-five.vercel.app>
- <https://github.com/raviattrash-pro/codeflow-studio> (ứng viên khác, không chọn)
- <https://github.com/cutehackers/codeflow> (ứng viên khác, không chọn)
- <https://github.com/AKSarav/CodeFlowMap> (ứng viên khác, không chọn)
- <https://github.com/RTinkslinger/codeflow> (ứng viên khác, không chọn)

Additional technologies:

- <https://github.com/oasis-tcs/sarif-spec>
- <https://github.com/oasis-tcs/sarif-spec/blob/main/sarif-2.1/schema/sarif-schema-2.1.0.json>
- <https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe>
- <https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox>
- <https://github.com/storybookjs/storybook>
- <https://storybook.js.org/docs/api/csf>
- <https://github.com/opencontainers/artifacts>
- <https://github.com/opencontainers/image-spec/blob/main/manifest.md>
- <https://github.com/opencontainers/distribution-spec/blob/main/spec.md#enabling-the-referrers-api>

### Ecoma repository evidence

- `tools/cli/visual-artifacts/README.md`
- `tools/cli/visual-artifacts/docs/architecture.md`
- `tools/cli/visual-artifacts/docs/design/contracts.md`
- `tools/cli/visual-artifacts/docs/design/domain-model.md`
- `tools/cli/visual-artifacts/docs/design/report.md`
- `tools/cli/visual-artifacts/docs/inspiration-research.md`
- `tools/cli/visual-artifacts/docs/review/baseline-inventory.md`
- `tools/cli/visual-artifacts/src/domain/types.ts`
- `tools/cli/visual-artifacts/src/domain/types/report.ts`
- `tools/cli/visual-artifacts/src/renderers/report-html.ts`
- `tools/cli/visual-artifacts/src/index.ts`

### Unconfirmed facts

CodeFlow không có release và không công bố version, nên không thể so sánh version. Định danh CodeFlow chỉ đạt mức trung bình vì tên bị nhiều dự án dùng; báo cáo đã liệt kê các ứng viên khác để minh bạch. Archify không công bố benchmark về độ chính xác layout hay chất lượng diagram. Understand Anything không công bố số node type cụ thể trong tài liệu đã đọc; báo cáo chỉ nêu 38 edge type vì con số này có trong schema. Floorplan không công bố `schema_version` cho toàn bộ artifact. Ecoma report là thay đổi trong working tree tại thời điểm viết, chưa có trong HEAD `8b3fc2e`. Star, license và version là snapshot ngày 2026-12-10.

Hai tuyên bố trong bản nháp đã bị xoá vì không kiểm chứng được: CLI `storybook tools docs list/show` (không có trong tài liệu Storybook đã đọc) và tuỳ chọn `repro` của Remotion (không xác nhận được). Cả hai chỉ là chi tiết phụ trợ cho hạng mục defer, không đổi quyết định adopt/defer/reject. Cách sinh catalog design-system từ CSF để ngỏ cho đến khi có consumer.
