# DEC-0015: Design system catalog deferred

Status: Accepted

## Context

Vision yêu cầu artifact dùng Ecoma Design System thật. Workspace có `libs/foundation/ui-foundation` (Tailwind tokens, themes, localization, sound) và các Vue primitives với `*.variants.ts`, nhưng không có catalog machine-readable. Artifact HTML hiện tự viết CSS và hardcode màu, dẫn tới lệch brand và khó kiểm contrast.

## Decision

Chưa implement catalog. Khi có renderer thứ hai cần token/component, sinh catalog JSON tự động từ token source và `*.variants.ts`:

```ts
interface DesignCatalog {
  readonly version: string;
  readonly tokens: Record<string, string>;
  readonly components: readonly { name: string; variants: readonly string[] }[];
}
```

Renderer dùng token đã sinh, không import Vue runtime.

## Alternatives

- **Import Vue primitives vào artifact**: tái dùng cao nhưng kéo framework runtime, bundling và coupling vào artifact tĩnh. Loại.
- **Catalog viết tay**: nhanh nhưng lệch source, không kiểm drift. Loại.
- **Sinh catalog tự động** (chọn, defer): machine-readable, agent dùng được, có test drift.

## Consequences

- Trong ngắn hạn renderer tiếp tục dùng giá trị đã kiểm contrast thủ công; không tuyên bố tuân Design System đầy đủ.
- Khi làm, cần test phát hiện token/component lệch giữa catalog và source.
- Không thay đổi contract artifact hiện có.
