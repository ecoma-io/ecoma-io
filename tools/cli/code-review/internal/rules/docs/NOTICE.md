# NOTICE

Rule docs đặt tên theo ngôn ngữ (go.md, rust.md, sql.md, ...) khởi nguồn từ
[alibaba/open-code-review](https://github.com/alibaba/open-code-review)
(`internal/config/rules/rule_docs/`, upstream commit 999affc), giấy phép
Apache License 2.0 (xem LICENSE). Kể từ khi đưa vào, dự án đã tuỳ biến và
chủ động maintain các file này — không còn là bản sao nguyên verbatim của
upstream, chỉnh sửa trực tiếp là cách maintain bình thường; ghi chú này chỉ
giữ attribution nguồn gốc.

Files prefixed `local-` are written by this project (precision-over-recall
style); `local-default.md` is the fallback for unmatched paths. The mapping
table in `../docs.go` decides which files run for a given path.
