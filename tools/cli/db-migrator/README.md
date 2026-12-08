# dbmigrate — Forward-only Database Migration Manager

CLI quản lý migration database **forward-only** xây trên vòng đời schema
expand/shadow-delete/real-delete. Công cụ này chạy trọn pipeline phát hành:

```text
Build Schema → Resolve Baseline → Breaking Change Lint → Migration Plan →
Forward-only Execution → Migration Tracking
```

Đây là PoC kiến trúc: "database" hiện là adapter file-backed xác định, chưa
phải RDBMS thật — seam `Database` là chỗ cắm engine thật sau này. Xem
[Limitations](#limitations).

## Requirements

- Go ≥ 1.27 (chỉ dùng stdlib, không dependency ngoài)
- Tùy chọn: `gh` CLI trên PATH cho adapter release `gh`
- Tùy chọn: biến môi trường `GITHUB_TOKEN` cho REST release có xác thực

## Commands

Exit codes: `0` thành công, `1` lỗi runtime (finding lint, thao tác bị từ chối,
anomaly), `2` lỗi usage.

### `dbmigrate build`

Kiểm tra tính hợp lệ của schema candidate và phát hành cặp artifact
(`schema.json` + `schema.sha256`).

```bash
dbmigrate build --schema ./candidates/v1.1.0.json --out ./releases/v1.1.0
```

| Flag              | Ý nghĩa                                            |
| ----------------- | -------------------------------------------------- |
| `--schema <file>` | schema JSON candidate (bắt buộc)                   |
| `--out <dir>`     | thư mục đầu ra cho cặp artifact (tự tạo nếu thiếu) |

### `dbmigrate lint`

Lint candidate so với baseline: xóa trực tiếp là breaking, xóa bypass vòng đời
shadow và shadow lạ là violation, thay đổi thuộc tính là breaking.

```bash
dbmigrate lint --schema ./candidates/v2.0.0.json --base ./releases/v1.2.0
dbmigrate lint --schema ./candidates/v2.0.0.json --base-release v1.2.0 --repo ecoma/dbmigrate-poc
dbmigrate lint --schema ./candidates/v1.0.0.json --no-baseline --allow-breaking
```

| Flag                         | Ý nghĩa                                                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------- |
| `--schema <file>`            | schema JSON candidate (bắt buộc)                                                                        |
| `--base <dir>`               | thư mục artifact baseline (`schema.json` + `schema.sha256`) — đúng một lựa chọn baseline                |
| `--base-release <tag>`       | tag release SemVer làm baseline, phân giải qua GitHub — đúng một lựa chọn baseline                      |
| `--no-baseline`              | bỏ qua baseline gate — đúng một lựa chọn baseline                                                       |
| `--allow-breaking`           | hạ breaking findings xuống warning; violation luôn fail                                                 |
| `--repo owner/name`          | repository GitHub; bắt buộc với `--base-release`, hoặc dùng một mình để chọn baseline tự động           |
| `--adapter rest\|gh`         | adapter release: GitHub REST API hoặc `gh` CLI (mặc định `rest`)                                        |
| `--github-api-base <url>`    | URL gốc REST API (mặc định `https://api.github.com/`)                                                   |
| `--candidate-version vX.Y.Z` | giới hạn chọn tự động ở release stable cao nhất dưới version này; không kết hợp với lựa chọn tường minh |

Chọn baseline: `--base-release` tường minh thắng mọi thứ (draft bị từ chối,
prerelease được chấp nhận; không cần là SemVer). Nếu không, khi có
`--candidate-version` thì chọn release stable SemVer cao nhất ngay dưới version
đó (lỗi nếu không có); với mỗi `--repo` không kèm, chọn release stable SemVer
cao nhất nói chung. Draft, prerelease và tag không phải SemVer không bao giờ
được chọn tự động. Endpoint `latest` của GitHub không bao giờ được dùng.

Token GitHub chỉ được đọc từ biến môi trường `GITHUB_TOKEN` — không bao giờ
nhận qua flag.

### `dbmigrate plan`

Lập migration forward-only tiếp theo từ schema state hiện tại của adapter tới
candidate. Planner từ chối **mọi** lifecycle finding (không có flag override):
breaking change bắt buộc phải tách thành các shadow stage qua nhiều release.

```bash
dbmigrate plan --schema ./candidates/v1.1.0.json --base ./releases/v1.0.0
dbmigrate plan --schema ./candidates/v1.1.0.json --repo ecoma/dbmigrate-poc --candidate-version v1.1.0
dbmigrate plan --schema ./candidates/v1.0.0.json --no-baseline --slug create-users
```

`plan` nhận cùng bộ lựa chọn baseline với `lint` (`--base`, `--base-release`,
`--no-baseline`, hoặc chọn tự động qua `--repo` cùng các flag dùng chung
`--adapter`, `--github-api-base`, `--candidate-version`).

| Flag                                                                            | Ý nghĩa                                                                        |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `--schema <file>`                                                               | schema JSON candidate (bắt buộc)                                               |
| `--base <dir>` / `--base-release <tag>` / `--no-baseline` / `--repo owner/name` | đúng một lựa chọn; `--no-baseline` bị từ chối trừ khi history rỗng (bootstrap) |
| `--slug <s>`                                                                    | slug migration, `^[a-z0-9][a-z0-9-]*$` (mặc định suy ra từ op đầu tiên)        |
| `--adapter rest\|gh`                                                            | adapter release (mặc định `rest`)                                              |
| `--github-api-base <url>`                                                       | URL gốc REST API (mặc định `https://api.github.com/`)                          |
| `--candidate-version vX.Y.Z`                                                    | giới hạn chọn baseline tự động (không kết hợp với lựa chọn tường minh)         |
| `--db <file>`                                                                   | file state database (mặc định `.dbmigrate/state.json`)                         |
| `--migrations <dir>`                                                            | thư mục migrations (mặc định `./migrations`)                                   |

Diff rỗng không ghi gì. Sequence = max sequence hiện có + 1; `plan` không bao
giờ ghi đè file có sẵn, từ chối chạy khi còn migration file chưa áp dụng (hãy
áp dụng trước), và bị chặn hoàn toàn khi đang có partial state.

### `dbmigrate migrate`

Thi hành toàn bộ migration pending theo thứ tự sequence. Migration đã áp dụng
là bất biến (kiểm checksum với history). Lỗi non-transactional ghi **partial
marker** và chặn chuỗi; adapter transactional rollback nguyên khối, không để
partial.

```bash
dbmigrate migrate
dbmigrate migrate --fail-on 1:2
dbmigrate migrate --acknowledge-partial 1
```

| Flag                          | Ý nghĩa                                                                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--db <file>`                 | file state database (mặc định `.dbmigrate/state.json`)                                                                                                                                |
| `--migrations <dir>`          | thư mục migrations (mặc định `./migrations`)                                                                                                                                          |
| `--fail-on <seq>:<op-index>`  | injection lỗi all định: fail ngay khi `<op-index>` ops của migration `<seq>` đã thực thi (1-based; index vượt số op, hoặc `<seq>` không pending, bị từ chối trước khi chạy bất cứ gì) |
| `--acknowledge-partial <seq>` | xác nhận partial migration `seq` và cho nghỉ file của nó (loại trừ với `--fail-on`)                                                                                                   |

Acknowledge từ chối khi còn migration file chưa áp dụng khác, xác minh file
pending khớp checksum ghi lúc lỗi, xóa file chưa áp dụng trước rồi gỡ marker
sau (crash giữa chừng vẫn giữ chuỗi bị chặn), để `plan` sinh lại sequence đó từ
schema state hiện tại. Nó không bao giờ chạy lại các op.

### `dbmigrate status`

Trạng thái từng migration file (`applied-ok`, `pending`, `checksum-mismatch`,
`partial`, `history-mismatch`) cùng các anomaly (sequence gap, history mồ côi
hoặc lệch vị trí, state-chain divergence, partial marker mất file).
Exit `1` khi có bất cứ điều gì bất thường.

| Flag                 | Ý nghĩa                                                |
| -------------------- | ------------------------------------------------------ |
| `--db <file>`        | file state database (mặc định `.dbmigrate/state.json`) |
| `--migrations <dir>` | thư mục migrations (mặc định `./migrations`)           |

## Architecture

```text
main.go               CLI dispatch
internal/cli          command/flag surface, exit codes
internal/schema       schema model, strict JSON decode (từ chối duplicate-key),
                      canonical serialization, cặp artifact + checksums
internal/lifecycle    transition matrix + diff + lint (breaking vs violation)
internal/release      SemVer, chọn baseline, adapter GitHub REST + gh CLI
internal/migration    planner (biên dịch op gồm theo dõi tên physical qua các
                      shadow state), executor forward-only, validation
                      history/state-chain, vòng đời partial, file-backed fake Database
tests/                integration test (httptest REST fake, fake gh executable)
                      và E2E test trên binary đã build
```

Các invariant chính (danh sách đầy đủ trong `docs/design.md`):

- Hai checksum phân biệt: **artifact** = SHA-256 trên đúng byte `schema.json`;
  **migration** = SHA-256 trên object `migration` canonical. History ghi
  checksum migration.
- State-chain: schema state của adapter phải bằng snapshot `resultingSchema`
  của migration áp dụng cuối (rỗng khi history rỗng) — out-of-band DDL và
  history ghi tay đều bị từ chối.
- Shadow prefix `___` trên identifier khớp `^[a-z][a-z0-9_]*$`; object con của
  bảng shadow-marked giữ tên trần.
- Mức độ: `breaking` (chỉ hạ được bằng `--allow-breaking` trên `lint`) vs
  `violation` (không bao giờ override được). `plan` không có override nào.
- Forward-only: không có rollback, kể cả rollback trá hình. Hồi phục partial là
  hành động operator tường minh (`--acknowledge-partial`), không bao giờ retry
  tự động.

## Tests

```bash
go test ./...
go vet ./...
```

- **Unit test** nằm cạnh source (`internal/**/*_test.go`): format versioning,
  từ chối duplicate-key, tính all định canonical, transition matrix,
  SemVer/chọn baseline, planner gate và biên dịch op, executor
  thành công/lỗi/thứ tự/validation history, vòng đời partial, fake
  transactional, flag CLI và exit codes.
- **Integration test** (`tests/rest_test.go`, `tests/gh_test.go`): adapter
  GitHub REST trên `httptest` (phân trang, draft/prerelease/tag không SemVer,
  mã lỗi HTTP, JSON hỏng, redirect 302, kiểm checksum, token header) và adapter
  gh trên fake executable (dạng JSON output, exit khác 0, stderr, timeout,
  streaming download). Không truy cập mạng, không credential, không gọi `gh`
  thật.
- **E2E test** (`tests/e2e_test.go`): binary đã build chạy trọn kịch bản release
  (v1.0.0 bootstrap → additive v1.1.0 → shadow stage → real delete, artifact
  tái dùng làm baseline), chọn baseline tự động qua adapter REST với fake
  GitHub `httptest`, và các kịch bản âm (shadow bypass, sửa migration đã áp
  dụng, sửa artifact, partial sau một migration thành công, hồi phục partial
  trên chuỗi mới, lỗi usage).

Ghi chú về convention: PoC giữ toàn bộ test data ngay trong file test (không
`tests/.fixtures/` hay `.snapshots/`) vì mọi fixture đều là schema document nhỏ
sinh qua canonicalizer của production — file fixture check-in sẽ lệch với format
do chính nó định nghĩa. Hai lệch convention nữa được ghi nhận: test cô lập toàn
bộ filesystem state trong `t.TempDir()`, không chia sẻ state và không chạm
mạng; và các test executor/planner đặt cạnh source dùng file-backed adapter
trên temp dir, tức thuộc tier integration theo taxonomy workspace (persistence
filesystem thật mới là đối tượng cần test — fake `Database` chính là adapter
đó) nhưng vẫn giữ layout Go đặt test cạnh source.

## Assumptions

- Tập type đóng: `uuid`, `text`, `int`, `bigint`, `bool`, `timestamptz`, `jsonb`.
- Identifier: `^[a-z][a-z0-9_]*$` (cấm gạch dưới đầu, nên `___` là prefix
  shadow không mơ hồ).
- "Release" là cặp artifact do `build` sinh ra; việc publish nằm ngoài phạm vi
  (test mô phỏng bằng thư mục artifact / fake server).
- Adapter `gh` giả định mọi release có đúng hai artifact tên cố định
  (`schema.json`, `schema.sha256`) và tải chúng qua `gh release download
--pattern`.

## Limitations

- Chưa có database thật: `FileDB` là adapter file-backed all định cài seam
  `Database` (`TransactionalDDL=false`). Adapter thật (vd. PostgreSQL) sẽ cài
  cùng seam đó, cộng `TxDatabase` nếu DDL của nó transactional.
- Không sinh SQL: ops mang tính cấu trúc (create/mark/restore/drop ở cấp bảng
  và cột) và được áp lên biểu diễn schema trong bộ nhớ.
- Single-schema, chỉ granularity bảng/cột (không index, constraint ngoài
  cờ PK/unique-per-column, view, function).
- Thư mục migrations chỉ chứa migration file; file lạ là lỗi cứng.
- Hồi phục partial giả định operator tự hoàn tác hiệu ứng DDL hoặc chấp nhận
  pre-state đã ghi; PoC không thể kiểm tra database thật để xác nhận.
- Chọn baseline tin vào release listing; không có verification chữ ký artifact.
- `GITHUB_TOKEN`, khi đặt, được gửi kèm mọi request tới API base đã cấu hình —
  kể cả khi override `--github-api-base` — nên đừng trỏ `--github-api-base` tới
  server không tin cậy khi có token thật trong môi trường.
- Listing release REST và download asset được đọc vào bộ nhớ không giới hạn
  kích thước; server thù địch có thể làm cạn bộ nhớ (rủi ro chấp nhận được cho
  PoC offline, không chấp nhận được cho adapter thật).
