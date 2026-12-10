# Contracts

Thiết kế Phase 1 — schemas, interfaces, và data contracts. Normative cho Phase 2–4; đã qua adversarial review (APPROVE WITH FIXES — fixes F1–F15 áp dụng). Mọi thay đổi sau đó phải cập nhật lại đây.

## Types (F9 — self-sufficiency)

```ts
type SourceRef =
  | { kind: 'inline'; path: string }
  | { kind: 'nx-graph' }
  | { kind: 'ui-foundation' }
  | { kind: 'video-project'; path: string };

interface AdapterContext {
  readonly workspaceRoot: string;
  readonly log: (message: string) => void;
}
```

- `EmbeddedMetadata` = 5 field embed: `schema_version`, `artifact_type`, `generator`, `generator_version`, `payload_schema_version`.
- Registry entry shape (khớp architecture.md Extension points): `{typeId, payloadSchema: JsonSchema, payloadSchemaVersion, fixtures, authoringRef, contentChecks?}`. `contentChecks` là mảng `{id, check(payload, {workspaceRoot}) → Finding[] | Promise<Finding[]>}` chạy sau schema validation và trước render; error finding hủy build (`written: false`, không ghi file), warning đi kèm summary. Check nhận workspace root qua context, không tự đọc cwd — quyết định DEC-0016.
- Finding code naming: `VA-<AREA>-<WHAT>` (VD: `VA-HTML-EXTERNAL-REF`, `VA-SIDECAR-MISSING`). Catalog ban đầu cho HTML validator: `VA-HTML-CSP-MISMATCH`, `VA-HTML-EXTERNAL-REF`, `VA-HTML-SINK`, `VA-HTML-METADATA-MISSING`, `VA-HTML-METADATA-MISMATCH`, `VA-HTML-PAYLOAD-MISSING`, `VA-HTML-SCRIPT-EXTERNAL`, `VA-HTML-NOSCRIPT`, `VA-HTML-RESTRICTED-ELEMENT`, `VA-SIDECAR-MISSING`, `VA-SIDECAR-INVALID`, `VA-SIDECAR-METADATA-MISMATCH`. Nghĩa hẹp: `VA-HTML-METADATA-MISSING` chỉ cho metadata block vắng mặt / không parse được JSON / vi phạm metadata schema; `VA-HTML-METADATA-MISMATCH` cho metadata parse được nhưng static fields ≠ expected. `VA-SIDECAR-MISSING` chỉ cho sidecar vắng mặt; `VA-SIDECAR-INVALID` cho sidecar tồn tại nhưng không parse được JSON hoặc vi phạm sidecar schema; `VA-SIDECAR-METADATA-MISMATCH` cho sidecar hợp lệ nhưng static fields ≠ embedded. Nghĩa hẹp bổ sung (adversarial review Phase 3): `VA-HTML-NOSCRIPT` cho sự hiện diện của bất kỳ element `<noscript>` — browser parse nội dung của nó như raw text mà validator không thể kiểm tra (parser differential, mXSS); `VA-HTML-RESTRICTED-ELEMENT` cho bất kỳ element `iframe`, `frame`, `frameset`, `object`, `embed`, `applet` — artifact surface không có frames/plugins, nội dung nhúng nằm ngoài khả năng của gate. Bổ sung post-merge hardening (2026-12-10): `VA-HTML-CSP-PLACEMENT` cho canonical CSP meta không nằm trong `<head>` (browser bỏ qua meta CSP ngoài head — tài liệu chạy không có runtime policy); `VA-HTML-DATA-BLOCK-URL` cho URL http(s)/protocol-relative bên trong `<script type="speculationrules">` (speculative prefetch có thể đi ra ngoài document CSP; các data-block type khác không quét URL — JSON payload hợp lệ có thể chứa URL vô hại); `VA-HTML-RESTRICTED-ELEMENT` mở rộng thêm `base` và `portal`; `VA-SIDECAR-HASH-MISMATCH` cho sidecar không ghi `output_sha256` hoặc giá trị không khớp hash bytes của output (ràng buộc nội dung output↔sidecar, xem DEC-0007); `VA-VIDEO-SOURCE-CHANGED` cho file nguồn đổi size/mtime trong lúc walk fingerprint (hoặc không đọc được); `VA-VIDEO-EXTERNAL-REF` (warning) cho file html trong project video tham chiếu URL http(s)/protocol-relative — informational, build vẫn ghi. Content check của report (DEC-0016): `VA-REPORT-EVIDENCE-FILE-MISSING`, `VA-REPORT-EVIDENCE-LINE-OUT-OF-RANGE`, `VA-REPORT-EVIDENCE-PATH-UNSAFE`, `VA-REPORT-EVIDENCE-ARTIFACT-MISSING`, `VA-REPORT-EVIDENCE-COMMIT-UNKNOWN` (error), `VA-REPORT-EVIDENCE-UNREADABLE` và `VA-REPORT-EVIDENCE-COMMIT-UNVERIFIED` (warning).

## Metadata contract (embedded in output + sidecar)

Embedded metadata trong HTML (self-describing khi di chuyển file không cần sidecar):

```html
<script type="application/json" id="va-metadata">
  {
    "schema_version": 1,
    "artifact_type": "codebase-map",
    "generator_version": "0.1.0",
    "generator": "visual-artifacts",
    "payload_schema_version": 2
  }
</script>
<script type="application/json" id="va-payload">
  {...}
</script>
```

Sidecar `<output>.va.json` — mọi field embedded cộng thêm volatile fields:

```json
{
  "schema_version": 1,
  "artifact_type": "codebase-map",
  "generator": "visual-artifacts",
  "generator_version": "0.2.0",
  "payload_schema_version": 2,
  "created_at": "2026-12-09T00:00:00.000Z",
  "output": "codebase-map.html",
  "output_sha256": "…64 hex…",
  "source_fingerprints": { "nx-graph": "sha256:…" },
  "sources": [{ "source_type": "nx-graph", "ref": {} }],
  "formats": [
    {
      "format_id": "html",
      "validated": true,
      "findings_summary": { "errors": 0, "warnings": 0 }
    }
  ]
}
```

`output_sha256` (post-merge hardening): sha256 hex của output bytes, do domain `build()` set; schema khai báo (pattern `^[0-9a-f]{64}$`) nhưng **không required** — sidecar legacy thiếu field sẽ lộ ở `validate` như `VA-SIDECAR-HASH-MISMATCH` (message phân biệt missing/mismatch), không phải `VA-SIDECAR-INVALID`.

JSON Schema draft 2020-12 cho cả embedded metadata và sidecar — materialize như TS typed constants (`src/domain/schemas/`) rồi ajv compile; schema versions bump khi breaking (version guard compare `schema_version` với mức renderer hiểu).

**Embedded JSON serialization rule (F1):** value embed qua `JSON.stringify` với mọi ký tự `<` escape thành `<` — chặn chuỗi `</script>` kết thúc sớm element; U+2028/U+2029 an toàn trong raw-text script element, không cần escape. `<title>` content và mọi attribute value HTML-escape (`&`→`&amp;`, `<`→`&lt;`, quote escape cho attributes). Validator assert: `va-metadata`/`va-payload` textContent parse được JSON, embedded metadata == expected metadata; fixtures: payload chứa `</script>` phải pass khi đã escape, embedding thô phải fail.

## Fingerprint

- Định nghĩa: sha256 hex của canonical JSON — sort-key recursive, no whitespace — của adapter output.
- Adapter output fingerprinted trước khi vào payload; sidecar ghi `source_fingerprints` map theo sourceType.
- Drift = fingerprint hiện tại của adapter output ≠ sidecar record. Generator version đổi không phải drift (architecture.md lifecycle).
- **Drift reporting:** `build` đọc sidecar cũ (nếu tồn tại và parse được), so `source_fingerprints` theo từng sourceType với fingerprint mới; kết quả vào `driftedSources: string[]` trong build summary `--json` và dòng human summary (append `; drift: <sourceType>` cho mỗi type). Sidecar cũ vắng mặt hoặc hỏng → bỏ qua drift. Drift không bao giờ chặn ghi output.
- **Canonical serialization (F8):** dùng CÙNG canonicalize function cho fingerprint, embedded `va-metadata`/`va-payload` blocks và sidecar — construction order không ảnh hưởng bytes.

### Video source fingerprint (content-based, DEC-0008)

`video-project` không thể fingerprint adapter output vì output phụ thuộc engine version; fingerprint bám vào **nội dung project directory**:

- `sha256` hex của canonical JSON của `{ descriptor, files }`, trong đó `descriptor` là source ref đã normalize (không chứa `sourceDir` — relocate project không đổi fingerprint) và `files` là mảng `[relativePath, fileHash]` sort theo `relativePath`.
- File walk: chạy trên **temp copy** của project ngay sau khi copy (fingerprint mô tả đúng bytes mà adapter đưa vào pipeline, không có cửa sổ TOCTOU giữa walk trên nguồn và copy; `.hyperframes/` nơi engine ghi bị loại trừ nên write của engine không đổi fingerprint; bước render copy một lần nữa từ thư mục nguồn — nguồn đổi giữa hai bước là residual hẹp được công khai). `lstat`, recursion, **không theo symlink** (directory symlink không đi vào); symlink được hash như chuỗi link target sau NFC normalize (không đọc file đích — không có root escape); readlink lỗi (swap race) → `VA-VIDEO-SOURCE-CHANGED` fail-closed. Dotfiles được bao gồm. Relative path NFC normalize, separator chuẩn hóa theo platform sep → `/`, giữ nguyên case.
- File hash: sha256 stream theo chunk 1 MiB. Trước và sau walk so sánh `stat` (size + mtimeMs): khác nhau hoặc file biến mất/không đọc được giữa chừng → error finding `VA-VIDEO-SOURCE-CHANGED`, build abort (không fingerprint cố định cho nội dung không ổn định).
- Không có normalization nội dung nào khác (không strip whitespace, không rewrite URL): byte-for-byte.

## Interfaces (TS, domain declares — adapters implement)

```ts
interface SourceAdapter {
  readonly sourceType: string;
  load(ref: SourceRef, context: AdapterContext): Promise<AdapterOutput>;
}
interface AdapterOutput {
  payload: unknown;
  fingerprint: string;
  provenance: { sourceType: string; ref: SourceRef };
  findings?: Finding[];
}

interface Renderer {
  readonly typeId: string;
  readonly formatId: string;
  render(payload: unknown, context: RenderContext): Promise<RenderedOutput>;
}
interface RenderContext {
  readonly artifactType: string;
  readonly artifactTitle: string;
  readonly schemaVersion: number;
  readonly payloadSchemaVersion: number;
  readonly generatorVersion: string;
  readonly workspaceRoot: string;
}
interface RenderedOutput {
  readonly formatId: string;
  readonly bytes: Uint8Array;
  readonly sidecarPatch: Record<string, unknown>;
}

interface OutputValidator {
  readonly formatId: string;
  validate(
    output: RenderedOutput,
    expectedMetadata: EmbeddedMetadata,
  ): Finding[];
}
interface Finding {
  readonly code: string;
  readonly severity: 'error' | 'warning';
  readonly path?: string;
  readonly message: string;
}
```

- Renderer chỉ nhận payload **đã pass schema** (invariant 1); `RenderContext` mang đủ field để serialize `va-metadata` (F3). `workspaceRoot` là đường dẫn tuyệt đối tới workspace root, renderer dùng để resolve asset nhị phân (vd ffprobe-static) — không dùng làm chỗ ghi file tùy tiện.
- `title` có một nguồn duy nhất: `payload.title` → `RenderContext.artifactTitle` (F8).
- Payload validation = ajv schema của type; output validation = `OutputValidator` per format — không có interface `Validator` chung nào khác (F12).
- Registry: `registerArtifactType(entry)`, `registerRenderer(r)`, `lookupRenderer(typeId, formatId)` — plain maps, không DI framework. Lookup miss → error liệt kê cặp khả dụng.
- **Sidecar ownership (F10):** domain `build()` sở hữu sidecar creation và atomic write (temp → rename); `sidecarPatch` là shallow merge top-level, renderer keys thắng domain defaults, patch KHÔNG được override `created_at`, `source_fingerprints`, `sources`. Do đó root sidecar schema cho phép top-level keys ngoài schema cố định (renderer-defined patch keys); các entry trong `sources` và `formats` vẫn closed (`additionalProperties: false`).

## Exit & output channel contract (F4, F5)

- Exit: `0` thành công, `1` khi ≥1 **error** finding, `2` usage/IO error. Warning **không bao giờ** đổi exit code.
- `build`: ghi output + sidecar khi zero error findings (warnings ghi vào `findings_summary`); ≥1 error → không ghi, exit 1.
- `validate`: route theo **extension** của output qua registry (`lookupValidator`, miss → UsageError exit 2 liệt kê supported formats); chạy format validator trên output bytes, cộng các sidecar checks chung: sidecar missing/invalid, `output_sha256` binding (`VA-SIDECAR-HASH-MISMATCH`), static metadata agree (chỉ khi format có embedded metadata — html). Mirror exit semantics của findings.
- Channels (khớp precedent `language-policy` — findings là primary output → **stdout**; runtime/IO errors → **stderr**):
  - `--json`: stdout = một JSON duy nhất (machine mode) cho mọi lệnh.
  - không `--json`: `validate` in findings lines vào stdout; `build` in một summary line stdout (output path + findings summary); `inspect` và `list` in JSON pretty vào stdout luôn (data commands — `--json` chỉ khác formatting compact); errors luôn stderr.

## Canonical CSP + sink list (HTML validator contract)

Constant trong domain (single source of truth):

```text
default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'
```

- Validator assert CSP meta **exact match** chuỗi này (sau normalize whitespace). Mỗi CSP meta phải nằm trong `<head>` — meta CSP ngoài head bị browser bỏ qua → error `VA-HTML-CSP-PLACEMENT` (missing hoặc mismatch vẫn là `VA-HTML-CSP-MISMATCH`).
- Sink list (inline script, mọi script executable): `fetch(`, `XMLHttpRequest`, `WebSocket`, `Worker`, dynamic `import(`, `eval(`, `Function(`, string-arg `setTimeout`/`setInterval`, `document.write(ln)`, `sendBeacon`, `window.open(`, `open(` không định tính (qua lookbehind loại `.open(` member call — `caches.open`/`indexedDB.open` hợp lệ), gán `location =` / `location.href =` (không khớp `==`), `location.assign/replace(`, `String.fromCharCode(`, `atob(`, `unescape(`, `javascript:` URLs (case-insensitive), `meta http-equiv=refresh`, inline `on*=` handler attributes, quoted-member access `["fetch"|"eval"|"Function"|"location"|"write"|"sendBeacon"|"setTimeout"|"setInterval"|"import"|"open"|"assign"|"replace"|"href"]` (bất kỳ loại quote nào, case-insensitive).
- Scan scope (adversarial review Phase 3 + hardening 2026-12-10 — deny-by-default): mọi `<script>` được coi là executable trừ khi `type` thuộc allowlist data-block `application/json`, `application/ld+json`, `importmap`, `speculationrules` (case-insensitive; thiếu hoặc rỗng `type` ⇒ executable); sink scan chạy trên **ba biến thể textContent**: nguyên văn, decode `\u{…}`/`\uXXXX`/`\xXX` escape (chặn identifier/quoted-member escape như `window.open`, `["location"]`), và decode + strip block comment (chặn `window/*x*/.open(`). Data-block URL scan: chỉ `speculationrules` — scan trên JSON.parse → JSON.stringify (decode `\uXXXX`/`\/` hết cấp JSON), fallback raw text sau strip `\` và decode escape khi JSON không parse được; các data-block khác không quét (JSON payload hợp lệ có thể chứa URL vô hại). External-ref scan: attributes `src`, `href`, `poster`, `action`, `srcset`, `xlink:href`, `data`, `background`, `formaction` — `srcset` parse theo candidate tokens (descriptor `Nw`/`Nx` không phải URL); element `animate`/`set` với `attributeName=href|xlink:href` quét cả giá trị `to`/`from`/`values`/`by`; textContent của mọi `<style>` và giá trị của mọi attribute `style` được quét `url(...)` và `@import` sau **CSS normalization** (strip `/* */` comments, decode hex escape `\XXNNNN ` và literal escape `\c` — chặn obfuscation qua escape) — chỉ `data:` được phép; element walk đệ quy vào `template.content`. `javascript:` URL ở bất kỳ attribute nào → `VA-HTML-SINK`.
- Restricted elements: `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `base`, `portal` → error finding `VA-HTML-RESTRICTED-ELEMENT` (`base` đổi base URL của mọi relative URL; `portal` nhúng tài nguyên cross-document ngoài khả năng của gate); mọi `<noscript>` → error finding `VA-HTML-NOSCRIPT`.
- Residual được công khai: sink scan là regex trên biến thể text, không phải JS parser — không thấy member access ghép chuỗi runtime (`window["fe"+"tch"]`), line-comment insert (`window//\n.foo`), và các cấu trúc ngữ pháp phức tạp khác; bare `open(` pattern cố tình exempt member call (`.open(`) để không chặn `caches.open`/`indexedDB.open` — hệ quả đã biết: `globalThis.open(...)`/`self.open(...)` đi qua exemption này; residual cùng lớp với navigation exfiltration qua user gesture (click link-out) và mXSS. Non-image `data:` URI ở attribute không phải image context bị từ chối như external ref bình thường.
- External-ref scan (F13): cấm mọi `http(s)` URL, protocol-relative `//`, relative path, fragment-only href (`#id`); **`data:` URI cho phép ở `src`/`href` của image contexts** (khớp `img-src data:` trong CSP).
- Test contract: fixture hợp lệ pass; mỗi sink/URL pattern có fixture riêng fail với finding code đúng (catalog ở section Types).

## HTML output structure (renderer ↔ validator contract)

```html
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta http-equiv="Content-Security-Policy" content="«canonical CSP»" />
    <title>«artifact title»</title>
    <script type="application/json" id="va-metadata">
      …
    </script>
    <style>
      …inline…
    </style>
  </head>
  <body>
    <div id="va-root"></div>
    <script type="application/json" id="va-payload">
      …
    </script>
    <script>
      …runtime vanilla JS…
    </script>
  </body>
</html>
```

- Serializer là string templates có chủ đích (không DOM serialization) — deterministic bytes, kiểm soát attribute order, áp dụng serialization rule F1.
- Runtime JS: render SVG từ positions pre-computed (ELK build-time), boundary regions phía sau nodes, pan/zoom, hover highlight edges, click → details drawer (label, description, sublabel, tag, kind, group), `/` search, legend filter theo kind kèm variant meanings và boundary hint. Không fetch, không external, không storage APIs.
- **UI strings language (F15):** artifact runtime UI strings là English (khớp `lang="en"` và english-validator scope trên TS sources của renderer); payload content có thể là bất kỳ ngôn ngữ nào.
- Positions pre-computed: renderer chạy elkjs (Node) trước khi serialize; payload cho runtime chứa x/y/w/h đã layout.
- **Elkjs options (F8):** renderer pass đúng `payload.layout.options` cộng một default set cố định được document; không inject defaults khác — điều kiện cần cho byte-identity test. Default set (verbatim, khớp `DEFAULT_ELK_LAYOUT_OPTIONS`): `{"elk.direction": "RIGHT", "elk.spacing.nodeNode": "24", "elk.layered.spacing.nodeNodeBetweenLayers": "56", "elk.edgeRouting": "ORTHOGONAL", "elk.hierarchyHandling": "INCLUDE_CHILDREN"}`.

## Codebase-map payload schema (v1)

```json
{
  "title": "Ecoma Workspace Project Graph",
  "nodes": [
    {
      "id": "ui-badge",
      "label": "ui-badge",
      "kind": "lib",
      "group": "libs/ui/primitives",
      "description": "Non-interactive status badge rendered as a styled span."
    }
  ],
  "edges": [{ "from": "ui-badge", "to": "ui-foundation", "kind": "static" }],
  "layout": {
    "algorithm": "elk-layered",
    "options": { "elk.direction": "RIGHT" }
  }
}
```

- Node kind: `app | lib | tool | infra | e2e | external`; edge kind: `static | implicit`.
- **Grouping rule (F2):** `group = posix dirname(projectRoot)`; project ở workspace root (root không có directory) → `group = "(root)"`. Verify trên repo thật: `apps/webs/erp-site` → `apps/webs`, `libs/ui/primitives/badge` → `libs/ui/primitives`, `tools/cli/visual-artifacts` → `tools/cli`.
- Source adapter `nx-graph` (F5): spawn subprocess `pnpm exec nx graph --file=<tmp>.json` (run từ workspace root qua `@workspace/process` `run()`), đọc `{graph: {nodes, dependencies}}` (external nodes không nằm trong `nodes` — không bị pull vào), strip `targets` (bulk), map: node kind từ root prefix (apps→app, libs→lib, tools→tool, infras→infra, e2e→e2e; prefix lạ → `lib`; nx `type` thô hơn nên không dùng), description từ `metadata.description`, edges từ dependencies.
- **Adapter edge rules (F7):** drop edges với `target ∉ nodes` (npm external deps); nx `dynamic` → map thành `implicit` (payload không có kind `dynamic`).
- **Adapter failure contract (F7):** subprocess với `timeoutMs: 60000` (mặc định; override qua env `NX_GRAPH_TIMEOUT_MS` — giá trị parseInt > 0 mới nhận); nonzero exit / `timedOut` / `spawnError` → exit 2 với message của adapter (source acquisition là IO, không phải finding); tmp file là absolute path trong temp dir, xóa sau khi đọc (cả success lẫn failure); workspace 0 projects → payload rỗng hợp lệ (schema `minItems: 0`, renderer render empty state).
- **Adapter findings channel (Phase 4, V-2):** `AdapterOutput.findings?: Finding[]` — adapter có thể emit findings cho lỗi NỘI DUNG source (không phải hạ tầng); `build()` merge vào tổng findings và dừng trước render nếu có error finding. Phân định: lỗi nội dung (composition hỏng, source thiếu field) → finding; lỗi hạ tầng (subprocess không chạy được, IO) → `ArtifactError` exit 2. video-project áp dụng (chi tiết `docs/design/video.md`); nx-graph giữ nguyên semantics F7 (mọi subprocess failure = IO).
- Determinism: sort nodes theo `id`, edges theo `(from, to, kind)` (F8) trước khi canonicalize + fingerprint.

## Codebase-map payload schema (v2)

v2 là phiên bản **additive** của v1: mọi field v1 giữ nguyên nghĩa, các field mới đều optional nên payload v1 vẫn validate và render như v2 payload. Registry `payloadSchemaVersion` cho `codebase-map` là **2**; embedded `payload_schema_version` trong metadata là **2** cho mọi build mới; `validate` so embedded ↔ sidecar nên artifact cũ (1/1) vẫn pass. Ajv schema giữ mọi field v1 và thêm các field optional sau (đủ điều kiện size trong schema):

- `boundaries[]` — các subsystem được đặt tên, render như visual region bao quanh member nodes:
  - `id`: kebab-case (`^[a-z0-9]+(-[a-z0-9]+)*$`), duy nhất trong payload và không được trùng với bất kỳ node id (tránh collision id trong ELK graph).
  - `label`: 1..64 ký tự.
  - `wraps`: mảng node id, `minItems: 2`, mọi id phải tồn tại trong `nodes`, mỗi node chỉ được xuất hiện trong tối đa một boundary. Các vi phạm (unknown wrap id, node thuộc hai boundary, boundary id trùng node id) là semantic validation ở domain layer (`parseCodebaseMapPayload`), lỗi nêu đúng path/index.
  - Boundary độc lập với `node.group`: `group` vẫn quyết định màu node, boundary chỉ là region hình học đặt tên.
- Node optional: `sublabel` (1..48 ký tự — protocol/tech/fact, ví dụ "Go CLI") và `tag` (1..48 ký tự — một fact phân biệt).
- Edge optional: `label` (1..64 ký tự — semantic data) và `variant` (enum `emphasis | async | control`, nghĩa theo truth-condition: `emphasis` = primary path của câu hỏi mà diagram trả lời; `async` = non-blocking/batch; `control` = configuration/ownership, không phải runtime data flow).
- Node `description` trở thành optional (v1 bắt buộc): adapter bỏ field khi source không có metadata thay vì bịa nội dung.

**Renderer layout cho boundaries (F8 mở rộng):** renderer feed ELK một hierarchical graph — mỗi boundary trở thành một composite node chứa các member node của nó (elkjs nested children + algorithm `layered`), loose nodes giữ top-level. Composite node nhận fixed `elk.padding` verbatim `'[top=32,left=18,bottom=18,right=18]'` (chỗ cho label của region); mọi layout option khác đi qua default set F8 hoặc `payload.layout.options` như cũ — không có layout engine thứ hai. Boundary render như labeled rounded region **phía sau** nodes, label ở top-left; nếu hierarchical layout cho kết quả hỏng, payload author vẫn có thể fallback về payload không có boundaries (hình v1).

**Node/edge rendering:** box node render `label` và (khi có) `sublabel` thành dòng thứ hai nhỏ hơn và mờ hơn, min height tăng khi có `sublabel`. Edge theo `variant`: `emphasis` → stroke màu mạnh hơn và dày hơn; `async` → dashed; `control` → dotted; mặc định giữ nguyên. Edge `label` render thành SVG text tại midpoint của edge với background halo; chỉ khi field có mặt. Legend thêm variant meanings (`emphasis`/`async`/`control`) khi payload có variant đó và một boundary hint khi payload có boundaries; legend filter cho node kind giữ nguyên hành vi.

**nx-graph adapter enrichment:** `description` của mỗi mapped node lấy từ `metadata.description` trong `project.json` của project đó (đọc relative tới workspace root — bounded I/O, dung nạp ENOENT/parse-failure như "không có metadata", deterministic, giữ nguyên sort order). Khi `metadata.description` vắng mặt hoặc rỗng → omit field `description`, không bịa nội dung.

## Report payload schema (v1)

Artifact type `report` (payload schema version 1) mang finding có evidence. Top-level object đóng: `title` (1..200), `summary` (1..4000), optional `scope` (1..2000), optional `lang` (BCP-47, mặc định `en`, chảy vào `<html lang>`), `findings` (minItems 1), optional `sections`.

- Finding: `id` kebab-case unique, `title`, `severity` (`critical|high|medium|low|info`), `status` (`confirmed|disputed|open|resolved`), `confidence` (`high|medium|low`), `summary`, optional `impact`, `resolution`, `tags` (unique), và `evidence` (minItems 1).
- Evidence: `kind` đóng (`file|commit|command|url|artifact|observation`), `ref` (1..500), optional `path` (1..300), `line` (>=1), `detail` (1..1000).
- Section: `id` kebab-case unique, `title`, `paragraphs` (minItems 1).
- Semantic gate (`parseReportPayload`): `file` evidence phải có `path`; `commit` `ref` phải khớp `^[0-9a-f]{7,40}$/i`; `url` `ref` phải bắt đầu `http://` hoặc `https://`; `status: resolved` phải có `resolution`; finding id và section id không được trùng. Mọi lỗi là `ArtifactError` với path cụ thể.
- Content check `evidence-resolution` (DEC-0016): đường dẫn evidence là workspace-relative; build resolve `file` (tồn tại + line trong phạm vi), `artifact` (tồn tại) và `commit` (`git cat-file -e <sha>^{commit}`). Path absolute, segment `.`/`..`, Windows drive prefix bị từ chối trước khi chạm filesystem; symlink resolve ra ngoài workspace root được coi như file không tồn tại. `url`, `command`, `observation` không resolve. Error finding hủy build; file không đọc được và git không khả dụng chỉ là warning.
- Renderer HTML: summary, scope, thống kê; filter severity/status/confidence + search; `role="status" aria-live="polite"` cho count; finding article với badge và evidence list; section ngữ cảnh; empty state. Evidence hiển thị bằng `textContent`; URL không render thành link. Authoring doc: `docs/design/report.md`.

## Design-tokens payload schema (v1)

Artifact type `design-tokens` (payload schema version 1, DEC-0017) — catalog HTML của design tokens thật, sinh qua source adapter `ui-foundation` (không nhận `<source>` positional). Top-level object đóng, mọi field bắt buộc: `title` (1..200), `source` (1..300), `digest` (sha256 hex 64), `motion`, `brand`, `themes`, `contrast`.

- Token entry: `name` khớp `^--ecoma-[a-z0-9-]+$` (≤100), `value` (1..200). Mỗi mảng token có `uniqueItems`.
- Theme: `id` (`light|dark`), `tokens` (minItems 1, unique).
- Contrast entry: `theme` (`light|dark`), `foreground`, `background`, `ratio` (1..21); `uniqueItems` toàn mảng.
- Semantic gate (`parseDesignTokensPayload`): theme id không được trùng; contrast entry phải tham chiếu token tồn tại trong theme tương ứng, ngược lại `ArtifactError` nêu path/index cụ thể.
- Source adapter `ui-foundation` (DEC-0017): đọc `libs/foundation/ui-foundation/src/styles/tokens.css` từ workspace root; file không đọc được → `ArtifactError` (I/O failure, không phải finding). Parser pure (`src/domain/tokens-css.ts`) map selector → bin (`:root` → motion, `:root,.light` → light, tách brand theo prefix `--ecoma-brand-`, `.dark` → dark); selector lạ chứa token `--ecoma-` là lỗi; block không chứa token bị bỏ qua. Ratio tính bằng `parseCssColor`/`contrastRatio` của `@workspace/ui-foundation`, làm tròn 2 chữ số thập phân — không nhân bản công thức contrast.
- Renderer HTML: brand swatch card; bảng motion không swatch; mỗi theme một bảng token kèm swatch và ma trận contrast tam giác trên với tier `≥7 AAA · ≥4.5 AA · ≥3 AA large · <3 fail`. Brand tokens nằm ngoài ma trận (product identity, chưa verify accessibility) — legend ghi rõ. Authoring doc: `docs/design/design-tokens.md`.

## CLI contract (commands ↔ automation/skill)

- `build [<source>] [--source-type inline|nx-graph|ui-foundation|video-project] --out <path> [--format html|mp4] [--json]` (F3): `--source-type` chọn source adapter, default `inline`. `inline`: `<source>` bắt buộc, là path tới source JSON dạng **Artifact Model wrapper**: `{"schema_version": 1, "artifact_type": "…", "payload": {…}}`. `nx-graph`: không nhận `<source>` (truyền → exit 2), adapter load graph từ workspace root (cwd của tiến trình). `ui-foundation`: không nhận `<source>` (truyền → exit 2), adapter đọc `libs/foundation/ui-foundation/src/styles/tokens.css` từ workspace root, file không đọc được → `ArtifactError` exit 2. `video-project`: `<source>` bắt buộc, là thư mục hyperframes project; adapter sinh payload video và đi kèm `--format mp4`. Giá trị `--source-type` khác → exit 2. `typeId` lấy từ wrapper (missing/unregistered → exit 2); với `video-project`, `typeId` là `video`. `--format` default `html`; lookup renderer `(typeId, formatId)`; fingerprint qua adapter (inline → fingerprint của wrapper canonicalized; nx-graph → fingerprint của mapped payload; video-project → fingerprint của descriptor + file list). Ghi output theo `--out` (bắt buộc) + sidecar cạnh output; atomically; **reject `--out` kết thúc `.va.json`** (exit 2 — F14).
- `build … --slug <name>` (thay cho `--out`): artifact được ghi vào `<artifacts-root>/<utc-timestamp>-<slug>/<slug>.<format>` — `<artifacts-root>` = `.visuals-artifacts` dưới cwd, override bằng env `VA_ARTIFACTS_DIR`; `<utc-timestamp>` = `YYYYMMDDTHHMMSSZ` (UTC, sort được theo tên), khi thư mục giây đã tồn tại → fallback `YYYYMMDDTHHMMSS.mmmZ` (millisecond, phân biệt theo mtime tạo — DEC-0007: allocation bằng exclusive `mkdir`; thư mục tồn tại ⇒ thử timestamp kế, không ghi đè bao giờ); `<slug>` phải khớp `[a-z0-9]+(-[a-z0-9]+)*` (invalid → exit 2); extension file = format id; sidecar nằm cạnh output trong cùng thư mục. `--out` và `--slug` loại trừ nhau (exit 2). Drift với `--slug`: so `source_fingerprints` với sidecar **mới nhất** của cùng slug (thư mục khớp `<utc-timestamp>-<slug>`, sort theo tên, bỏ qua thư mục vừa tạo và thư mục thiếu sidecar); rebuild vẫn ghi vào thư mục timestamped mới — drift là thông tin, không chặn ghi. Byte-identity là tính chất của **nội dung** file; tên thư mục timestamped không thuộc phạm vi đó. Ghi file theo staged publication (DEC-0007): temp file trong thư mục đích → fsync → unlink sidecar cũ → rename output → rename sidecar (commit marker, cuối cùng) → dir fsync best-effort; output và sidecar luôn là cặp nhất quán hoặc sidecar vắng mặt (`VA-SIDECAR-MISSING` fail-closed khi hỏng giữa chừng).
- `validate <output> [--json]` (F6): route theo extension qua validator registry — extension không trùng format id nào → exit 2 UsageError liệt kê supported formats (mp4 có validator riêng từ hardening). Kiểm: (1) output bytes pass format validator (html: parse + full gate; mp4: ffprobe — container parse được, có video stream, duration/dimensions/fps so với sidecar `render` block (duration tolerance 0.1s), codec phải đúng `h264` — codec là điều kiện tường minh của format contract, renderer encode libx264; file không probe được → `VA-VIDEO-OUTPUT-INVALID`, không có embedded metadata). MP4 validator chỉ chạy khi sidecar đọc được hợp lệ (so sánh cần `render` block) — sidecar missing/invalid → chỉ báo cáo các finding sidecar tương ứng; (2) sidecar tồn tại — thiếu → `VA-SIDECAR-MISSING` exit 1; hỏng → `VA-SIDECAR-INVALID`; (3) sidecar `output_sha256` == sha256 của output bytes — thiếu hoặc lệch → `VA-SIDECAR-HASH-MISMATCH`; (4) chỉ với html: embedded metadata static fields == sidecar static fields (`schema_version`, `artifact_type`, `generator`, `generator_version`, `payload_schema_version`). Drift chỉ do `build` báo cáo — `validate` không re-run adapter.
- `inspect <output> [--json]` (F11: không có `--all` v1): emit embedded metadata + sidecar summary JSON.
- `list [--json]`: emit registry: types, formats, renderer pairs khả dụng.
- `--version`, `--help` mọi lệnh (citty meta).
- `SourceRef` cho inline source: `{kind: 'inline', path}`; cho nx-graph và ui-foundation: `{kind: 'nx-graph'}` / `{kind: 'ui-foundation'}`.

## Security contract summary

Xem architecture.md Security model + DEC-0005 (đã sửa F3) + DEC-0007 (publication integrity) + DEC-0008 (video trust model, content fingerprint). Trust boundary: artifact = untrusted content khi mở; CLI chỉ sinh + validate. Gate HTML gồm 3 lớp tách bạch: (1) **static validation** — validator scan (sink list, external refs, restricted elements, metadata binding); (2) **policy validation** — canonical CSP exact-match + placement trong head; (3) **runtime isolation** — **không có**: CLI không sandbox tiến trình viewer, không có cơ chế runtime nào ngăn navigation exfiltration (link click-out) hay mXSS; CSP chỉ khống chế tài nguyên tải về, không khống chế navigation. Residual được công khai: member access ghép chuỗi runtime, navigation qua user gesture, mXSS. Recommendation: mở artifact trong browser profile cách ly, không có credentials. Skill không được bypass gate. Serialization rule F1 là một phần của gate (chặn `</script>` breakout). Video build: engine subprocess chạy với env allowlist (DEC-0008), process-group kill, temp dirs registered — **network không bị vô hiệu hóa**: không claim isolation network; trust assumption là hyperframes engine + browser render máy cục bộ.
