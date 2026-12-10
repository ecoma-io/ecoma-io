# W4 — SKILL.md section draft (Stage B)

Trạng thái: draft để Coordinator áp vào `.agents/skills/visual-artifacts/SKILL.md` (file này thuộc
quyền sở hữu của Coordinator; W4 không tự sửa). Toàn bộ nội dung draft bên dưới là tiếng Anh
theo đúng chuẩn của `SKILL.md`; phần giải thích trong tài liệu này viết tiếng Việt.

Nguyên tắc áp dụng: chỉ bổ sung, không viết lại các section có sẵn. Có bốn điểm chèn:

1. **Step 1 — Preconditions**: cập nhật câu liệt kê scope của `list --json` để nêu đủ 9 artifact
   types (thay câu "currently: ..." hiện tại bằng bản draft 1 ở dưới).
2. **Step 2 — Choose the artifact type**: chèn các hướng dẫn authoring cho 5 loại mới vào SAU
   phần `design-tokens` và TRƯỚC heading `## Step 3 — Build` (bản draft 2).
3. **Step 3 — Build**: bổ sung 5 source adapter mới vào danh sách bullet (bản draft 3) và thêm
   các ví dụ build (bản draft 4) vào khối bash hiện có.
4. **Hard rules**: không đổi. Step 4/5 và bảng exit code giữ nguyên vì pipeline build/validate/
   inspect của 5 loại mới tái dùng trọn vẹn cơ chế hiện có.

Ghi chú kỹ thuật cho người áp: draft viết theo đúng payload contract đã ship trong Stage B
(`src/domain/types/{architecture-map,context-map,domain-model,flow-map,timeline}.ts` và
`src/sources/{adr-log,git-history,nx-architecture,package-graph,context-inventory}.ts`).
Nếu Coordinator chưa merge diff của `src/commands/build.ts` (allowlist generic) thì các ví dụ
`--source-type` mới sẽ exit 2 — cần merge bộ diff shared-file trong báo cáo Stage B trước.

## Draft 1 — replace the parenthetical list in Step 1

```markdown
- Run `list --json` to see the registered artifact types, formats and renderer
  pairs. Only what `list` reports is buildable; anything else is out of scope
  (currently: types `codebase-map`, `report`, `design-tokens`, `video`,
  `architecture-map`, `context-map`, `domain-model`, `flow-map` and `timeline`;
  formats `html` and `mp4`; one html pair per html type plus `(video, mp4)`).
```

## Draft 2 — insert after the design-tokens block in Step 2

```markdown
For an `architecture-map` (C4-style structure), model the system, not the
repo tree:

- Elements are `person` and `software-system` at the top; `container` must
  declare a `software-system` parent and `component` a `container` parent.
  Every element states what you verified (technology, description) — never
  invented.
- Declare the views you need (`landscape`, `context`, `container`,
  `component`, `deployment`, `filtered` with `includes`) instead of one
  overloaded scene; the renderer lays out each view separately and keeps
  containers inside their owning system's boundary.
- `deployment` views describe real nodes with `instances` referencing real
  container ids. `filtered` views exist to answer one narrow question
  (for example one service's internals) — keep their `includes` minimal.
- Relationships carry `sync`/`async` interaction; `tags: ['primary']`
  highlights the path the reader question is about.

For a `context-map` (DDD bounded contexts), keep it to real contexts:

- One node per bounded context with `classification` (`core`, `supporting`,
  `generic`) and `owner` when known; ids match the `libs/contexts/`
  directory names when the context exists in code.
- Every relationship names its real integration `pattern` (`partnership`,
  `shared-kernel`, `customer-supplier`, `conformist`,
  `anticorruption-layer`, `open-host-service`, `published-language`,
  `separate-ways`) — pick it from how upstream/downstream actually
  integrate, not from aspiration.

For a `domain-model`, draw invariants, not tables:

- One boundary per `aggregate`; aggregate members (`entity`,
  `value-object`, `domain-event`, `domain-service`, `policy`) carry
  `aggregate: '<aggregate-id>'`; loose elements (`port`, `read-model`,
  `external-model`) stay outside boundaries.
- `identity` states the semantic identity type of entities and aggregates.
  Relationship kinds are closed (`associates`, `references`, `emits`,
  `handles`, `implements`, `uses`); `emits` renders as an async edge.

For a `flow-map` (ordered code or data flow), sequence beats topology:

- `subject` is `code` or `data`; participants are `actor`, `service`,
  `store`, `queue` or `external`. Steps render in payload order — the
  reader follows them top to bottom, so keep the order real.
- Each step states `from`, `to`, a verb `label`, `kind` (`sync`/`async`)
  and, when the step moves something, a `transfer` with the artifact
  `name` and its `shape`. A flow is grounded in real entry points; do not
  invent hops to look complete.

For a `timeline`, one ontology per artifact:

- `architecture-decisions` events may carry decision `status`
  (`proposed`, `accepted`, `superseded`, `deprecated`, `rejected`);
  `development-history` events must not carry a status.
- Dates are real calendar dates (`YYYY-MM-DD`). Ground events in evidence
  refs (`file`, `commit`, `command`, `url`, `artifact`, `observation`)
  exactly like report evidence — an ungrounded decision entry is a guess,
  not knowledge.
```

## Draft 3 — add to the source-type bullets in Step 3

```markdown
- `adr-log`: `<source>` is a directory of ADR markdown files. The adapter
  parses `Status`/`Date` headings into `architecture-decisions` timeline
  events and reports unparsable files as `VA-ADR-UNPARSED` warnings — read
  the findings and fix the source files, do not silence them.
- `git-history`: no `<source>` argument; the adapter maps the recent
  `git log` of the current directory into a `development-history` timeline.
- `nx-architecture`: no `<source>` argument; the adapter reads the live Nx
  workspace graph (`nx graph`) and maps each root bucket (apps, libs,
  tools, iac/infras, e2e) to a software system with the projects as
  containers.
- `package-graph`: `<source>` is a JSON document listing workspace packages
  (a plain array of `{ name, path, dependencies }` entries or a pnpm
  `importers` document); the adapter emits a `codebase-map` payload.
- `context-inventory`: no `<source>` argument; the adapter scans
  `libs/contexts/` directory names and their `project.json` metadata into
  a `context-map` payload skeleton — edit the generated payload into the
  real relationship patterns before building the final artifact.
```

## Draft 4 — add build examples to the Step 3 bash block

```bash
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type nx-architecture --out architecture.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type context-inventory --out contexts.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type adr-log docs/adr --out decisions.html
pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type git-history --out history.html
```
