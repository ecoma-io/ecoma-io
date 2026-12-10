# W1 PR walkthrough — SKILL section draft

Bản nháp này là phần bổ sung cho `.agents/skills/visual-artifacts/SKILL.md`, hợp nhất theo workflow hiện có của skill (Step 1 → Step 5). Nội dung chỉ được áp dụng sau khi block đăng ký trong `tools/cli/visual-artifacts/src/index.ts` đã có ba dòng đăng ký `pr-walkthrough` (artifact type, source adapter `git-pr`, renderer html). Khi merge vào SKILL.md: mục "Step 2b" chèn mới sau Step 2; các dòng liệt kê trong "Step 1" và "Step 3" bổ sung vào list hiện có; "Hard rules" bổ sung hai dòng cuối.

## Step 1 amendment

Thêm vào list ở Step 1:

- types: `pr-walkthrough`; formats: không đổi; pairs: thêm `(pr-walkthrough, html)`.

## Step 2b — PR walkthrough: collect first, then interpret

A `pr-walkthrough` artifact is an evidence-backed walkthrough of a real git
commit range. The pipeline splits the payload into three provenance blocks and
the build probes every claim the agent authors against the facts collected
from the repository — a lie in the interpretation fails the build.

### Workflow

1. **Collect.** Inspect the real range yourself before writing anything:
   `git log <base>..<head>`, `git diff <base>..<head> --stat`, and for a
   GitHub pull request `gh pr view <N> --json ...`. Never author from memory
   or from a summary someone else wrote.
2. **Author the interpretation file.** A JSON document (outside the payload
   wrapper, loaded through `--interpretation`) with
   `interpretation_schema_version: 1` and only the sections you actually have
   content for: `title`, `executive_summary` (`text`, optional `risk_level`,
   optional `evidence`, optional `fact_refs`), `narrative` (entries tied to
   `commit_oids` with optional verbatim `quote` and `evidence`),
   `walkthrough` (ordered steps, each with `paths` that exist in the change
   set), `findings` (each with `id`, `title`, `detail`, `severity`,
   `confidence`, `status`, `evidence`), and optional `focus_requests`
   (paths to embed as hunks). The file must stay inside the workspace.
3. **Build.**
   `pnpm exec tsx tools/cli/visual-artifacts/index.ts build --source-type git-pr --base <ref> --head <ref> --interpretation <file> --out walk.html`
   — run from the repository root whose range you cite (`process.cwd()` is the
   workspace). Add `--repository <owner/name> --pr <N>` only when `gh` is
   authenticated; without them the pull request facts block is recorded as
   `collected: false` with the reason, and the build still succeeds.
4. **Validate** with `validate walk.html --json` (exit 0 required), then do
   the reader check exactly as in Step 2.

### Honesty rules

- `quote` must be a verbatim substring of the cited source (commit message
  body, review body or comment body the entry references). Paraphrase goes in
  `text`, never in `quote`.
- Every `fact_ref` must name a fact the payload carries: `f:<path>` for a
  changed file, `c:<oid>` for a commit, or a gh row id (`rev-NNN`, `cmt-NNN`).
  Unknown references fail the build.
- Evidence must resolve: `commit` oids must exist in the range's repository,
  `file` evidence must name a file present at the cited revision, and a cited
  line range must intersect the embedded hunks for that file.
- `focus_requests` paths outside the change set are downgraded with a warning
  and dropped from focus — list only files that matter to the story.
- Findings need at least one resolvable evidence entry; `confidence` states
  what the evidence actually supports.

### Build-time gates that fail the artifact

All of these are error findings — the CLI writes nothing and exits 1: unknown
commit or missing file at a revision, line range outside the embedded hunks,
quote not verbatim, unknown `fact_ref`, focus file not in the change set,
`gh` recorded oids diverging from the local range, or a payload above the
byte cap (raise it with the `VA_WALK_MAX_PAYLOAD_BYTES` env var; large ranges
should narrow `focus_requests` instead).

### Inline sources are forbidden

`pr-walkthrough` requires the `git-pr` source adapter. An inline wrapper with
`artifact_type: "pr-walkthrough"` is rejected with `VA-SOURCE-TYPE-DISALLOWED`
at build time, and `validate` re-checks the same rule against the sidecar —
there is no path to publish a hand-written payload for this type.

## Hard rules amendments

- Never author a `pr-walkthrough` interpretation from unverified memory of the
  range: collect first (Step 2b), then write, then let the build probe your
  claims.
- Never bypass the `git-pr` source gate with an inline wrapper; the gate is
  the artifact type's provenance contract.
