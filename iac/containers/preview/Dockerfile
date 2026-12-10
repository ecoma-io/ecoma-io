# Stage biên dịch pgbouncer 1.26.1 từ mã nguồn: apt repo không có bản pin được version.
FROM debian:trixie-slim AS pgbouncer-build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential libevent-dev libssl-dev pkg-config ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/pgbouncer.tar.gz https://github.com/pgbouncer/pgbouncer/releases/download/pgbouncer_1_26_1/pgbouncer-1.26.1.tar.gz && tar -xzf /tmp/pgbouncer.tar.gz -C /tmp
WORKDIR /tmp/pgbouncer-1.26.1
RUN ./configure > /dev/null && make -j"$(nproc)" pgbouncer > /dev/null && cp pgbouncer /usr/local/bin/pgbouncer

# Stage biên dịch preview-ingress từ crate, truyền qua BuildKit named context `ingress`.
# Suppression DL3022 — Why: hadolint không model named context nên coi `ingress` là alias chưa định nghĩa;
# Safety: build thật resolve context qua --build-context trong target `build` của project.json;
# Scope: đúng 2 dòng COPY dưới đây.
FROM rust:1-slim-bookworm AS ingress-build
WORKDIR /build
# hadolint ignore=DL3022
COPY --from=ingress Cargo.toml ./
# hadolint ignore=DL3022
COPY --from=ingress src ./src
RUN cargo build --release --bin preview-ingress

FROM ecoma-postgresql:pg18.7-ts2.32.2 AS pg-ext

# Stage tập hợp binary từ nguồn chính thức đã pin: workerd từ npm registry,
# openobserve từ image chính thức (binary nằm ở /openobserve, build trên trixie-slim).
FROM openobserve/openobserve:v1.2.0 AS openobserve
FROM debian:trixie-slim AS tools
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/workerd.tgz https://registry.npmjs.org/@cloudflare/workerd-linux-64/-/workerd-linux-64-1.20261127.1.tgz && tar -xzf /tmp/workerd.tgz -C /tmp && cp /tmp/package/bin/workerd /usr/local/bin/workerd
COPY --from=openobserve /openobserve /usr/local/bin/openobserve

FROM postgres:18-trixie
COPY --from=pgbouncer-build /usr/local/bin/pgbouncer /usr/local/bin/pgbouncer
COPY --from=tools /usr/local/bin/workerd /usr/local/bin/workerd
COPY --from=tools /usr/local/bin/openobserve /usr/local/bin/openobserve
COPY --from=ingress-build /build/target/release/preview-ingress /usr/local/bin/preview-ingress
COPY --from=pg-ext /usr/lib/postgresql/18/lib/timescaledb.so /usr/lib/postgresql/18/lib/
COPY --from=pg-ext /usr/lib/postgresql/18/lib/timescaledb-2.32.2.so /usr/lib/postgresql/18/lib/
COPY --from=pg-ext /usr/lib/postgresql/18/lib/timescaledb-tsl-2.32.2.so /usr/lib/postgresql/18/lib/
COPY --from=pg-ext /usr/lib/postgresql/18/lib/vector.so /usr/lib/postgresql/18/lib/
COPY --from=pg-ext /usr/lib/postgresql/18/lib/vectorscale-0.9.1.so /usr/lib/postgresql/18/lib/
COPY --from=pg-ext /usr/lib/postgresql/18/lib/pg_fts.so /usr/lib/postgresql/18/lib/
COPY --from=pg-ext /usr/share/postgresql/18/extension/timescaledb.control /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/timescaledb--2.32.2.sql /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/vector.control /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/vector--0.8.7.sql /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/vectorscale.control /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/vectorscale--0.9.1.sql /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/pg_fts.control /usr/share/postgresql/18/extension/
COPY --from=pg-ext /usr/share/postgresql/18/extension/pg_fts--1.18.4.sql /usr/share/postgresql/18/extension/
COPY --from=pg-ext /docker-entrypoint-initdb.d/00-extensions.sql /etc/preview/extensions.sql
COPY --chmod=0755 supervisor.sh /usr/local/bin/preview-supervisor
COPY --chmod=0644 pgbouncer-default.ini /etc/preview/pgbouncer-default.ini
COPY --chmod=0644 userlist-default.txt /etc/preview/userlist.txt
# libevent-2.1-7t? khớp cả hai tên package trixie (t64 và không) cho runtime link của pgbouncer.
RUN apt-get update && apt-get install -y --no-install-recommends 'libevent-2.1-7t?' && rm -rf /var/lib/apt/lists/* && chmod 0755 /etc/preview && install -d -o postgres -g postgres -m 0755 /var/lib/openobserve
ENV PGDATA=/var/lib/postgresql/18/docker \
  PGBOUNCER_CONFIG=/etc/preview/pgbouncer-default.ini \
  ZO_DATA_DIR=/var/lib/openobserve \
  ZO_LOCAL_MODE=true \
  ZO_META_STORE=sqlite \
  ZO_TELEMETRY=false \
  ZO_HTTP_PORT=5080 \
  ZO_COMPACT_ENABLED=false \
  ZO_USAGE_REPORTING_ENABLED=false \
  ZO_RESULT_CACHE_ENABLED=false \
  ZO_MEMORY_CACHE_ENABLED=false \
  ZO_QUERY_HISTORY_ENABLED=false \
  ZO_SELF_METRIC_CONSUMPTION_ENABLED=false \
  ZO_PROMETHEUS_ENABLED=false \
  ZO_COMPACT_FAST_MODE=false \
  ZO_MMDB_DISABLE_DOWNLOAD=true \
  ZO_BLOOM_FILTER_ENABLED=false \
  ZO_MODEL_PRICING_SYNC_INTERVAL_SECS=604800 \
  ZO_MEMORY_CACHE_MAX_SIZE=256 \
  ZO_MEM_TABLE_MAX_SIZE=64 \
  ZO_MAX_FILE_SIZE_IN_MEMORY=32 \
  ZO_MEMORY_QUEUE_MAX_SIZE_MB=8 \
  ZO_HTTP_WORKER_NUM=2 \
  ZO_GRPC_RUNTIME_WORKER_NUM=1 \
  ZO_MEM_DUMP_THREAD_NUM=1 \
  ZO_GRPC_RUNTIME_BLOCKING_WORKER_NUM=2 \
  ZO_JOB_RUNTIME_WORKER_NUM=1 \
  ZO_JOB_RUNTIME_BLOCKING_WORKER_NUM=2 \
  ZO_WAL_RUNTIME_WORKER_NUM=1
EXPOSE 6432 5080 8080 8443
# pgbouncer/workerd/openobserve/ingress không cần root; chạy toàn bộ bằng user postgres của base.
USER postgres
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 CMD ["pg_isready", "-h", "127.0.0.1", "-p", "6432"]
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/preview-supervisor"]
