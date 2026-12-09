# DEC-0001: CLI implementation language is TypeScript with citty

Status: Accepted (adversarial review Phase 0: APPROVE WITH FIXES, F8 đã resolve)

## Context

Visual Artifacts cần một CLI trong `tools/cli/`. Repository có hai house pattern: Go CLI (devtools, code-review, db-migrator — main.go + internal/) và TS CLI (language-policy — citty + tsx run-from-source). Dự án cần: render HTML artifact với JS/SVG inline, validate HTML, và tích hợp video ecosystem vốn chỉ tồn tại trên Node.

## Decision

CLI viết bằng TypeScript, dùng generator chính thức `@workspace/nx-plugin-generators:cli` (citty), chạy từ source qua tsx, exit contract 0/1/2. Subcommand = một file wired qua `subCommands` (capability của citty 0.2.2 + convention trong generator template; lưu ý adversarial review F8: chưa có CLI multi-command nào đang sống trong repo — Phase 2 phải test hành vi help/error/exit-code của citty subcommands bằng thực nghiệm).

## Alternatives

- Go (3/4 CLI hiện có): ecosystem video (HyperFrames/Remotion) là Node-only; HTML parsing/validation phải bridge sang Node; không có Go generator.
- Bash/script: không có contract types, không test được nghiêm túc.

## Consequences

- Nhận citty + tsx runtime, khớp lint pipeline (prettier → eslint → opengrep → language-policy) và typed-lint strictTypeChecked cho tools/**.
- Project name theo generator: `visual-artifacts-cli` (= commit scope).
- Deps thêm vào root package.json (single importer), không có package.json per-project.
