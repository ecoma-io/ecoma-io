# dbmigrate — Database Migration Manager PoC Design

PoC Go cho việc build schema artifact, phân giải baseline từ GitHub releases,
lint breaking-change trên vòng đời ba giai đoạn, và lập kế hoạch, thi hành,
theo dõi migration forward-only. PoC kiến trúc: chưa production-ready, không có
database driver thật.

Pipeline: `Build Schema → Resolve Baseline → Breaking Change Lint → Migration Plan →
Forward-only Execution → Migration Tracking`.

## Non-goals

- Không có rollback dưới mọi hình thức; sửa lỗi chỉ bằng migration forward mới.
- Không có database adapter thật, không driver dependency. Một file-backed fake
  all định chạy workflow; seam cho engine thật là interface `Database`.
- Không đăng ký Nx project riêng lẻ nào vượt ra ngoài thư mục project này và
  không sửa cấu hình workspace ngoài entry `go.work` của module.
- Không có truy cập mạng trong test; GitHub được mô phỏng bằng `httptest` và
  fake executable `gh`.

## Domain concepts

- **Schema**: tập hợp bảng; một bảng chứa các cột. Định dạng nguồn là JSON
  declarative; artifact phát hành là JSON canonical.
- **Schema format version**: `formatVersion` phải có mặt và bằng `1`; thiếu,
  `0`, hoặc giá trị khác bị từ chối lúc parse. Độc lập với số sequence
  migration.
- **Identifier grammar**: tên gốc khớp `^[a-z][a-z0-9_]*$` (bắt đầu bằng `_`
  là bất hợp pháp). Shadow state là chính xác `___` + một tên gốc hợp lệ
  (`_x`, `__x`, `____x`, `___Users` đều vô hiệu). Shadow prefix áp dụng theo
  từng object: con của bảng shadow-marked giữ tên trần.
- **Shadow deletion**: đánh dấu một object để xóa bằng cách thêm prefix `___`,
  giữ nó deployed để reader kịp chuyển đi. Tên gốc chính xác được bảo toàn
  dưới prefix.
- **Migration**: danh sách operation có thứ tự, ID `<4-digit-seq>_<slug>` với
  slug khớp `^[a-z0-9][a-z0-9-]*$` (validate ở ranh giới CLI trước khi vào
  đường dẫn file).
- **Checksum** (hai loại phân biệt, đều SHA-256):
  - _Artifact checksum_: trên đúng byte file `schema.json` (serialization
    canonical + LF cuối). `schema.sha256` là một dòng nghiêm ngặt
    `<64 lowercase hex>␠␠schema.json\n` (dạng văn bản sha256sum); bất cứ hình
    dạng khác đều là lỗi cứng, và tên file nhúng phải khớp artifact đang được
    xác minh.
  - _Migration checksum_: trên serialization canonical của object `migration`
    (format version, id, slug, ops, snapshot resulting schema) — không bao giờ
    trên file wrapper chứa nó. Đây là giá trị ghi vào history và được so sánh
    ở mỗi lần xác minh.
- **Canonical serialization**: bảng và cột xếp lexico, struct field theo thứ tự
  khai báo cố định, escaping của `json.Marshal`. Byte file do `build` ghi là
  đúng byte canonical cộng một LF; verification luôn băm byte file như đọc,
  không bao giờ serialize lại.

### Strict JSON decoding

Mọi JSON input (schema nguồn build, artifact tải về, migration file, file state
database) được decode với một pre-pass cấp token: (a) từ chối object key trùng,
(b) từ chối key lạ đối với schema document, và (c) ép các key bắt buộc
(`formatVersion`, `tables`, per-table `name`/`columns`, per-column
`name`/`type`). Một lỗi chính tả như `nulable` làm fail parse thay vì âm thầm
đổi ngữ nghĩa. Key tùy chọn `metadata` được chấp nhận trên schema document,
nội dung bị bỏ qua, và không bao giờ được serialize — nên nó không thể chạm
đến checksum.

### Invariants

1. Byte canonical chỉ phụ thuộc nội dung logic. Hai schema giống nhau trừ thứ
   tự key, whitespace, hay metadata cho ra byte artifact giống hệt và checksum
   giống hệt.
2. `users` và `___users` không thể cùng tồn tại trong một schema (trùng
   identifier logic).
3. Xóa trực tiếp so với baseline (`name` → mất) luôn là breaking finding; xóa
   phải đi qua `___name` trong một release đã phát hành, rồi vắng mặt trong
   schema sau đó.
4. Object đã shadow-delete không thể đổi tên: `___a` → `___b` ghép các dòng
   matrix thành _real delete hợp lệ_ của `a` cộng _violation unknown-shadow_
   trên `b`; việc đổi tên bị từ chối vì violation luôn fail lint. Rename không
   bao giờ được suy ra.
5. Restore = `___name` biến mất và `name` xuất hiện lại; bản thân restore là
   hợp lệ, còn bất cứ drift thuộc tính nào giữa state bị shadow và object được
   restore đều cho breaking findings.
6. Mọi thay đổi type, nullability hay constraint của object hiện hữu là một
   breaking finding. Luật attribute-drift này áp cho mọi dòng matrix
   matched-object — name-matched, shadow-marked, persistent-shadow, và
   restored (reader đang giữa migration phụ thuộc thuộc tính bị shadow bị
   đóng băng). Thêm mới là hợp lệ.
7. Migration đã áp dụng là bất biến: checksum history phải bằng checksum
   migration tính lại từ file. Migration file chưa áp dụng có thể bị `plan`
   thay thế.
8. Migration fail không bao giờ được ghi vào history. Thi hành một phần được
   persist thành marker tường minh và chặn chuỗi cho đến khi operator
   acknowledge (xem Partial lifecycle). Snapshot schema chỉ được persist khi
   thành công trọn vẹn, nên state lưu trong adapter luôn bằng một schema
   nhất quán trước hoặc sau migration.
9. Schema state hiện tại của adapter phải bằng snapshot resulting-schema của
   migration áp dụng cuối (schema rỗng khi history rỗng) trước khi `plan` hay
   `migrate` chạy; lệch bất cứ đâu sẽ hủy với diagnostic out-of-band-DDL.
   Điều này cũng phát hiện history entry ghi tay chưa từng thi hành.

## Package structure

```text
dbmigrate/
├── main.go                     CLI entrypoint, dispatch sang internal/cli
├── internal/
│   ├── schema/                 representation, strict decode + validate, dạng
│   │                           canonical, checksums, artifact read/write
│   │                           (helper strict-JSON dùng chung nằm ở đây)
│   ├── lifecycle/              diff engine, findings (lint), transition matrix
│   ├── release/                SemVer, interface ReleaseStore, adapter REST + gh,
│   │                           baseline resolver
│   ├── migration/              planner, executor, history validation, interface
│   │                           Database + fake file adapter
│   └── cli/                    command wiring, exit codes, human output
├── tests/                      integration + E2E (server httptest, fake gh,
│                               kịch bản CLI đã build)
├── docs/design.md              tài liệu này
└── README.md
```

Hướng dependency: `cli → migration → lifecycle → schema`,
`cli/release → release → schema`. `lifecycle` và `release` không bao giờ import
`migration`. Output diff (các giá trị `Change`) là nguồn duy nhất cho cả lint
findings lẫn planned operations; `AttrChanged` không thể đến được planner vì
`plan` từ chối ngay khi có bất cứ finding nào.

## Schema lifecycle state machine

Theo từng object (bảng hoặc cột), `baseline → candidate`. Mệnh đề
attribute-drift của dòng 1 áp dụng đồng đều cho các dòng 1, 3, 4, 5.

| Baseline  | Candidate                    | Kết quả                                                         |
| --------- | ---------------------------- | --------------------------------------------------------------- |
| `name`    | `name`                       | Hợp lệ (thay đổi thuộc tính → breaking findings)                |
| `name`    | `new_name`, giữ `name`       | Thêm mới hợp lệ (rename không bao giờ được suy ra)              |
| `name`    | `___name`                    | Shadow mark hợp lệ (drift thuộc tính → breaking findings)       |
| `___name` | `___name`                    | Persistent shadow hợp lệ (drift thuộc tính → breaking findings) |
| `___name` | `name`, thuộc tính bằng nhau | Restore hợp lệ                                                  |
| `___name` | mất                          | Real delete hợp lệ                                              |
| `name`    | mất                          | Breaking: xóa bypass giai đoạn shadow                           |
| `name`    | chỉ còn `other_name`         | Breaking (như trên; rename không được suy ra)                   |
| —         | `___x` không có baseline `x` | Violation: shadow mark của tên gốc lạ                           |
| —         | có cả `x` + `___x`           | Schema vô hiệu (từ chối lúc validation)                         |

Đệ quy: khi một bảng persist (khớp theo tên hoặc persistent-shadow state), các
cột của nó được đánh giá độc lập trên cùng matrix (khớp tên trần bên trong
bảng shadow-marked). Khi một bảng bị real-delete, các cột của nó mất theo —
không đánh giá per-column. Cột mới có thể được thêm bên trong bảng
shadow-marked (thêm mới luôn hợp lệ).

Findings mang mức độ `breaking` hoặc `violation` và nhận diện object
(`table users`, `table users column email`), luật, và message.

### Severity semantics (end-to-end)

- `lint` fail (exit 1) khi có bất cứ finding nào. `--allow-breaking` hạ
  breaking findings xuống warning và exit 0; violation luôn fail và không bao
  giờ có thể override.
- `plan` không có override: nó từ chối trên _mọi_ finding so với baseline,
  breaking lẫn violation. Breaking change có chủ đích vì thế không thể plan
  trong một bước — nó bắt buộc phải tách thành các lifecycle stage qua nhiều
  release (shadow mark trước, real delete trong schema sau so với release chứa
  mark).

## Baseline resolution strategy

Interface `ReleaseStore`: `ListReleases(ctx)` và
`DownloadAsset(ctx, release, asset)`; `browser_download_url` của listing điều
hướng việc tải. Hai adapter với ngữ nghĩa tương đương:

- **REST**: `GET /repos/{owner}/{repo}/releases?per_page=100&page=N`, lặp
  trang cho tới trang rỗng. Download asset đi theo redirect (cả đường 200 lẫn
  302 đều được test).
- **gh CLI**: `gh release list --limit 100 --page N --json
tagName,isDraft,isPrerelease` lặp cho tới trang rỗng, và `gh release download
<tag> --pattern <asset> --output -` (byte asset trên stdout). Bề mặt flag là
  do PoC định nghĩa qua fake; tương thích `gh` thật chưa được kiểm chứng và
  đã ghi nhận. Timeout từng lệnh (mặc định 30s) qua command context.

Chọn baseline: `--base-release` tường minh thắng — tag phải có trong listing và
release không được là draft (prerelease được chấp nhận khi tường minh); không
cần parse được SemVer. Không có tag tường minh thì draft và prerelease bị loại,
tag phải parse được SemVer (`v?MAJOR.MINOR.PATCH`), và baseline là version
stable cao nhất ngay dưới candidate version (cung cấp qua
`--candidate-version`), hoặc version stable cao nhất khi không có candidate
version. Nếu có candidate version mà không tồn tại release stable dưới nó, hệ
phân giải fail với missing-baseline. Endpoint `latest` của GitHub không bao
giờ được hỏi.

Artifact `schema.json` + `schema.sha256` được tìm theo từng release, tải về,
xác minh checksum trước khi parse, rồi gate schema format version và chạy full
validation. Missing baseline, thiếu release, thiếu asset, grammar file checksum
sai, checksum lệch, hay format không hỗ trợ đều fail với diagnostic tường minh.

## Migration execution model

**State chain**: mỗi migration file ghi snapshot canonical resulting schema.
`plan` và `migrate` đầu tiên khẳng định state adapter == snapshot của migration
áp dụng cuối (schema rỗng cho history rỗng), hủy khi lệch.

`plan`: (1) từ chối khi còn partial marker; (2) chạy shared consistency
validation (history files và state chain); (3) từ chối khi còn migration file
chưa áp dụng — chuỗi phải được áp dụng hoặc acknowledged trước, nếu không ops
sẽ biên dịch trên state cũ; (4) phân giải baseline (cùng flag với `lint`, hoặc
`--no-baseline` chỉ được chấp nhận khi history rỗng — bootstrap) và từ chối
trên bất cứ finding nào so với baseline; (5) diff state hiện tại của adapter
với candidate và biên dịch các thay đổi hợp lệ thành ops (object
shadow-persisted bị bỏ qua như no-op); (6) ghi `migrations/<seq>_<slug>.json`
với `{checksum, migration}` trong đó
`migration = {formatVersion, id, slug, ops, resultingSchema}` và
`checksum = SHA-256(canonical(migration))`. Sequence = max sequence hiện có +
1; không có `--slug`, slug suy ra từ op đầu tiên (vd. `create-users`,
`shadow-mark-email`). Sau khi `migrate --acknowledge-partial` cho nghỉ file
lỗi và marker của nó, `plan` sinh lại migration mới ở cùng sequence được giải
phóng từ state hiện tại. Diff rỗng không ghi gì.

`migrate`: (1) từ chối khi còn partial marker (xem dưới); (2) chạy shared
consistency validation: applied history phải là prefix liền mạch của không gian
sequence file, không trùng ID hay status khác `applied`, checksum history bằng
checksum file tính lại, mọi applied ID có mặt dưới dạng file, và state chain
nguyên vẹn; (3) thi hành các migration pending theo thứ tự sequence; từng
migration: tính lại checksum file (chặn sửa sau khi plan), thi hành ops qua
`Database`, append `{id, slug, checksum, status:"applied", appliedAt}` vào
history chỉ sau thành công trọn vẹn, rồi persist snapshot resulting-schema.
Nếu adapter báo `TransactionalDDL` và cài `TxDatabase`, mọi op chạy trong
`InTx` (lỗi rollback, không có partial marker); ngược lại ops chạy trực tiếp
và snapshot persist của adapter chỉ cập nhật sau thành công.

Partial lifecycle: `migrate --fail-on <seq>:<op-index>` inject một lỗi all
định ngay khi `<op-index>` ops của migration `<seq>` đã thi hành (1-based;
index vượt số op của migration bị từ chối từ đầu, và `<seq>` không khớp
migration pending nào là lỗi). Với lỗi op thật hoặc điểm dừng inject, fake
persist `{migrationId, slug, migrationChecksum, executedOps, failedOpIndex}`
làm partial marker — `failedOpIndex` là index 0-based của op đầu tiên chưa
được áp — và không có history entry. `migrate` và `status` báo nó là
terminal-blocked. `migrate --acknowledge-partial <seq>` từ chối khi còn
migration file chưa áp dụng khác, xác minh checksum file pending khớp marker,
rồi xóa file chưa áp dụng trước và gỡ marker sau (crash giữa hai bước vẫn giữ
phía chặn), để `plan` sinh lại migration mới ở sequence đó từ state hiện tại.
Operator khẳng định database thật đã được kiểm tra/dọn dẹp; với engine thật,
đây là chỗ DBA xác nhận DDL nửa vời. Không có retry tự động ở bất cứ đâu.

`status`: theo từng migration file — applied-ok / checksum-mismatch / pending /
partial / history-mismatch — cùng các anomaly từ cùng shared validation mà
`plan` và `migrate` dùng (gap, trùng, applied ID lạ, state-chain divergence,
partial marker mất file). Exit 0 khi sạch, exit 1 khi có anomaly (dùng được
cho CI).

Correction workflow: lỗi của migration đã áp dụng được sửa bằng migration
forward mới (plan candidate mới; file cũ không bao giờ bị sửa — sửa nó chạm
checksum gate).

Database seam:

```go
type Database interface {
    History(ctx) ([]HistoryEntry, error)
    AppendHistory(ctx, HistoryEntry) error
    Partial(ctx) (*PartialState, error)
    RecordPartial(ctx, PartialState) error
    ClearPartial(ctx) error
    Exec(ctx, Op) error
    SaveState(ctx, Schema) error          // persist snapshot của migration áp dụng trọn vẹn
    Capabilities() Capabilities           // TransactionalDDL bool
    SchemaState(ctx) (Schema, bool, error) // bắt buộc; bool = state có tồn tại không
}
type TxDatabase interface { Database; InTx(ctx, func(Database) error) error }
```

Fake adapter là file JSON state (atomic write qua temp+rename) giữ schema
state, history, và partial marker; nó báo `TransactionalDDL=false`. Một fake
thứ hai trong bộ nhớ báo `TransactionalDDL=true` và cài `InTx` đệm
(commit/rollback) để chạy đường transactional trong unit test. Engine thật
ngoài phạm vi; fake thi hành typed op, không phải SQL.

## CLI

```text
dbmigrate build   --schema <src.json> [--out dist]           → dist/schema.json, dist/schema.sha256
dbmigrate lint    --schema <candidate.json>
                  (--base <artifacts-dir> | --base-release <tag> | --repo owner/name | --no-baseline)
                  [--adapter rest|gh] [--github-api-base url] [--candidate-version vX.Y.Z]
                  [--allow-breaking]
dbmigrate plan    --schema <candidate.json> [--slug <slug>]
                  (--base <artifacts-dir> | --base-release <tag> | --repo owner/name | --no-baseline)
                  [--adapter rest|gh] [--github-api-base url] [--candidate-version vX.Y.Z]
                  [--db state.json] [--migrations ./migrations]
dbmigrate migrate [--db state.json] [--migrations ./migrations] [--fail-on <seq>:<idx>]
                  [--acknowledge-partial <seq>]
dbmigrate status  [--db state.json] [--migrations ./migrations]
```

Mặc định: `--db .dbmigrate/state.json`, `--migrations ./migrations`. `lint` và
`plan` nhận cùng bộ baseline options: đúng một trong `--base`,
`--base-release`, `--no-baseline`, hoặc mỗi mình `--repo` (chọn tự động release
stable cao nhất, tùy chọn giới hạn bởi `--candidate-version`); kết hợp
`--candidate-version` với lựa chọn tường minh là usage error. `plan` còn ép
`--no-baseline` chỉ hợp lệ trên history rỗng (bootstrap). `--base` trỏ vào
_thư mục_ artifact do `build` ghi. `--github-api-base` tồn tại để test và
kịch bản E2E chạy offline với server httptest. Các flag adapter và repository
được validate sớm, trước khi đọc bất cứ file nào. Token đến từ môi trường
(`GITHUB_TOKEN`) và không bao giờ được nhận qua flag. File trong `--migrations`
không khớp `<4-digit-seq>_<slug>.json` là lỗi cứng, không bao giờ bỏ im lặng.

Exit codes: 0 thành công, 1 lỗi domain (findings, mismatch, migration fail,
anomaly status), 2 usage error.

## Testing strategy

Chỉ stdlib. Unit test cạnh source (`internal/*/*_test.go`), integration + E2E
trong `tests/` theo convention workspace. Fixture là Go literal viết ngay
trong test và các helper nhỏ — không có thư mục `testdata/`; naming
`.fixtures/` của workspace dành cho dữ liệu on-disk lớn mà các test này không
cần (đã ghi nhận trong README). Các tầng:

- **Unit**: strict decode (duplicate key, key lạ, key thiếu), parse/validate,
  tính all định canonical, cả hai định nghĩa checksum, luật identifier/slug,
  transition matrix vòng đời đầy đủ gồm đệ quy (con của bảng shadow-marked,
  drift thuộc tính ở mọi dòng matched, `___a`→`___b`, restore drift), so sánh
  SemVer, logic chọn baseline, planner (từ chối gate, gán slug/seq,
  không-overwrite khi partial), executor (thành công, lỗi op, checksum
  mismatch, state-chain divergence, thứ tự theo sequence), validation history
  (gap, trùng, ID lạ, entry ghi tay), vòng đời partial (chặn, acknowledge,
  sinh lại), fake transactional (commit/rollback).
- **Integration**: adapter REST trên `httptest` (phân trang liên trang,
  draft/prerelease, tải asset 200 và 302, 401/403/404/429/5xx, JSON hỏng,
  checksum lệch, nội dung asset hỏng, thiếu tag/asset, tag không SemVer);
  adapter gh qua fake executable (JSON hợp lệ/hỏng, thiếu field, exit khác 0,
  stderr, timeout, phân trang); round trip build→verify artifact;
  baseline-resolve→lint qua stack store đã build; migration execute→track trên
  file fake.
- **E2E** (binary CLI đã build, offline), chỉ chạy bề mặt CLI công khai;
  candidate schema là JSON literal viết tay để không import package nội bộ:
  - _Kịch bản release đầy đủ_: build artifact v1.0.0 → lint chúng làm baseline
    của chính chúng → bootstrap `plan --no-baseline` + migrate → candidate
    additive với `--base` artifact → candidate shadow-mark (baseline = artifact
    của bản additive) → candidate restore/real-delete trong schema sau → bốn
    migration áp dụng đúng thứ tự, `status` liệt kê cả bốn applied-ok,
    `migrate` cuối idempotent ("no pending migration").
  - _Baseline tự động qua REST_: artifact do CLI build được phục vụ từ fake
    GitHub `httptest`; `plan --repo o/r --adapter rest --candidate-version
v1.1.0 --github-api-base <srv>` chọn v1.0.0, tải cả hai asset, và
    bootstrap database rỗng; fake khẳng định listing và cả hai asset được gọi.
  - _Kịch bản âm_: bypass shadow deletion (candidate bỏ field; `lint` và
    `plan` cùng từ chối, exit 1); sửa migration file đã áp dụng (`status` và
    `migrate` exit 1 tại checksum gate lúc tải: "modified after planning");
    sửa artifact (lint/plan exit 1 với diagnostic checksum); vòng đời partial
    sau một migration thành công (`--fail-on 2:1` → 0001 vẫn applied-ok, 0002
    partial, acknowledge → replan tái dùng 0002 → sạch); hồi phục partial
    trên chuỗi mới (`--acknowledge-partial` sai bị từ chối, acknowledge →
    replan tái dùng 0001 → sạch); ma trận usage (lệnh lạ, hai lựa chọn
    baseline → exit 2).

Không test nào chạm mạng, `gh` thật, hay credential GitHub thật.

## Concurrency and safety assumptions

Giả định single-process, single-writer. Ghi file state là atomic (temp +
rename). Không locking hay phối hợp multi-client — hạn chế đã ghi nhận. Không
tồn tại đường rollback nào trong code hay bề mặt CLI.

## Known limitations (documented, deliberate)

- Fake database thi hành typed op, không phải SQL; thi hành SQL thật ngoài
  phạm vi.
- Bề mặt flag adapter `gh` do PoC fake định nghĩa; tương thích `gh` thật chưa
  được kiểm chứng.
- Tập type cột đóng (`uuid`, `text`, `int`, `bigint`, `bool`, `timestamptz`,
  `jsonb`); constraint mô hình hóa chỉ bằng `primaryKey`/`unique` per-column —
  không default, FK, hay composite constraint.
- Tên shadow-state xuất hiện trong artifact đã phát hành một cách chủ đích
  (state phải persist qua các release); consumer artifact phải hiểu convention
  này.
- `build` chỉ validate cấu trúc; ngữ nghĩa so với baseline (vd. shadow mark
  lạ) chỉ phát hiện được ở lint-time so với baseline.
- Không migration squash, không baseline repair, không dry-run preview ngoài
  output của `plan`.
