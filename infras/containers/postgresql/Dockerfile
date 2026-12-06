FROM timescale/timescaledb-ha:pg18.7-ts2.32.2-r634.1 AS builder
# Stage builder biên dịch pg_fts và cài vào đường dẫn hệ thống, cần root.
# hadolint ignore=DL3002
USER root
RUN sed -i 's/arch=amd64/arch=amd64,arm64/g' /etc/apt/sources.list.d/pgdg.list
RUN apt-get update && apt-get install -y --no-install-recommends build-essential postgresql-server-dev-18 && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/pg_fts.tar.gz https://github.com/gburd/pg_fts/archive/refs/tags/v1.18.4.tar.gz && tar -xzf /tmp/pg_fts.tar.gz -C /tmp
RUN make -C /tmp/pg_fts-1.18.4 install PG_CONFIG=/usr/lib/postgresql/18/bin/pg_config

FROM timescale/timescaledb-ha:pg18.7-ts2.32.2-r634.1
COPY --from=builder /usr/lib/postgresql/18/lib/pg_fts.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/share/postgresql/18/extension/pg_fts* /usr/share/postgresql/18/extension/
COPY extensions.postgres.sql /docker-entrypoint-initdb.d/00-extensions.sql
# Base mặc định chạy bằng user postgres; khai báo tường minh ở stage cuối để
# gate misconfig không đọc USER root của stage builder làm user chạy image.
USER postgres
# pg_isready phải trỏ đúng socket dir của base (PGSOCKET), không phải default.
HEALTHCHECK CMD ["/bin/sh", "-c", "pg_isready -U postgres -h \"$PGSOCKET\""]
