# toolchain-manager

CLI quản lý các toolchain binary ngoài của repository: **một nguồn sự thật duy
nhất cho phiên bản** tại `toolchain.yaml` ở gốc repo, cài đặt deterministic và
đã verify checksum trên cả máy dev lẫn CI.

Các tool ban đầu: gitleaks 8.30.1, hadolint 2.15.1, golangci-lint 2.15.0,
opengrep 2.1.0.

## CLI commands

```sh
bun run tools/cli/toolchain-manager install # cài mọi tool trong manifest
bun run tools/cli/toolchain-manager install --tool gitleaks --tool hadolint
bun run tools/cli/toolchain-manager check # verify mọi tool đã cài (exit 1 nếu lệch)
bun run tools/cli/toolchain-manager check --tool gitleaks
bun run tools/cli/toolchain-manager list           # phiên bản + trạng thái cài đặt
bun run tools/cli/toolchain-manager list --json    # JSON ổn định cho máy đọc
bun run tools/cli/toolchain-manager which gitleaks # đường dẫn binary trong cache
bun run tools/cli/toolchain-manager validate       # validate manifest, báo lỗi chi tiết
```

Exit codes: `0` thành công; `1` lỗi (tool không hỗ trợ host, checksum lệch,
version lệch, tool không có trong manifest, manifest không hợp lệ).

## Manifest `toolchain.yaml`

Mỗi tool có: `version` (chính xác, không `latest`), `repository` (repo upstream),
`assets` theo key `${platform}/${arch}` (`linux|darwin|windows` ×
`x64|arm64|x86`). Mỗi asset bắt buộc có:

- `url` — URL tải chính thức của release (http/https).
- `sha256` — checksum hex 64 ký tự của artifact.
- `archive` — `raw` (binary trần) hoặc `tar.gz`.
- `executable` — bắt buộc với `tar.gz`: đường dẫn binary bên trong archive.

Tùy chọn `version_args` (mặc định `--version`) là args để probe phiên bản binary;
hữu ích khi tool dùng subcommand (vd gitleaks dùng `version`).

### Add a new tool

Không cần sửa engine — chỉ thêm entry trong `toolchain.yaml`:

1. Xác định phiên bản pin từ release chính thức của upstream.
2. Lấy checksum **từ nguồn chính thức**: file checksums của release (goreleaser
   `checksums.txt`, `checksums.sha256`, ...) hoặc trường `digest` của asset qua
   GitHub API khi release không phát hành file checksums (vd opengrep). Ghi rõ
   nguồn trong comment đầu file manifest.
3. Thêm entry mới với đủ asset cho các platform được hỗ trợ; tool chỉ chạy được
   trên host có asset tương ứng — host khác nhận lỗi rõ ràng, không fallback.
4. `bun run tools/cli/toolchain-manager validate` rồi `install --tool <name>`.

## Cache and install lifecycle

- **Cache**: ngoài repo, tôn trọng `XDG_CACHE_HOME`, mặc định
  `~/.cache/ecoma-io/toolchain/<tool>/<version>/<platform>-<arch>/`. Cạnh binary
  là file metadata `<tool>.json` chứa phiên bản pinned, checksum artifact và
  checksum binary đã cài.
- **Stable bin dir**: `.toolchains/` trong workspace (symlink tới binary trong
  cache). Nằm ngoài `node_modules` vì pnpm sở hữu và tạo lại `.bin` sau mỗi lần
  install. Override bằng `TOOLCHAIN_MANAGER_BIN_DIR`.
- **Vòng đời**: cache hit phải thỏa cả ba — binary tồn tại, metadata khớp
  (version + checksum binary hiện tại), binary chạy report đúng version pinned.
  Cache miss hoặc hỏng → tải artifact mới, **verify SHA-256 trước khi ghi bất kỳ
  byte nào xuống đĩa**, extract vào staging rồi atomic rename, ghi metadata,
  symlink, probe version.
- **Idempotent**: chạy lại `install` khi đã cài đúng chỉ trả `'cached'`, không
  tải lại, không đụng mạng.
- **Concurrency**: mỗi `hostDir` có lock file nguyên tử (`wx` create); tiến trình
  thứ hai chờ (poll 100ms). Lock stale (mtime > 10 phút, chủ đã chết giữa chừng)
  bị lấy lại tự động — cài đặt bị ngắt giữa đường không để lại trạng thái sai.
- **Nền tảng không hỗ trợ** → lỗi ồn ào liệt kê các host có sẵn, không fallback
  sang system PATH, không `latest`, không tải checksum động.

## Security and checksum policy

- SHA-256 pin trong manifest là **ranh giới tin cậy duy nhất**: nội dung tải về
  được so checksum trước khi bất kỳ byte nào được thực thi hoặc cài vào cache.
- Không chạy nội dung đã tải trước khi checksum khớp; không shell interpolation
  khi chạy tiến trình (`execFile` với arg array); path `executable` trong archive
  bị chặn path traversal (absolute, `..`, null byte).
- **Giới hạn đã khai báo**: cơ chế này KHÔNG chống lại một tiến trình ác ý có
  quyền ghi cả binary lẫn metadata trong cache — checksum được pin tĩnh bảo vệ
  artifact hỏng/thay thế giữa đường truyền và cache state inconsistency, không
  phải một attacker với quyền ghi đĩa cục bộ.

## Supported platforms

| Tool          | linux/x64 | linux/arm64 | darwin/x64 | darwin/arm64 |
| ------------- | --------- | ----------- | ---------- | ------------ |
| gitleaks      | ✓         | ✓           | ✓          | ✓            |
| hadolint      | ✓         | ✓           | ✓          | ✓            |
| golangci-lint | ✓         | ✓           | ✓          | ✓            |
| opengrep      | ✓         | ✓           | ✓          | ✓            |

(Windows hiện không có asset cho tool nào trong bốn tool; manifest schema vẫn
chấp nhận key `windows/*` cho tool tương lai.)

## Dev and CI

- Dev: `pnpm prepare` (prepare-repo) chưa gọi toolchain-manager trong task này —
  chạy thủ công `bun run tools/cli/toolchain-manager install` khi cần. Tích hợp
  vào `prepare-repo`/CI là việc tiếp theo có chủ đích, không thuộc scope ở đây.
- CI: binary trong cache nằm ngoài workspace nên mỗi runner cần một lần
  `install` (có cache action nếu muốn); `check` là bước verify rẻ sau đó.
- Không phụ thuộc mạng trong unit test — download được mock qua `fetchFn`.
- Không version của tool nào được khai báo ngoài `toolchain.yaml`.

## Env overrides

- `TOOLCHAIN_MANAGER_ROOT` — root workspace (mặc định cwd; `toolchain.yaml` và
  `.toolchains/` được tìm ở đó).
- `TOOLCHAIN_MANAGER_BIN_DIR` — ghi đè bin dir mặc định.
- `XDG_CACHE_HOME` — ghi đè gốc cache người dùng.

## Testing

```sh
nx test toolchain-manager-cli
```

36 test: schema validation (đủ/thiếu/malformed checksum, platform lạ, tar.gz
thiếu executable), platform resolution, checksum mismatch, path traversal,
tar.gz extraction, version mismatch, cache hit/corruption, idempotency, lock
đồng thời, stale lock, metadata hỏng, `list --json`. Download luôn mock — không
test chạm mạng thật.
