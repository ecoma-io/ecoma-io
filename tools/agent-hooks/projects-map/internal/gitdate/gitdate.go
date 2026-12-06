// Package gitdate suy ra ngày giới thiệu của từng project từ lịch sử git bằng
// một lệnh duy nhất: timestamp author (%at) nhỏ nhất trong các commit chạm vào
// project.json của project đó. Dùng %at chứ không %ct (committer time) vì
// workflow của workspace amend lại commit init liên tục: %ct đổi sau mỗi lần
// amend còn %at giữ nguyên — key thứ tự phải bất biến với rewrite lịch sử.
// Mọi lỗi (không phải git repo, chưa có commit, thiếu git binary) trả nil:
// project thiếu date được sort như "chưa commit", hook không được phép chết
// vì lý do git.
package gitdate

import (
	"context"
	"os/exec"
	"strconv"
	"strings"
)

// manifestSuffix là đuôi path manifest mà git in ra (path luôn forward slash);
// manifest ở gốc workspace không có prefix thư mục.
const manifestSuffix = "/project.json"

// manifestPathspec giới hạn pass `git log` vào các file manifest, đủ khớp cả
// project.json nằm ở gốc workspace lẫn ở mọi độ sâu thư mục.
const manifestPathspec = ":(glob)**/project.json"

// ManifestDates chạy một pass `git log` từ workspaceRoot và trả về map
// project root (rel path, forward slash; root workspace là ".") -> giây unix
// author time nhỏ nhất. Project chưa từng được commit không có entry.
func ManifestDates(workspaceRoot string) map[string]int64 {
	cmd := exec.CommandContext(context.Background(), "git", "log", "--format=%at", "--name-only", "--", manifestPathspec)
	cmd.Dir = workspaceRoot
	out, err := cmd.Output()
	if err != nil {
		return nil
	}

	dates := make(map[string]int64)
	var ts int64
	seen := false
	for line := range strings.SplitSeq(string(out), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if t, err := strconv.ParseInt(line, 10, 64); err == nil {
			ts, seen = t, true
			continue
		}
		// Dòng không phải toàn chữ số là path manifest; bỏ qua nếu chưa gặp
		// header nào để output dị dạng không sinh ra date ảo.
		if !seen {
			continue
		}
		root := "."
		if p, ok := strings.CutSuffix(line, manifestSuffix); ok {
			root = p
		}
		if prev, ok := dates[root]; !ok || ts < prev {
			dates[root] = ts
		}
	}
	return dates
}
