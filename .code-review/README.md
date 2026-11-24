# Code Review Rules

Cấu hình rule review cho CLI `tools/cli/code-review`. CLI tự nạp file này ở tier project khi chạy trong repo (`<repo root>/.code-review/rule.json` được phát hiện tự động qua `git rev-parse --show-toplevel`). Flag `--rule` thay thế toàn bộ cấu hình này; ngoài ra còn tier global tại `~/.code-review/rule.json`. Thứ tự ưu tiên: custom (`--rule`) > project (file này) > global > built-in docs của CLI.

## Entry order

QUAN TRỌNG: resolver dùng first-match-wins — trong mỗi tier, entry khớp đầu tiên theo thứ tự khai báo thắng, các entry sau bị bỏ qua với path đó. Vì vậy pattern cụ thể phải khai báo TRƯỚC pattern rộng. Ví dụ: `.code-review/**` đứng trước `**/*.md`, `tools/plugins/nx/**/*.ts` đứng trước `tools/**/*.ts`. Khi thêm entry mới, chèn đúng vị trí theo thứ tự từ cụ thể đến chung; sai thứ tự thì pattern rộng sẽ nuốt path và rule cụ thể không bao giờ được áp dụng.

## Schema

| Field               | Bắt buộc | Ý nghĩa                                                                                                   |
| ------------------- | -------- | --------------------------------------------------------------------------------------------------------- |
| `path`              | Có       | Glob pattern so khớp path file đã thay đổi (không phân biệt hoa/thường, hỗ trợ `**` và brace `{a,b}`).    |
| `rule`              | Không    | Văn bản rule nội dòng (markdown).                                                                         |
| `rule_file`         | Không    | Path file `.md` chứa rule, tương đối tính từ thư mục `.code-review/`; file phải tồn tại và tối đa 64 KiB. |
| `merge_system_rule` | Không    | Khi `true`, gộp rule này với tài liệu built-in theo ngôn ngữ của file (system trước, rule này sau).       |

`rule` và `rule_file` đều optional nhưng mỗi entry phải có ít nhất một — thiếu cả hai là usage error (exit 2). Có cả hai thì rule nội dòng đứng trước, nội dung `rule_file` được nối sau. Toàn bộ `rule.json` tối đa 256 KiB.

## Language policy

README này viết tiếng Việt (prose tiếng Việt, heading tiếng Anh) theo chính sách ngôn ngữ trong `AGENTS.md` gốc. Các rule body trong `rules/` DÙNG TIẾNG ANH một cách chủ đích: chúng là prompt asset được inject thẳng vào prompt tiếng Anh của LLM review, đồng nhất với tài liệu built-in `internal/rules/docs/*.md` của CLI.

## Built-in language rules

Rule nền tảng theo ngôn ngữ (Go, Rust, SQL, Handlebars, ~70 ngôn ngữ khác) KHÔNG nằm ở đây — chúng là built-in docs của CLI `tools/cli/code-review` (`internal/rules/docs/`), trong đó bộ nền tảng chính vendored nguyên văn từ `alibaba/open-code-review` (Apache-2.0, xem `internal/rules/docs/NOTICE.md`). CLI tự inject doc built-in cho mọi file theo đuôi; entry trong `rule.json` chỉ bổ sung house rules của repo này qua `merge_system_rule`.

## Excludes

| Pattern                                                    | Lý do                                                    |
| ---------------------------------------------------------- | -------------------------------------------------------- |
| `pnpm-lock.yaml`                                           | Lockfile sinh tự động, không review.                     |
| `go.work.sum`                                              | Checksum sinh tự động của Go workspace.                  |
| `**/vendor/**`                                             | Code vendored (36 file), không phải code ta viết.        |
| `**/test/golden/**`                                        | Golden file dùng để so khớp (HTML 1–2.7 MB).             |
| `**/testdata/**`                                           | Dữ liệu test cố định.                                    |
| `**/*.golden`                                              | Golden file theo đuôi file.                              |
| `tools/cli/archify/assets/**`                              | Asset build của archify, không phải source.              |
| `tools/cli/archify/src/foundation/generated-validators.ts` | File sinh tự động, 2.75 MB.                              |
| `.agents/skills/**/examples/**`                            | Ví dụ mẫu trong skill — sample data được miễn ngôn ngữ.  |
| `**/locales/**`                                            | Nội dung i18n là product data, miễn chính sách ngôn ngữ. |
| `**/*.min.js`                                              | Bundle đã minify.                                        |

## Extending

Thêm rule mới:

1. Viết nội dung rule vào file `.md` phù hợp trong `rules/` (tạo file mới nếu là miền chưa có).
2. Thêm entry vào `rules[]` trong `rule.json`, chèn đúng vị trí theo thứ tự từ cụ thể đến chung (xem mục Entry order).
3. Chạy lại CLI để validate — lỗi cấu hình trả về exit 2 với tiền tố `usage:`.
