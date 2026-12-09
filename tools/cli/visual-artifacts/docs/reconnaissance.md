# Repository Reconnaissance

Báo cáo tổng hợp từ Subagent A (repo recon) cho dự án Visual Artifacts. Mọi khẳng định đều có bằng chứng tại path trích dẫn. Dùng tài liệu này làm nguồn sự thật cho các phase sau thay vì conversation history.

## Nx conventions

- Project đăng ký qua `project.json`; hai lớp kiểm tra: json-schema-validator với `node_modules/nx/schemas/project-schema.json` và plugin `eslint-plugin-project-configuration` — rule `valid-metadata` bắt buộc `metadata` gồm `description`, `purpose`, `responsibilities[]`, `nonResponsibilities[]`, mỗi item ≤ 120 ký tự (`tools/plugins/eslint/project-configuration/src/rules/valid-metadata.ts`).
- Tags: `kind:tooling` cho tools. Project boundaries được enforce bằng `@nx/conformance/enforce-project-boundaries` trong `nx.json` (`nx conformance:check`). Deep import dạng `@workspace/*/**` bị cấm (`eslint.config.ts`).
- Nx plugins infer targets: `lint` (devtools dispatch qua `toolchain.yaml`), `test` (vitest run theo `vitest.config.*`; Go: `go test ./...`), `typecheck` (`tsc -b` theo tsconfig solution trio), `prepare`, `serve`, `golang`, `rust` (`tools/plugins/nx/*/src/plugin.ts`). Thêm project TS CLI mới không cần đăng ký target thủ công.

## CLI patterns

- **TS house pattern** (`tools/cli/language-policy`): entry `index.ts` (shebang + `runMain` của **citty**), `src/` với `defineCommand`, subcommand = một file wired qua `subCommands`. Chạy từ source qua **tsx**, không build step. Exit contract 0/1/2 khai báo trong metadata và README.
- Go house pattern (`devtools`, `code-review`, `db-migrator`): `main.go` + `internal/`, `run() int`, JSON output mode (`--result json`), golden snapshots `.snapshots/*.snap` + `-update` flag.
- Không có package.json nào ở project con — **toàn bộ JS deps nằm ở root package.json** (pnpm-lock `importers:` chỉ có `.`). Thêm dependency mới = sửa root `package.json`, phải tôn trọng overrides/allowBuilds trong `pnpm-workspace.yaml`.
- Generator chính thức cho CLI TS: `pnpm exec nx g @workspace/nx-plugin-generators:cli <name>` — tạo `tools/cli/<name>` với project name `<name>-cli`, citty entry, tsconfig trio, vitest config (coverage thresholds 80%), metadata stub cần viết lại đầy đủ (`tools/plugins/nx/generators/src/generators/cli/generator.ts`).

## Testing

- Vitest 5.1.2, config per-project `vitest.config.mts` (node env cho CLI, thresholds 80%, `globals: true`, timeout 120s).
- Unit test đặt cạnh file được test; integration test trong `tests/` với `tests/.fixtures/` (fixture lưu dạng `*.fixture` rồi rename khi copy — pattern `tools/cli/language-policy/tests/cli.test.ts`); e2e = Nx project riêng dưới `e2e/` (chưa tồn tại).
- Không dùng vitest snapshot trong repo; golden-file precedent chỉ ở Go (code-review).
- Helpers tái sử dụng: `@workspace/process` (`run`, `gitEnv`, timeout→`timedOut`, exit code là data), `@workspace/test-utils` (`createTempFixture`, `createGitRepo`).

## TypeScript & lint pipeline

- TypeScript ~6.0.3, strict, `allowImportingTsExtensions` (import .ts trực tiếp), `noUncheckedIndexedAccess`, moduleResolution bundler; tsconfig per-project là solution trio (tsconfig.json → lib + spec composite emitDeclarationOnly). Rule `targets-exist` ép mọi paths/files/references trỏ tới target tồn tại.
- devtools là dispatcher: per file type — prettier → eslint → opengrep → language-policy (class `code-text`). CLI TS phải qua được cả 4 lớp này.
- TS trong `tools/**` được typed-lint `strictTypeChecked` + `projectService` (no-floating-promises...).
- Commit scope = Nx project name → scope `visual-artifacts-cli`.

## .agents conventions

- SKILL.md: frontmatter YAML `name` (regex `^[a-z0-9]+(-[a-z0-9]+)*$`, ≤64, = tên thư mục) + `description` (≤1024); key khác pass-through (`allowed-tools` như browser-use). `devtools install` sync `.agents/skills` → `.claude/skills` + `.opencode/skills`; validate fail abort toàn bộ sync (`tools/cli/devtools/internal/agentconfig/sync.go`).
- Skill nhiều tài liệu dùng `references/*.md` (pattern `ui-ux`). `.agents/agents/` chưa tồn tại (machinery sẵn sàng, tool list đóng trong `frontmatter.go`).
- Skill markdown English-only (`eslint-plugin-agent-instructions/english-only` — paragraphs, table cells, frontmatter YAML); docs nội bộ khác: Vietnamese prose ≥30%, heading English.

## Relevant dependencies (root package.json + lockfile)

| Nhóm              | Hiện có                                                                                                                                       | Ghi chú                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Schema validation | ajv ^8.20.0 (direct)                                                                                                                          | zod chỉ là override floor, không direct |
| CLI parsing       | citty ^0.2.2 (house pattern)                                                                                                                  |                                         |
| HTML parsing      | jsdom ^31, happy-dom ^21, parse5 (transitive)                                                                                                 | dùng được cho validation artifact       |
| Graph layout      | không có gì (elkjs/d3/dagre/mermaid/viz đều vắng)                                                                                             | cần thêm dep hoặc hand-rolled           |
| Video             | không có gì; không ffmpeg hệ thống                                                                                                            | engine phải tự đóng gói encoder         |
| Browser           | playwright 1.65.1 + @playwright/test ^1.65.2; chromium provisioned bằng `pnpm exec playwright install` (CI cache qua setup-playwright action) |                                         |
| Tiện ích          | esbuild 0.28, yaml 2.9, tsx 4.23, tslib                                                                                                       |                                         |

Không tồn tại HTML report generator nào trong repo; SVG precedent duy nhất là ecoma-logo (inline SVG constants + SSR test).

## Environment

- Node 24.22.3 (`.node-version`; local 24.20.0), pnpm 12.23.0, Go 1.27.4, không có ffmpeg/ffprobe.
- `minimumReleaseAgeStrict: true` trong pnpm-workspace.yaml; dependency mới phải qua overrides floors.
- CI gates: format-check, `nx affected -t lint,test,typecheck`, `nx conformance:check`, commitlint, signing, gitleaks/trivy.

## Derived decisions (Lead Agent)

- **D1 (tiền quyết định, chờ adversarial review)**: CLI viết bằng TypeScript/citty theo generator house pattern — lý do: video ecosystem (Node-only), HTML/JS validation (jsdom/happy-dom có sẵn), generator chính thức chỉ có cho TS, tsx run-from-source khớp conventions. Go sẽ phải bridging sang Node cho toàn bộ renderer.
- **D2 (tiền quyết định)**: integration tests spawn CLI thật qua tsx trong temp repo (pattern language-policy); không tạo project e2e/ mới trong phạm vi này.
- Mở: video engine, graph layout, danh sách lệnh CLI v1 — chờ kết quả nghiên cứu tooling.
