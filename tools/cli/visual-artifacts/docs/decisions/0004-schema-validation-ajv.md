# DEC-0004: Schema validation uses ajv (JSON Schema)

Status: Accepted (adversarial review Phase 0: APPROVE WITH FIXES)

## Context

Artifact metadata, source data và render config đều cần explicit schema + validation ở trust boundary. Repo đã có ajv ^8.20.0 là direct root dependency (không có zod/valibot/arktype direct nào).

## Decision

Dùng **ajv 8** với JSON Schema draft 2020-12 cho mọi contract: artifact metadata, source data schema per artifact type, video render config. Schema files là artifact của project (checked in), validation là bước bắt buộc trong generation pipeline.

## Alternatives

- zod 4.6.7 / valibot 1.6.0 / arktype 3.0.5 (MIT): TS-first ergonomics tốt hơn nhưng thêm dep mới; schema JSON chuẩn cũng dùng được cho skill/docs và tương lai Learning-package contracts mà không cần runtime TS.

## Consequences

- Không thêm dependency mới cho validation (Engineering Discipline: dùng cái có sẵn).
- JSON Schema là contract kiểm được độc lập với TS types; TS types derived/bảo đảm khớp bằng test (parse fixture qua schema + assert TS shape).
