# DEC-0003: Graph layout library is elkjs

Status: Accepted (adversarial review Phase 0: APPROVE WITH FIXES)

## Context

Vertical slice đầu tiên là interactive codebase map từ Nx project graph: nodes = projects, clusters = folders (apps/libs/tools/...), edges = dependencies. Cần layout deterministic, hỗ trợ compound/cluster, chạy pure-JS ở build time (Node) — không chạy layout trong artifact.

## Decision

Chọn **elkjs 0.12.2** (EPL-2.0, 1.65MB bundled): hierarchical/compound layout là core của ELK, Sugiyama layered deterministic, maintenance rất tích cực (93.6M downloads/month). Layout chạy ở build time trong CLI; artifact chỉ nhúng kết quả SVG positions + runtime interaction code nhỏ, không nhúng elkjs.

## Alternatives

- @dagrejs/dagre 3.1.4 (MIT, 49KB): không hỗ trợ cluster (open issues #13/#120/#123) — thiếu yêu cầu cốt lõi.
- @viz-js/viz 3.31.0 (MIT): Graphviz dot semantics, cluster tốt, nhưng cần wasm và dot language không cần thiết cho use case.
- d3-hierarchy/d3-force: chỉ tree/physics, không layered cluster.

## Consequences

- Dep mới vào root package.json (elkjs, EPL-2.0 dual-license — chọn EPL, copyleft chỉ áp dụng cho sửa đổi chính ELK).
- Determinism: feed elkjs JSON input với key đã sort để graph giống nhau cho layout call giống nhau; test regeneration so sánh byte-identical **trong scope: cùng source content + cùng generator version + cùng elkjs version** (adversarial review F4 — timestamps sống ở sidecar, không embed output).
- elkjs chỉ chạy build-time trong CLI (Node); artifact không nhúng elkjs — artifact nhúng positions đã layout + runtime JS tương tác nhỏ.
