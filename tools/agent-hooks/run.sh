#!/usr/bin/env bash
# Chạy một hook Go: `go run` nuốt exit code của binary (luôn thoát 1 kèm dòng
# "exit status N"), trong khi contract hook yêu cầu exit 2 = chặn. Build ra
# binary tạm rồi exec để exit code truyền nguyên vẹn; go build cache khiến
# các lần sau chỉ còn link. Đường dẫn file tạm duy nhất mỗi lần gọi để hai
# hook chạy song song không giành nhau binary đang thực thi.
set -euo pipefail

workspace="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tool="$1"
shift

mkdir -p "${workspace}/.cache/agent-hooks"
bin="$(mktemp "${workspace}/.cache/agent-hooks/${tool//\//-}.XXXXXXXXXX")"
trap "rm -f \"$bin\"" EXIT

cd "$workspace" || exit 1
go build -o "$bin" "./tools/agent-hooks/$tool"
exec "$bin" "$@"
