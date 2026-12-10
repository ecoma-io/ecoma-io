# DEC-0013: Source intelligence layer deferred until a second consumer

Status: Accepted

## Context

`nx-graph` adapter vừa đọc Nx graph vừa map sang payload `codebase-map`. Khi thêm report hoặc dependency audit dùng cùng dữ liệu workspace, logic đọc graph sẽ bị lặp hoặc adapter phải biết nhiều payload. Có đề xuất tách `WorkspaceModel`/Analyzer ngay.

## Decision

Chưa tách. Giữ adapter mỏng, mỗi adapter map trực tiếp source → payload của một type. Chỉ tạo Analyzer khi có **consumer thứ hai thật** dùng cùng model.

Contract đề xuất (chưa implement):

```ts
interface Analyzer<Model> {
  readonly analyzerId: string;
  analyze(input: AnalyzerInput): Promise<{ model: Model; fingerprint: string }>;
}
```

## Alternatives

- **Tách ngay**: tốt cho dài hạn nhưng tạo abstraction chưa có consumer, vi phạm nguyên tắc no-abstraction-before-evidence; tăng bề mặt test. Loại.
- **Không bao giờ tách**: adapter sẽ lặp logic và khó giữ determinism khi type thứ hai xuất hiện. Loại.
- **Defer có điều kiện** (chọn): thêm khi có consumer thứ hai; lúc đó mới thiết kế model và fingerprint.

## Consequences

- Trong ngắn hạn, thêm type dùng nx graph có thể lặp vài chục dòng mapping; chấp nhận.
- Khi kích hoạt, phải có test chứng minh output `codebase-map` không đổi sau khi chuyển sang analyzer.
- Roadmap 5.2 giữ tiêu chí kích hoạt rõ ràng.
