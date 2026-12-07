package diff

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os/exec"
	"strings"
)

// gitStderrLimit là số byte stderr tối đa được ghép vào thông báo lỗi.
const gitStderrLimit = 2000

// maxRefOutputLimit là số byte stdout tối đa của các lệnh git chỉ trả một
// dòng id (rev-parse, merge-base) hoặc hai id cách nhau một dấu cách
// (rev-list --parents): đủ cho id SHA-256 64 hex, không chỉ SHA-1 40 hex.
const maxRefOutputLimit = 256

// runGit chạy git với các cờ cứng hoá (không khoá index, path không
// escape) trong thư mục gốc repo và trả về stdout bị chặn dung lượng.
// Lỗi mang stderr của git (đã trim về tối đa gitStderrLimit) kèm tên
// subcommand.
func (e *engine) runGit(ctx context.Context, maxOut int, args ...string) ([]byte, error) {
	full := make([]string, 0, len(args)+6)
	full = append(full, "--no-optional-locks", "-c", "core.quotepath=false", "-c", "diff.autoRefreshIndex=false")
	full = append(full, args...)
	// #nosec G204 -- binary "git" cố định; args do engine dựng từ ref đã
	// seal thành SHA và path đã validate, không tới từ input chưa kiểm tra.
	cmd := exec.CommandContext(ctx, "git", full...)
	cmd.Dir = e.root
	out := &capBuffer{limit: maxOut}
	errb := &capBuffer{limit: gitStderrLimit + 8}
	cmd.Stdout, cmd.Stderr = out, errb
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return nil, fmt.Errorf("git %s: %w", args[0], ctx.Err())
		}
		return out.buf.Bytes(), &gitError{sub: args[0], msg: stderrMessage(err, errb), code: exitCodeOf(err)}
	}
	if out.truncated {
		return out.buf.Bytes(), fmt.Errorf("git %s: output exceeds %d bytes", args[0], maxOut)
	}
	return out.buf.Bytes(), nil
}

// sealRef đổi ref (tên nhánh, tag, HEAD, SHA...) thành SHA commit bất biến
// để mọi lệnh git sau này không phụ thuộc ref di chuyển được.
func (e *engine) sealRef(ctx context.Context, ref string) (string, error) {
	out, err := e.runGit(ctx, maxRefOutputLimit, "rev-parse", "--verify", "--quiet", "--end-of-options", ref+"^{commit}")
	if err != nil {
		return "", fmt.Errorf("cannot resolve ref %q", ref)
	}
	sha := strings.TrimSpace(string(out))
	if sha == "" {
		return "", fmt.Errorf("cannot resolve ref %q", ref)
	}
	return sha, nil
}

// firstParentOf trả về cha đầu của commit qua "git rev-list --parents -n
// 1"; root commit trả chuỗi rỗng.
func (e *engine) firstParentOf(ctx context.Context, sha string) (string, error) {
	out, err := e.runGit(ctx, maxRefOutputLimit, "rev-list", "--parents", "-n", "1", sha)
	if err != nil {
		return "", err
	}
	fields := strings.Fields(string(out))
	if len(fields) < 2 {
		return "", nil
	}
	return fields[1], nil
}

// emptyTree trả về SHA của cây rỗng, dùng làm base cho repo unborn.
func (e *engine) emptyTree(ctx context.Context) (string, error) {
	cmd := exec.CommandContext(ctx, "git", "hash-object", "-t", "tree", "--stdin")
	cmd.Dir = e.root
	cmd.Stdin = strings.NewReader("")
	var out bytes.Buffer
	errb := &capBuffer{limit: gitStderrLimit + 8}
	cmd.Stdout, cmd.Stderr = &out, errb
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return "", fmt.Errorf("git hash-object: %w", ctx.Err())
		}
		return "", fmt.Errorf("git hash-object: %s", stderrMessage(err, errb))
	}
	return strings.TrimSpace(out.String()), nil
}

// gitRoot tra thư mục gốc repo từ cwd hiện tại (thời điểm NewEngine).
func gitRoot(ctx context.Context) (string, error) {
	cmd := exec.CommandContext(ctx, "git", "rev-parse", "--show-toplevel")
	var out, errb bytes.Buffer
	cmd.Stdout, cmd.Stderr = &out, &errb
	if err := cmd.Run(); err != nil {
		if ctx.Err() != nil {
			return "", fmt.Errorf("git rev-parse: %w", ctx.Err())
		}
		msg := trimStderr(errb.String())
		if msg == "" {
			msg = err.Error()
		}
		return "", fmt.Errorf("git rev-parse: %s", msg)
	}
	root := strings.TrimSpace(out.String())
	if root == "" {
		return "", errors.New("git rev-parse: not a git repository")
	}
	return root, nil
}

// gitExitCode trích exit code từ lỗi git; -1 nếu không phải gitError.
func gitExitCode(err error) int {
	if ge, ok := errors.AsType[*gitError](err); ok {
		return ge.code
	}
	return -1
}

// gitError là lỗi chạy git: message mang stderr (đã trim) và giữ exit
// code để caller phân biệt các mã đặc biệt (ví dụ merge-base trả 1 khi
// không có tổ tiên chung).
type gitError struct {
	sub  string
	msg  string
	code int
}

func (e *gitError) Error() string { return "git " + e.sub + ": " + e.msg }

func exitCodeOf(err error) int {
	if ee, ok := errors.AsType[*exec.ExitError](err); ok {
		return ee.ExitCode()
	}
	return -1
}

func stderrMessage(err error, b *capBuffer) string {
	msg := trimStderr(b.buf.String())
	if msg == "" {
		msg = err.Error()
	}
	return msg
}

// trimStderr cắt stderr về tối đa gitStderrLimit byte, bỏ khoảng trắng
// hai đầu.
func trimStderr(s string) string {
	s = strings.TrimSpace(s)
	if len(s) > gitStderrLimit {
		s = s[:gitStderrLimit]
	}
	return s
}

// capBuffer là bytes.Buffer có chặn dung lượng: phần ghi vượt limit bị
// bỏ và đánh dấu truncated, để output của git không phình to không kiểm
// soát.
type capBuffer struct {
	buf       bytes.Buffer
	limit     int
	truncated bool
}

func (b *capBuffer) Write(p []byte) (int, error) {
	n := min(b.limit-b.buf.Len(), len(p))
	if n > 0 {
		_, _ = b.buf.Write(p[:n])
	}
	if len(p) > n {
		b.truncated = true
	}
	return len(p), nil
}
