package engine

import (
	"bytes"
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"
)

// SpawnFn là biên spawn cho test: chạy argv trong dir, trả exit code và
// stdout+stderr gộp.
type SpawnFn func(argv []string, dir string, env []string) (int, string)

// DefaultSpawn là SpawnFn thật: engine chạy đồng bộ ngắn nên không cần
// context hủy; env truyền thẳng để kiểm soát PATH prepend.
func DefaultSpawn(argv []string, dir string, env []string) (int, string) {
	if len(argv) == 0 {
		return -1, "empty argv"
	}
	// #nosec G204 -- Why: argv đến từ toolchain.yaml sở hữu workspace, không
	// phải input người dùng. Safety: exec trực tiếp không qua shell. Scope:
	// một helper spawn duy nhất của package.
	cmd := exec.CommandContext(context.Background(), argv[0], argv[1:]...)
	cmd.Dir = dir
	cmd.Env = env
	var buf bytes.Buffer
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	err := cmd.Run()
	if err == nil {
		return 0, buf.String()
	}
	e := &exec.ExitError{}
	if errors.As(err, &e) {
		return e.ExitCode(), buf.String()
	}
	return -1, buf.String() + err.Error()
}

// envWithPrepend trả env kế thừa với dir prepend vào PATH — cần cho
// jactionlint, lặng lẽ bỏ qua shellcheck khi không tìm thấy trên PATH.
func envWithPrepend(base []string, dir string) []string {
	if dir == "" {
		return base
	}
	out := make([]string, 0, len(base))
	for _, kv := range base {
		if after, ok := strings.CutPrefix(kv, "PATH="); ok {
			out = append(out, "PATH="+dir+string(os.PathListSeparator)+after)
			continue
		}
		out = append(out, kv)
	}
	return out
}
