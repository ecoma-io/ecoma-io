// Package diff tải diff và nội dung file từ git.
package diff

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"

	"ecoma.io/tools/cli/code-review/internal/config"
)

// Line là một dòng trong hunk: Kind là ' ' (context), '+' (thêm) hoặc '-'
// (bớt).
type Line struct {
	Kind byte
	Text string
}

// Hunk là một khối thay đổi liên tiếp của một file.
type Hunk struct {
	OldStart, OldCount, NewStart, NewCount int
	Lines                                  []Line
}

// FileDiff là diff của một file. Status là "modified", "added", "deleted"
// hoặc "renamed"; NewContent là nội dung file mới theo dòng.
type FileDiff struct {
	Path, OldPath    string
	Status           string
	Binary, TooLarge bool
	Hunks            []Hunk
	NewContent       []string
}

// ExcludedFile là file bị loại khỏi review kèm lý do.
type ExcludedFile struct {
	Path, Reason string
}

// Set là kết quả tải diff: file sẽ review và file đã loại.
type Set struct {
	Files    []FileDiff
	Excluded []ExcludedFile
}

// Engine là contract truy cập diff và nội dung file của working tree.
type Engine interface {
	Load(ctx context.Context) (Set, error)                                       // seals refs to SHAs first
	ReadFile(ctx context.Context, path string, start, end int) ([]string, error) // containment-checked, at sealed ref (workspace: disk)
	// CommitMessage trả message của commit đã seal (commit mode); chuỗi
	// rỗng ở mode khác hoặc khi git lỗi, không bao giờ fail lần chạy.
	CommitMessage(ctx context.Context) string
}

// Sealer do engine hiện thực, trả SHA các ref đã seal bởi Load: base
// (workspace: HEAD hoặc cây rỗng; range: merge-base), commit (commit mode)
// và cha đầu của commit đó. Cho kiểm chứng bất biến "mọi truy cập sau Load
// đọc đúng ref đã seal".
type Sealer interface {
	SealedBase() string
	SealedCommit() string
	FirstParent() string
}

// NewEngine dựng Engine từ cấu hình. Thư mục gốc repo được tìm từ cwd tại
// thời điểm gọi NewEngine qua "git rev-parse --show-toplevel" và được
// chuẩn hoá qua EvalSymlinks làm ranh giới containment; sau đó mọi lệnh
// git đều chạy trong thư mục đó với bộ cờ chống khoá index, textconv và
// quote path.
func NewEngine(cfg config.Config) (Engine, error) {
	switch cfg.Mode {
	case "workspace", "commit", "range":
	default:
		return nil, fmt.Errorf("unknown review mode %q", cfg.Mode)
	}
	if cfg.DiffContext < 0 {
		return nil, errors.New("diff context must not be negative")
	}
	ctx := context.Background()
	root, err := gitRoot(ctx)
	if err != nil {
		return nil, err
	}
	rootAbs, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil, fmt.Errorf("git rev-parse: cannot resolve repo root %q: %w", root, err)
	}
	return &engine{cfg: cfg, root: root, rootAbs: filepath.Clean(rootAbs)}, nil
}
