# Lightweight Reverse Proxy

Edge proxy siêu nhẹ cho môi trường preview: TLS termination, định tuyến theo Host và giả lập header Cloudflare. Chỉ hỗ trợ HTTP/1.1 và HTTP/2 (ALPN trên TCP), không có HTTP/3 — binary tĩnh ~2.7 MB, RSS ~5 MB, không phụ thuộc C toolchain.

## Features

- HTTP/1.1, HTTP/2 (ALPN trên TCP).
- TLS termination: chứng chỉ theo domain chính xác và wildcard (`*.suffix`, một cấp), chứng chỉ mặc định cho SNI không khớp.
- Định tuyến theo Host: mỗi host tối đa hai upstream (`latest`, `dev`), chọn bằng header `X-Upstream`; thiếu header → round robin; giá trị không hợp lệ → 400.
- Lỗi: host lạ → 404; upstream từ chối kết nối → 502; quá timeout → 504; forward response lỗi nguyên vẹn; không bao giờ fallback.
- YAML + polling reload không restart; cấu hình sai bị từ chối, giữ cấu hình đang chạy; request đang bay không gián đoạn.
- Giới hạn: `max_connections`, `keepalive_idle_ms` (đóng kết nối keep-alive nhàn rỗi).
- Streaming: thân request/response truyền qua trực tiếp (zero-copy `Incoming`), không buffer toàn bộ.

## Configuration

Xem `config.example.yaml` cho đầy đủ các trường listener, host routing, TLS và section `edge:` giả lập header Cloudflare (luôn-ghi-đè và fill-if-absent).

## Quick start

```sh
cargo build --release
./target/release/gencert --out certs app.test '*.preview.test'
./target/release/preview-ingress config.yaml
./target/release/loadgen --server-name app.test --ca certs/cert.pem \
  --host app.test --seconds 10 --concurrency 8 127.0.0.1:443
```

## Testing

31 test xanh (`cargo test`): routing 13, TLS/host 5, reload 5, edge headers 5, gencert 3.

## Known limitations

- Không có access log, metrics, health check; WebSocket upgrade chưa kiểm chứng đầy đủ; chưa có mTLS.
- `max_connections` giới hạn kết nối TCP đã được phục vụ; kết nối chờ slot nằm trong backlog.
