FROM timescale/timescaledb-ha:pg18.7-ts2.32.2-r634.1 AS builder
USER root
RUN sed -i 's/arch=amd64/arch=amd64,arm64/g' /etc/apt/sources.list.d/pgdg.list
RUN apt-get update && apt-get install -y --no-install-recommends build-essential postgresql-server-dev-18 && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL -o /tmp/pg_fts.tar.gz https://github.com/gburd/pg_fts/archive/refs/tags/v1.18.4.tar.gz && tar -xzf /tmp/pg_fts.tar.gz -C /tmp
RUN make -C /tmp/pg_fts-1.18.4 install PG_CONFIG=/usr/lib/postgresql/18/bin/pg_config
USER postgres

FROM postgres@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328 AS postgres-full
RUN apt-get purge -y postgresql-18-jit && apt-get autoremove --purge -y && dpkg --remove --force-depends perl perl-modules-5.40 libperl5.40 debconf ucf postgresql-common postgresql-client-common && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/locale /usr/share/man /usr/share/postgresql/18/man /usr/lib/apt /usr/lib/systemd /usr/lib/udev /usr/lib/gnupg /usr/lib/kernel /usr/lib/postgresql/18/lib/pgxs && echo "shared_preload_libraries = 'timescaledb'" >> /usr/share/postgresql/18/postgresql.conf.sample && echo "jit = off" >> /usr/share/postgresql/18/postgresql.conf.sample

FROM debian@sha256:ab3b3c8c5159eebfca4376430132d53c4d425f869c765ecbe47177a030da575d
COPY --from=postgres-full /usr/lib/ /usr/lib/
COPY --from=postgres-full /usr/share/ /usr/share/
COPY --from=postgres-full /usr/local/ /usr/local/
COPY --from=postgres-full /etc/ /etc/
COPY --from=postgres-full /var/lib/dpkg/ /var/lib/dpkg/
COPY --from=builder /usr/lib/postgresql/18/lib/pg_fts.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/lib/postgresql/18/lib/timescaledb.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/lib/postgresql/18/lib/timescaledb-2.32.2.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/lib/postgresql/18/lib/timescaledb-tsl-2.32.2.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/lib/postgresql/18/lib/vector.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/lib/postgresql/18/lib/vectorscale-0.9.1.so /usr/lib/postgresql/18/lib/
COPY --from=builder /usr/share/postgresql/18/extension/pg_fts.control /usr/share/postgresql/18/extension/pg_fts.control
COPY --from=builder /usr/share/postgresql/18/extension/pg_fts--1.18.4.sql /usr/share/postgresql/18/extension/pg_fts--1.18.4.sql
COPY --from=builder /usr/share/postgresql/18/extension/timescaledb.control /usr/share/postgresql/18/extension/timescaledb.control
COPY --from=builder /usr/share/postgresql/18/extension/timescaledb--2.32.2.sql /usr/share/postgresql/18/extension/timescaledb--2.32.2.sql
COPY --from=builder /usr/share/postgresql/18/extension/vector.control /usr/share/postgresql/18/extension/vector.control
COPY --from=builder /usr/share/postgresql/18/extension/vector--0.8.7.sql /usr/share/postgresql/18/extension/vector--0.8.7.sql
COPY --from=builder /usr/share/postgresql/18/extension/vectorscale.control /usr/share/postgresql/18/extension/vectorscale.control
COPY --from=builder /usr/share/postgresql/18/extension/vectorscale--0.9.1.sql /usr/share/postgresql/18/extension/vectorscale--0.9.1.sql
COPY extensions.postgres.sql /docker-entrypoint-initdb.d/00-extensions.sql
ENV LANG=en_US.utf8 PGDATA=/var/lib/postgresql/data PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/lib/postgresql/18/bin
EXPOSE 5432
VOLUME /var/lib/postgresql/data
STOPSIGNAL SIGQUIT
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["postgres"]
HEALTHCHECK CMD ["/usr/lib/postgresql/18/bin/pg_isready", "-U", "postgres", "-h", "/var/run/postgresql"]
