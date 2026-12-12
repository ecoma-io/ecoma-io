FROM alpine@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f AS build
RUN apk add --no-cache gcc make musl-dev pkgconfig libevent-dev libevent-static openssl-dev openssl-libs-static
COPY healthcheck.c /tmp/healthcheck.c
RUN wget -qO /tmp/pgbouncer.tar.gz https://github.com/pgbouncer/pgbouncer/releases/download/pgbouncer_1_26_1/pgbouncer-1.26.1.tar.gz && tar -xzf /tmp/pgbouncer.tar.gz -C /tmp
WORKDIR /tmp/pgbouncer-1.26.1
RUN ./configure LDFLAGS="-static" > /dev/null && make -j"$(nproc)" pgbouncer > /dev/null && cp pgbouncer /usr/local/bin/pgbouncer && gcc -Os -static -o /usr/local/bin/pgbouncer-healthcheck /tmp/healthcheck.c && strip --strip-all /usr/local/bin/pgbouncer /usr/local/bin/pgbouncer-healthcheck && /usr/local/bin/pgbouncer -V > /dev/null

FROM scratch
COPY --from=build /usr/local/bin/pgbouncer /usr/local/bin/pgbouncer
COPY --from=build /usr/local/bin/pgbouncer-healthcheck /usr/local/bin/pgbouncer-healthcheck
USER 65534:65534
EXPOSE 6432
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s CMD ["/usr/local/bin/pgbouncer-healthcheck"]
ENTRYPOINT ["pgbouncer"]
CMD ["-h"]
