# 0018 — Learning video capability boundary documented, no new engine abstraction

## Status

Accepted (2026-12-10).

## Context

Yêu cầu mở rộng nêu hai hướng: learning video (narration, caption, scene) và extended motion (transition, choreography). Pipeline `video-project` đã render được hyperframes project kể từ Phase 4, nhưng chưa có tài liệu nào chốt: học viên/agent author được gì hôm nay bằng cơ chế engine thật, và cái gì là bịa ra. Nghiên cứu đối chiếu trực tiếp package `hyperframes@0.10.25` cho thấy engine đã có sub-composition scene (`data-composition-src`), caption track (`data-track-kind="captions"`), transcript (`hyperframes transcribe`), audio timing (`data-media-start`, `data-automation` volume lane) — nhưng KHÔNG có declarative transition attribute, burn-in VTT, chapter marker hay `--seed` determinism.

## Decision

Không thêm code hay contract mới. Viết `docs/design/learning-video.md` chốt capability matrix (đã verify) và danh sách năng lực bị từ chối rõ reason, cùng authoring rules motion-token cho composition Ecoma. Learning video được author như hyperframes project bình thường qua pipeline Phase 4; CLI giữ nguyên contract.

## Alternatives

- **Implement declarative transition layer trong CLI** (pre/post-render transform inject `data-transition` vào project): bị từ chối — attribute không tồn tại trong engine, inject nó là fabricated functionality và phá determinism review của contract video.
- **Thêm artifact type riêng `learning-video` với payload chapter/scene**: bị từ chối — descriptor hiện lấy từ `info --json` của engine; một payload song song tự mô tả scene sẽ trôi khỏi model thật của engine (chính là lý do V-5 cấm regex-parse HTML ở Phase 4).
- **Defer có tài liệu** (chọn): năng lực thật đã đủ dùng, phần thiếu là việc của engine; revisit conditions được ghi rõ.

## Consequences

- Author learning video hôm nay: dùng cơ chế đã verify trong `docs/design/learning-video.md`; mọi claim ngoài bảng đó phải được đối chiếu lại với package pinned trước khi đưa vào tài liệu.
- Không có test mới cho slice này (không có code change); nếu sau này thêm wrapper/scaffold transition, phải qua design review riêng với fixture engine thật.
- Skill `visual-artifacts` không đổi workflow video; tài liệu là nguồn điều phối cho author.
