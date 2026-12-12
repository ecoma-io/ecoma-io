FROM openobserve/openobserve@sha256:896361d533cac56ef346d940b1ddd6664e04d5f9606bd80b4a2e28069a33020e AS o2

FROM alpine@sha256:49340b346798875b5592e5d420241f2f9cfba5f47e62ebb1446a1b34734e898f AS build
RUN apk add --no-cache gcc musl-dev
COPY healthcheck.c /tmp/healthcheck.c
RUN gcc -Os -static -o /usr/local/bin/o2-healthcheck /tmp/healthcheck.c
USER nobody

FROM scratch
COPY --from=o2 /openobserve /openobserve
COPY --from=o2 /lib64/ld-linux-x86-64.so.2 /lib64/ld-linux-x86-64.so.2
COPY --from=o2 /usr/lib/x86_64-linux-gnu/libc.so.6 /usr/lib/x86_64-linux-gnu/
COPY --from=o2 /usr/lib/x86_64-linux-gnu/libm.so.6 /usr/lib/x86_64-linux-gnu/
COPY --from=o2 /usr/lib/x86_64-linux-gnu/libgcc_s.so.1 /usr/lib/x86_64-linux-gnu/
COPY --from=o2 /usr/lib/x86_64-linux-gnu/libz.so.1 /usr/lib/x86_64-linux-gnu/
COPY --from=o2 /usr/lib/x86_64-linux-gnu/libnss_dns.so.2 /usr/lib/x86_64-linux-gnu/
COPY --from=o2 /usr/lib/x86_64-linux-gnu/libnss_files.so.2 /usr/lib/x86_64-linux-gnu/
COPY --from=o2 /etc/nsswitch.conf /etc/nsswitch.conf
COPY --from=o2 /etc/ssl/certs /etc/ssl/certs
COPY --from=o2 /tmp /tmp
COPY --from=build /usr/local/bin/o2-healthcheck /usr/local/bin/o2-healthcheck
ENV ZO_DATA_DIR=/data ZO_HTTP_PORT=5080
EXPOSE 5080
VOLUME /data
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s CMD ["/usr/local/bin/o2-healthcheck"]
CMD ["/openobserve"]
