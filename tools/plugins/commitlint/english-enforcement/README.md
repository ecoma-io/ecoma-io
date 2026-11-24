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

`commitlint` chạy bằng Node thuần (`lefthook` → `pnpm exec commitlint --edit`)
nên không load được TS của workspace. Gói này vì thế export bundle
`index.mjs` đã commit (esbuild bundle, tự chứa english-validator — thư viện
không có dependency).

## Rebuild bundle

Sau khi sửa source (của plugin hoặc của english-validator):

```sh
pnpm exec nx run english-enforcement:bundle
```

Target chạy esbuild rồi prettier-format lại artifact.
