# DEC-0007: Artifact publication is staged, sidecar-last, and collision-resistant

Status: Accepted (post-merge hardening 2026-12-10, plan adversarial review: APPROVE WITH FIXES)

## Context

Post-merge recon (Agent B – Integrity) chứng minh ba lỗ hổng lưu trữ ở phiên bản đầu: (1) tên thư mục slug chỉ có độ chính xác giây và thư mục được tạo bằng `mkdirSync(recursive)` — hai build cùng slug trong cùng một giây dùng chung một thư mục và ghi đè lẫn nhau; (2) publication là hai rename độc lập (output trước, sidecar sau) — kill giữa hai bước ghép output mới với sidecar cũ, và cặp lệch đó pass `validate` vì sidecar không có hash của output; (3) không có rollback, không có fsync, lỗi fs thô thoát khỏi exit contract.

## Decision

- **Cấp phát độc lập**: `--slug` tạo thư mục bằng `mkdirSync` không-recursive fail-on-existing sau khi đảm bảo artifacts root. Trùng (`EEXIST`) thì cấp phát lại timestamp độ chính xác mili-giây — định dạng mở rộng `YYYYMMDDTHHMMSS(.mmm)?Z` — tối đa 5 lần rồi báo `ArtifactError`. Cả hai hình dạng đều khớp pattern khám phá (`<utc-timestamp>-<slug>`), thứ tự lexicographic được giữ; bất lợi sắp xếp trong đúng cùng một giây có hậu tố `.mmm` chỉ là pathological tie, được ghi nhận.
- **Publication staged**: hai file được ghi vào temp `.tmp-<uuid>` trong thư mục đích, fsync từng temp file, unlink sidecar cũ (nếu có) trước khi rename output, rename output, rename sidecar **cuối cùng** làm commit marker, fsync thư mục cha best-effort (bỏ qua lỗi không hỗ trợ trên một số platform). Mọi crash window để lại trạng thái sidecar-missing — `validate` fail đóng — không bao giờ để lại cặp mismatched "valid-looking". Sidecar rename thất bại sau khi output đã rename → rollback unlink output (đường `--out`; thư mục slug mới chỉ còn là thư mục thiếu sidecar, bị discovery bỏ qua).
- **Ràng buộc nội dung**: sidecar mang `output_sha256` (sha256 hex của output bytes), do domain `build()` set, schema-declared nhưng không `required` — sidecar cũ thiếu field sẽ lộ ra ở validate như `VA-SIDECAR-HASH-MISMATCH` (message phân biệt missing/mismatch), không phải `VA-SIDECAR-INVALID`. `validate` tính lại hash của output và so khớp.
- **Sidecar được bảo vệ**: renderer patch không được override các field do domain sở hữu (`schema_version`, `artifact_type`, `generator`, `generator_version`, `payload_schema_version`, `output`, `output_sha256`, `formats`, `created_at`, `source_fingerprints`, `sources`) — vi phạm là `ArtifactError`; sidecar sau merge được schema-revalidate trước khi ghi.
- **`--format` được kiểm tra qua registry trước khi dùng trong path construction**, chặn giá trị lạ chèn vào tên file.

## Alternatives

- UUID/tên thư mục ngẫu nhiên thuần: đọc khó, phá convention timestamped hiện có, và không tự giải quyết overwrite (`mkdir -p` vẫn ghi đè file bên trong).
- Directory-rename hai pha (stage dir → rename nguyên thư mục): với `--slug` khả thi nhưng với `--out` (đích là file trong thư mục user chọn) không áp dụng được; order sidecar-last + unlink-first cho bất biến như nhau trên cả hai đường.
- Yêu cầu `output_sha256` trong schema `required`: sidecar legacy sẽ fail `readSidecarFile` thành `VA-SIDECAR-INVALID` thay vì finding hash-mismatch có ý nghĩa; optional + check ở validate cho thông báo chính xác hơn.
- fsync đầy đủ mọi cấp (file + dir + recursive): chi phí fs call lớn trên mọi build; best-effort dir fsync + fsync temp file trước rename là điểm cân bằng — process-kill an toàn ngay cả hôm nay (rename sau khi write trả về), power-loss là cửa sổ còn lại và được ghi nhận làm giới hạn.

## Consequences

- Build đồng thời cùng slug không bao giờ chia sẻ thư mục; rebuild không bao giờ ghi đè im lặng artifact đã có (thư mục mới, hoặc lỗi cấp phát).
- `validate` bắt cặp output↔sidecar bằng nội dung, không chỉ bằng metadata tĩnh — tamper/sw post-build bị phát hiện cho cả HTML lẫn MP4.
- Sidecar legacy (trước hardening) fail `validate` với `VA-SIDECAR-HASH-MISMATCH`; đường sửa là regenerate, không phải hand-edit sidecar.
- Kill giữa publication để lại thư mục slug thiếu sidecar: discovery drift bỏ qua thư mục đó, nên không làm hỏng baseline drift; người đọc thư mục phân biệt artifact hoàn chỉnh bằng sự tồn tại của sidecar.
- SIGKILL trong giai đoạn temp có thể để lại file `.tmp-*` — được ghi nhận làm giới hạn (signal SIGINT/SIGTERM được xử lý ở tầng video, xem DEC-0008; tầng ghi file là đồng bộ và ngắn).
