#!/bin/bash
# Giám sát toàn bộ hạ tầng preview trong một container: postgres, pgbouncer,
# openobserve, workerd và preview-ingress; hoàn toàn non-root, không s6.
# TERM/INT được forward xuống từng child qua trap cục bộ trong supervise():
# postgres cần INT để shutdown sạch (xoá postmaster.pid), còn lại dùng TERM.
set -u

log_dir=/tmp/preview
mkdir -p "$log_dir"
rm -f "$log_dir/stop"
shutdown=0
pids=()

on_term() {
  shutdown=1
  : >"$log_dir/stop"
  kill -TERM "${pids[@]}" 2>/dev/null
}
trap on_term TERM INT

supervise() {
  name=$1
  stop_sig=$2
  shift 2
  child=""
  trap "kill -$stop_sig \$child 2>/dev/null" TERM INT
  while [ "$shutdown" = 0 ] && [ ! -e "$log_dir/stop" ]; do
    "$@" >>"$log_dir/$name.log" 2>&1 &
    child=$!
    wait "$child"
    code=$?
    [ -e "$log_dir/stop" ] && return 0
    printf '[%s] thoát mã %s, khởi động lại sau 1s\n' "$name" "$code"
    sleep 1
  done
}

gate_tcp() {
  port=$1
  for ((i = 0; i < 240; i++)); do
    (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null && return 0
    [ -e "$log_dir/stop" ] && return 1
    sleep 0.5
  done
  return 1
}

if [ ! -s "${PGDATA:?PGDATA must be set}/PG_VERSION" ]; then
  if [ -n "${POSTGRES_PASSWORD:-}" ]; then
    umask 077
    printf '%s\n' "$POSTGRES_PASSWORD" >"$log_dir/initdb-pw"
    initdb --username=postgres --pwfile="$log_dir/initdb-pw" --encoding=UTF8 --locale=C.UTF-8 --auth-host=scram-sha-256
    rm -f "$log_dir/initdb-pw"
  else
    initdb --username=postgres --encoding=UTF8 --locale=C.UTF-8 --auth-host=trust
  fi
fi

supervise pg INT postgres -D "$PGDATA" -c listen_addresses=127.0.0.1 -c shared_preload_libraries=timescaledb &
pids+=("$!")

until pg_isready -h 127.0.0.1 -p 5432 -q; do
  [ -e "$log_dir/stop" ] && exit 0
  sleep 0.5
done
printf '[supervisor] postgres sẵn sàng trên 5432\n'

if [ -n "${POSTGRES_DB:-}" ] && [ "$POSTGRES_DB" != "postgres" ]; then
  psql -U postgres -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$POSTGRES_DB'" | grep -q 1 ||
    psql -U postgres -d postgres -c "CREATE DATABASE \"$POSTGRES_DB\""
fi

psql -U postgres -d "${POSTGRES_DB:-postgres}" -v ON_ERROR_STOP=1 -f /etc/preview/extensions.sql || {
  printf '[supervisor] không tạo được extension bắt buộc\n' >&2
  exit 1
}

supervise pgbouncer TERM pgbouncer "${PGBOUNCER_CONFIG:?PGBOUNCER_CONFIG must be set}" &
pids+=("$!")
gate_tcp 6432 || {
  printf '[supervisor] pgbouncer không mở cổng 6432\n' >&2; exit 1
}
printf '[supervisor] pgbouncer sẵn sàng trên 6432\n'

# O2 v1.2 bắt buộc root user; dev default chỉ đặt khi deployer không truyền env.
export ZO_ROOT_USER_EMAIL="${ZO_ROOT_USER_EMAIL:-root@example.com}"
export ZO_ROOT_USER_PASSWORD="${ZO_ROOT_USER_PASSWORD:-Complexpass#123}"
supervise openobserve TERM openobserve &
pids+=("$!")
gate_tcp 5080 || {
  printf '[supervisor] openobserve không mở cổng 5080\n' >&2; exit 1
}
printf '[supervisor] openobserve sẵn sàng trên 5080\n'

if [ -n "${WORKERD_CONFIG:-}" ]; then
  supervise workerd TERM workerd serve --experimental "$WORKERD_CONFIG" -w &
  pids+=("$!")
  printf '[supervisor] workerd đã khởi động với %s\n' "$WORKERD_CONFIG"
fi

if [ -n "${INGRESS_CONFIG:-}" ]; then
  supervise ingress TERM preview-ingress "$INGRESS_CONFIG" &
  pids+=("$!")
  printf '[supervisor] preview-ingress đã khởi động với %s\n' "$INGRESS_CONFIG"
fi

tail -n +1 -q -f "$log_dir/pg.log" "$log_dir/pgbouncer.log" "$log_dir/openobserve.log" &
for extra in workerd ingress; do
  [ -f "$log_dir/$extra.log" ] && tail -n +1 -f "$log_dir/$extra.log" &
done

wait "${pids[@]}"
printf '[supervisor] tắt sạch\n'
exit 0
