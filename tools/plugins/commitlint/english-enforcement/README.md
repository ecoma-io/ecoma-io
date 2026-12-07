# English enforcement commitlint plugin

## Description

Plugin commitlint bắt buộc commit message thuần tiếng Anh, bọc thư viện
`libs/foundation/quality/english-validator` thành rule `english-only`. Rule chạy
`validateEnglishOnly` trên toàn bộ message (header + body + footer, không
exempt code block) và chỉ surface verdict **BLOCK** ở mức `error`.

Plugin còn rule `ascii-only-header`: title phải ASCII thuần 100%. Đây là
nơi duy nhất quản **charset policy** — thư viện chỉ quản ngôn ngữ nên bỏ
qua hoàn toàn dấu câu/ký hiệu/emoji (body chấp nhận tất cả). Dấu cấu trúc
conventional commits `(` `)` `:` `!` đều là ASCII (<128) nên không bao giờ
bị chặn nhầm ở dạng `chore(deps): [desc]`.

## Surface policy

- **BLOCK**: fail hook — script bị cấm, ký tự có dấu, từ STRONG trong
  wordlist.
- **REVIEW**: KHÔNG bao giờ fail hook (chỉ tồn tại trong API của thư viện,
  vd "update tai lieu" — 2 từ WEAK cùng ngôn ngữ).
- **ALLOW**: thông qua.

Lý do: REVIEW là tín hiệu "đáng ngờ nhưng chưa chắc" — nếu fail hook thì
mỗi false positive sẽ kẹt người dùng ngay tại `git commit`, không có cách
khác để giải thích hay ghi đè an toàn.

## Loading mechanism

`commitlint` load config qua `@commitlint/load`, vốn transpile TypeScript
tại thời điểm load bằng `jiti`. Vì vậy `commitlint.config.ts` import trực
tiếp `index.ts` của plugin (extension `.ts` khai báo tường minh) và chuỗi
import kéo theo — `src/*` của plugin cùng `english-validator` — được
transpile theo cùng cơ chế. Không có bundle đã commit và không có build
step: sửa source của plugin hoặc của english-validator có hiệu lực ngay ở
lần chạy `pnpm exec commitlint` tiếp theo (hook `commit-msg` của devtools
gọi đúng lệnh này).
