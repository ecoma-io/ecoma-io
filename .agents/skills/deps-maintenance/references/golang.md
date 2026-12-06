# Go workspace lane

Scope: every module listed in `go.work`. The repo root is NOT a module —
a bare `go get` at the root fails. Enumerate modules with
`go work edit -json` instead of hardcoding the list.

## Facts

- Go major versions of a dependency are DIFFERENT module paths
  (`github.com/x/y/v2`), so `go get -u` can never cross a major. A major
  bump is an explicit require edit — always a gate, always the upgrade
  pass.
- Cross-module internal requires carry local `replace` directives with
  go.work directory resolution (see the explanatory comment in
  `tools/cli/code-review/go.mod`); that is what keeps graph operations
  network-free. Preserve those replaces when editing `go.mod`.
- `go.work.sum` churn during updates is expected; do not hand-minimize it.
- Scanner coverage: osv-scanner and trivy both scan every `go.mod`.
  osv-scanner's exit code is authoritative; trivy always exits 0
  (SKILL.md scanner facts).

## Lockfile maintenance

- `go.sum` is the per-module integrity DB, backed by the Go checksum
  database; builds fail hard on missing or mismatched sums. Never add a
  sum line for a module version you did not consciously select, and
  never bypass verification (`GOSUMDB=off`, blanket `GOFLAGS=-insecure`,
  wide-open `GONOSUMDB`). Private modules use SCOPED per-path
  `GOPRIVATE`/`GONOPROXY` configuration — that is scoped config, not a
  bypass.
- `go mod verify` checks the downloaded module cache against the
  `go.sum` hashes — run it in the pass verify (clean output: all
  modules verified).
- `go mod tidy` is the alignment tool: it prunes unused requires and
  fills missing sums. Run it per module after updates; review
  `git diff go.mod` so every require added/removed is explained.
- `go.work.sum` accumulates workspace-level sums; churn there is
  expected during updates and needs no manual curation.
- A `replace` directive pointing anywhere other than the upstream
  source (a fork, a mirror, a local path) is a supply-chain decision,
  not a dep edit — gated, and it must carry a comment explaining why
  the fork is trusted (the existing internal-module replaces follow
  this pattern).

## Update ladder

Inventory first: in each module directory, `go list -m -u all` lists
installed modules and their available updates (network-free while the
internal `replace` directives are intact).

1. **Patch (maintenance pass default)**: in each module directory,
   `go get -u=patch ./...` (the form is `-u=patch`, not `-u patch`).
2. **Minor (maintenance pass, deliberate)**: `go get -u ./...` — before
   continuing, `git diff go.mod` and confirm no hunk pulled a new major
   module path or an `+incompatible` version; back those out if found
   (they belong to the upgrade pass).
3. **Targeted fix**: `go get <module>@<version>` for a specific advisory
   fix.
4. **Majors (upgrade pass, gated)**: explicit `go get <module>/<vN>` and
   require edits, guided by the module's migration guide.

After updating all modules: `go mod tidy` per module, then `go work sync`
from the repo root. `go work sync` rewrites a `go.mod` only when it
drifted BELOW the workspace build list; after it, `git diff` over every
`go.mod` and `go.work` must show nothing unexplained — every hunk gets a
reason.

## Traps

- Graph operations (`go list -m all`, `go work sync`) can hit the
  network for cross-module internal requires when the consuming
  `go.mod` lacks its `replace` — if an update suddenly fetches internal
  modules, suspect a lost replace, not the network.
- A `go.work.tmp` leftover next to `go.work` means a workspace write was
  interrupted — discard it and re-run the command cleanly.
- `go get` on a module whose require you did not intend to touch:
  scope patterns to `./...` inside the module, never from the repo root.

## Verify

- Per module: its inferred Nx targets (`nx show project <name> --json`
  lists them; at minimum `lint` — golangci-lint).
- `git diff` over all `go.mod`, `go.work`, `go.work.sum`: every hunk
  explained, replaces intact.
- Workspace-wide scanners re-run per SKILL.md.

Commit scope: `deps` (`chore(deps):` routine, `fix(deps):` security);
split into separate commits per module within the SAME PR if a module
needs an isolated review — the pass still ships as one PR.
