# Deployment platform design (Pulumi IaC)

> Tài liệu thiết kế nền tảng deploy: production / staging / preview / local.
> Quyết định đã chốt với owner (2026-12-09), đã qua adversarial-analysis (4 analyst + 1 challenger, evidence từ docs chính thức Cloudflare/Pulumi). Tham chiếu PoC: `tmp/poc-preview-container-v8` (nghiên cứu, không deploy), memory `ecoma-preview-container-poc`.

## Purpose and scope

Thiết kế hệ thống IaC Pulumi (TypeScript) quản toàn bộ vòng đời triển khai của Ecoma: hạ tầng chung, workload Cloudflare, preview per-PR và local per-worktree. Ngoài phạm vi: tầng deploy/infra — KHÔNG bao gồm code ứng dụng, schema migrations (thuộc `db-migrator`, chỉ thiết kế điểm nối), hay CI build/test (thuộc ci-*).

## Environments

| Env       | Runtime apps                       | Data plane                                    | DNS domain                        | State backend                  | Trigger deploy                                   |
| --------- | ---------------------------------- | --------------------------------------------- | --------------------------------- | ------------------------------ | ------------------------------------------------ |
| `local`   | workerd container (worktree)       | PG + pgbouncer + O2 container local           | `.localhost` / hosts              | local file, không passphrase   | `nx deploy` thủ công per worktree                |
| `preview` | workerd container trên VPS staging | pgbouncer → shared PG, schema `pr_<n>`        | `pr-<n>.preview.<staging-domain>` | R2 bucket preview + passphrase | PR opened / synchronize; destroy khi close/merge |
| `staging` | Cloudflare Workers (account B)     | Hyperdrive → PG VPS staging, schema `staging` | `<staging-domain>`                | R2 bucket staging + passphrase | push to main                                     |
| `prod`    | Cloudflare Workers (account A)     | Hyperdrive → PG VPS prod, schema `prod`       | `<prod-domain>`                   | R2 bucket prod + passphrase    | release published                                |

Tên schema = `deployment_id` dùng chung cho O2 filter — không có bảng mapping. Enum env 4 token: `local|preview|staging|prod`.

## Topology

### Production (Cloudflare account A + domain A + VPS prod)

- Workers chạy trên CF; DNS zone + wildcard records do Pulumi quản trên account A.
- VPS prod: Docker chạy PostgreSQL (image `iac/containers/postgresql`, PG18 + TimescaleDB + pgvector + pgvectorscale + bloom + pg_fts) và OpenObserve.
- Workers → PG qua **Hyperdrive** (thay pgbouncer): transaction pooling, caching **tắt** trong config (parity với preview — caching mặc định BẬT và không invalidate khi write), chỉ dùng driver postgres.js / node-postgres (named prepared statements), statement cap 60s → migrations KHÔNG đi qua Hyperdrive.
- PG origin: cert **publicly trusted** (Let's Encrypt DNS-01 qua CF API — Hyperdrive validate WebPKI mặc định) + firewall **allowlist shared Cloudflare IP ranges** (không tồn tại IP riêng cho Hyperdrive). Lựa chọn thay thế: cloudflared Tunnel + Access — nhưng AOP không tương thích Tunnel; Tunnel là upgrade path, không phải baseline.

### Staging (Cloudflare account B + domain B + VPS staging)

- Workers chạy trên CF (account B); topology data plane giống prod (Hyperdrive, schema `staging`).
- VPS staging host **toàn bộ preview**: Docker chạy PostgreSQL + pgbouncer + OpenObserve + Traefik + N container workerd preview.
- Preview: TLS terminate tại CF edge; CF → Traefik plain HTTP port 80; Traefik route theo docker labels (Pulumi quản labels) tới container `pr-<n>`.

### Local (per worktree)

- Mỗi worktree một stack Pulumi riêng trên local backend: MỘT container all-in-one từ image `iac/containers/preview` (PG + pgbouncer + OpenObserve + workerd + **ingress crate** chạy chung, sh supervisor) — TLS edge dùng cert dev wildcard `*.fbi.com` commit sẵn trong `iac/programs/local/certs` (SNI routing), mỗi webapp mount bundle `.output` vào `/opt/app/apps/webs/<app>` với `-w` hot reload; host per app `[app-name]-[slug].fbi.com`.
- Không CF, không Hyperdrive, không network per stack (mọi service ở loopback trong container); schema `local_<base64url(sha256(worktree path))>` per worktree; port host publish: O2 UI, ingress HTTP/HTTPS.

## Pulumi program layout

Ba Nx projects dưới `iac/programs/`, mỗi program một unit code, stack là unit deploy:

| Program                 | Stacks                                                                              | Resources                                                                                                                                                                                                                                                  | Provider                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `iac/programs/platform` | `staging`, `prod`                                                                   | CF zone + DNS wildcard `*.preview.<domain>` (staging) + records; Workers + Hyperdrive configs (caching off); VPS shared: PG container, pgbouncer, O2, Traefik. Cert LE và firewall CF-IP là **prerequisite** vận hành trên VPS, không phải resource Pulumi | 2× `cloudflare.Provider` (token account A/B) + 2× `docker.Provider` (`ssh://<vps-user>@<host>`) |
| `iac/programs/preview`  | `pr-<n>` (mỗi PR một stack)                                                         | Container workerd của PR với Traefik labels; `CREATE SCHEMA pr_<n>` + `CREATE ROLE pr_<n>_rw` + `ALTER ROLE ... SET search_path`; KHÔNG tạo DNS record (wildcard đã có từ platform#staging)                                                                | `docker.Provider` (VPS staging) + `local.Command` chạy psql superuser qua `ssh ... docker exec` |
| `iac/programs/local`    | 1 stack per worktree, tên stack = schema `local_<base64url(sha256(worktree path))>` | Bộ container data plane + workerd + ingress self-signed; schema/role worktree; config qua env `ECOMA_LOCAL_*`                                                                                                                                              | `docker.Provider` local socket                                                                  |

Quy tắc bắt buộc:

- Mọi resource **pin provider tường minh** (không dựa default provider) — 2 CF accounts + 2 VPS trong cùng program rất dễ nhầm.
- Shared-infra resources nằm trong `platform` stack: `protect: true`, chỉ người chạy `pulumi up` qua PR merge to main (staging) / release (prod). Per-PR stack chỉ phụ thuộc outputs qua `StackReference` (cùng backend R2 — hợp lệ; **StackReference không đọc chéo backend** — local không bao giờ StackReference sang R2).
- Config per-env của `platform`: `pulumi.<env>.yaml` trong repo (không secrets), secrets nhập qua `pulumi config set --secret`.
- `project.json` của mỗi program khai báo targets tường minh (không plugin inference cho IaC): `deploy` (`pulumi up -y -s <stack>`), `destroy`, `refresh` — platform/preview guard env `PULUMI_STACK` + `PULUMI_CONFIG_PASSPHRASE` (`:?` fail-fast khi thiếu). `iac-local` chạy cả ba target qua entry chung `scripts/stack.ts` (subcommand `up|destroy|refresh`): script tự `pulumi login --local`, `stack select || stack init` với tên stack = `localSchema(worktreePath)`, tag lại image preview rồi `pulumi up --refresh -y`; target `deploy` `dependsOn` build của `preview-container`, và script mặc định `PULUMI_CONFIG_PASSPHRASE=''` (empty passphrase cho local đã được chấp nhận trong section State and secrets). Metadata block đầy đủ theo AGENTS.md.

## State and secrets

- 3 bucket R2: `ecoma-pulumi-preview`, `ecoma-pulumi-staging`, `ecoma-pulumi-prod` (region auto, S3 API endpoint `s3ForcePathStyle=true`). Login: `pulumi login 's3://<bucket>?endpoint=<acct>.r2.cloudflarestorage.com&s3ForcePathStyle=true&region=auto'`.
- Locking DIY backend default-on, per-stack lock file → nhiều PR deploy song song an toàn (chỉ cần đúng 4 S3 actions). Stale lock (run bị SIGKILL) được dọn bằng janitor + `pulumi cancel`/lock delete.
- Passphrase secrets provider per bucket; passphrases + R2 creds + CF tokens ×2 + SSH key + GHCR PAT nằm trong **GitHub Environments** (`preview`, `staging`, `prod`) — environments cần protection rule; fork PR không nhận secrets mặc định (CONFIRMED).
- Blast radius: leak passphrase preview chỉ lộ preview. Passphrase rotation: `pulumi stack change-secrets-provider` per stack. CF token rotation không đụng state.
- Local: `pulumi login --local` + passphrase rỗng — chấp nhận plaintext secrets local vì secrets local là giá trị dev.

## CI workflows

| Workflow              | Trigger                                                                                          | Việc                                                                                                                                                                                      | Concurrency                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deploy-preview.yaml` | `pull_request` opened/synchronize → up `preview#pr-<n>`; `closed` → destroy + `DROP SCHEMA/ROLE` | Chạy trong GH environment `preview`; image đã build bởi CI (GHCR), pull bằng PAT `read:packages` trên VPS                                                                                 | group `deploy-pr-<n>` — key theo **PR number** (ổn định qua rename branch); cancel-in-progress `true` chấp nhận được vì `up` là declarative — run sau tự converge; run bị kill giữa chừng để lại stale lock → janitor |
| `deploy-staging.yaml` | `push` to main                                                                                   | up `platform#staging` + `db-migrator` apply vào schema `staging` (DDL đi thẳng PG, không qua Hyperdrive)                                                                                  | group `staging`, cancel-in-progress `false`                                                                                                                                                                           |
| `deploy-prod.yaml`    | `release` published                                                                              | up `platform#prod` + migrations vào `prod`                                                                                                                                                | group `prod`                                                                                                                                                                                                          |
| `janitor.yaml`        | schedule 30 phút                                                                                 | Reconcile: R2 stacks `pr-*` vs open PRs; schemas `pr_*`/`local_*` + roles vs nguồn sự thật; containers labels vs stacks. Dry-run mặc định, in report; `--apply` chỉ trong manual dispatch | —                                                                                                                                                                                                                     |

Nguyên tắc: workflow deploy tách hẳn ci-* (không dùng chung concurrency group ci-pr); runner → VPS bằng SSH key không passphrase của user `ecoma-deploy` (quyền: docker socket qua group docker, không sudo); image pull credential nằm trên VPS (`docker login` một lần trong provisioning, PAT rotate theo lịch).

## Security design

- **Header trust policy** tại Traefik: strip toàn bộ `cf-*` và `x-forwarded-*` từ inbound client (chỉ CF được phát); fill-if-absent của ingress crate KHÔNG dùng ở preview — chỉ dùng ở local (không có CF thật). Location headers (`cf-ipcountry`…) cần opt-in **Managed Transforms** per zone — Pulumi quản trên CF zone staging.
- Traefik entrypoint :80, firewall VPS allowlist CF ranges (nếu bypass CF thì connection bị drop); upgrade path: zone-level Authenticated Origin Pulls (cert riêng per zone, Traefik verify client cert) + CF Full (strict).
- Origin PG cert LE DNS-01 — gia hạn tự động (job trên VPS hoặc qua DNS provider của Pulumi), PG `ssl=on`.
- Secrets inventory: xem bảng ở section State and secrets; không secret nào nằm trong `pulumi.<env>.yaml` dạng plaintext.

## Database schema and role lifecycle

Naming (đã chốt):

| Env            | Schema                                                                                       | Role                     | Sống/Chết                        |
| -------------- | -------------------------------------------------------------------------------------------- | ------------------------ | -------------------------------- |
| local          | `local_<base64url(sha256(abs path))>`, cố định 49 ký tự + `COMMENT ON SCHEMA` chứa full path | cùng tên schema          | janitor: path hết tồn tại → drop |
| preview        | `pr_<n>`                                                                                     | `pr_<n>_rw`              | destroy theo PR                  |
| staging / prod | `staging` / `prod`                                                                           | `staging_rw` / `prod_rw` | persistent                       |

- Cơ chế search_path: **role-scoped** — `ALTER ROLE <role> LOGIN SET search_path = <schema>, public`. GUC được PG áp lúc backend login và đã kiểm chứng qua pgbouncer ngay sau cold start; dưới transaction pooling, backend sống lâu có thể bị reset mất session state (PoC bắt được một session trả `current_schemas` mặc dù `pg_db_role_setting` đúng) → đường chắc chắn là client `SET search_path` per connection; app code không qualified name; `public` giữ extension objects (pgvector, TimescaleDB…).
- pgbouncer auth cho deployment role: **verifier-pinned userlist** — SCRAM verifier (salt deterministic từ role password để Pulumi diff ổn định) ghim đồng thời vào `userlist.txt` (client auth, entry không-dynamic → cold start login tức thì, không đụng `auth_query`) và làm password literal của role trong PG (`ALTER ROLE … PASSWORD '<verifier>'`) để server-side SCRAM passthrough thấy cùng secret; kèm entry plaintext cho `postgres` (pgbouncer cần plaintext cho login server-side của chính nó). `auth_query`/`auth_user` giữ làm fallback cho per-PR roles trên staging (một dòng config, pool per user/db); rủi ro chưa kiểm chứng: các role đi `auth_query` có thể fail trong giây đầu sau mỗi lần pgbouncer restart.
- db-migrator (work item: thêm real `Database` adapter + target `--schema`): tracking table nằm TRONG mỗi schema → forward-only chain độc lập per env; baseline từ GitHub Releases (đã có trong thiết kế db-migrator); chạy trong deploy-staging/deploy-prod workflow, DDL thẳng PG.
- Preview schema tạo trong `preview` stack (resource Command idempotent), drop trong destroy: `DROP SCHEMA ... CASCADE; DROP OWNED BY ...; DROP ROLE ...`.

## Observability envelope

Shared O2 trên mỗi VPS; mọi row/event bắt buộc gắn envelope qua **shared lib mới `libs/foundation/observability`** (không có lib sẵn để reuse — một lib nhỏ là chính đáng theo repo discipline):

- Fields: `env` (4-token), `deployment_id` (= schema name), `pr` (number|null), `service` (Nx project name).
- Ingest: `/_json` endpoint như v8; stream per VPS là đủ, lọc bằng envelope fields.
- mail-sink/version-router và mọi worker production phải import envelope lib (contract test chốt field bắt buộc).

## Tool mapping after the topology shift

| Tool                     | Local                                   | Preview (VPS staging) | Staging (CF B)               | Prod (CF A) |
| ------------------------ | --------------------------------------- | --------------------- | ---------------------------- | ----------- |
| ingress crate            | TLS edge self-signed + header emulation | — (Traefik thay)      | —                            | —           |
| version-router           | optional                                | matrix routing per PR | service bindings + CF config | như staging |
| mail-sink                | contract double                         | contract double       | real Email Routing           | real        |
| ingress header emulation | bật                                     | tắt (trust policy)    | —                            | —           |

Version matrix config: preview = artifact sinh per PR (generator thuộc phạm vi generator project — **open**); staging = cặp release-candidate pin; prod = current-only.

## First experiments (risk-ranked)

1. **Hyperdrive → VPS PG**: staging PG + cert LE + Hyperdrive config (caching off) + worker test query. Rủi ro lớn nhất, chặn mọi env CF-native.
2. **R2 backend smoke**: login, up, 2 stack song song, stale-lock recovery.
3. **Traefik + CF allowlist**: bypass test từ non-CF IP phải bị drop; header `cf-*` phải khớp CF thật.

## Revisit triggers

- RAM VPS staging > 70% hoặc > ~40 preview song song → xét escape path CF-native preview (per-PR CF Workers + workers.dev / route wildcard).
- Workers VPC GA → xem lại private connectivity (thay public PG + allowlist).
- Hyperdrive có sẵn stable egress IP → đơn giản hoá firewall.
- Per-request search_path gây đau trong app code → xem lại role model.

## Decision log (owner-approved summary)

1. 2 CF accounts + 2 domains riêng biệt (prod/staging) — blast radius + rate limit isolation; $5/mo bỏ ra để mua isolation.
2. Workers trên CF cho staging/prod; preview self-host workerd trên VPS staging — giữ fidelity PoC (hot reload, 100% observability, bindings) với chi phí VPS.
3. Hyperdrive thay pgbouncer cho prod/staging; pgbouncer chỉ cho preview — đúng runtime path của từng env.
4. Schema-per-deployment, role-scoped search_path — isolation rẻ, cleanup rẻ, migration chain per schema.
5. R2 + passphrase per env; local không passphrase — blast radius giới hạn per env.
6. Preview lifecycle fully automated + janitor reconcile — no orphans.
7. TLS terminate tại CF; Traefik labels Pulumi-managed; firewall CF-IP — ít chứng chỉ phải vận hành nhất.
