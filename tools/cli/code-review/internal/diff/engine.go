package diff

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"ecoma.io/tools/cli/code-review/internal/config"
)

// Giới hạn dung lượng: output mỗi lần gọi git và nội dung file đọc từ
// đĩa/object store đều bị chặn; file untracked vượt ngưỡng coi như
// binary để không đọc cả file vào bộ nhớ.
const (
	maxGitOutput = 64 << 20 // 64 MiB
	MaxFileSize  = 64 << 20 // 64 MiB
)

// untrackedPeek là số byte đầu tiên dùng dò NUL của file untracked.
const untrackedPeek = 8000

// engine là hiện thực Engine điều khiển git qua subprocess trong repo
// gốc. Load seal mọi ref thành SHA trước khi chạy diff; các lệnh đọc
// sau đó chỉ dùng SHA.
type engine struct {
	cfg     config.Config
	root    string // repo root từ "git rev-parse --show-toplevel"
	rootAbs string // EvalSymlinks(root), cleaned absolute; ranh giới containment

	sealedBase   string // workspace: HEAD (hoặc cây rỗng); range: merge-base
	sealedCommit string // commit: SHA của cfg.Commit
	sealedTo     string // range: SHA của cfg.To
	firstParent  string // commit: cha đầu của sealedCommit
	loaded       bool
}

// SealedBase, SealedCommit và FirstParent trả SHA các ref đã seal bởi Load:
// base (workspace: HEAD hoặc cây rỗng; range: merge-base), commit (commit
// mode) và cha đầu của commit đó.
func (e *engine) SealedBase() string   { return e.sealedBase }
func (e *engine) SealedCommit() string { return e.sealedCommit }
func (e *engine) FirstParent() string  { return e.firstParent }

// containmentError là lỗi containment: đường dẫn được giải quyết ra ngoài
// gốc repo sau khi đi qua symlink.
type containmentError struct{ path string }

func (e *containmentError) Error() string {
	return fmt.Sprintf("path %q escapes repository", e.path)
}

// Load tải Set theo mode đã cấu hình. Bước đầu tiên mọi mode đều là
// seal ref thành SHA.
func (e *engine) Load(ctx context.Context) (Set, error) {
	var (
		files []FileDiff
		excl  []ExcludedFile
		err   error
	)
	switch e.cfg.Mode {
	case "workspace":
		files, excl, err = e.loadWorkspace(ctx)
	case "commit":
		files, err = e.loadCommit(ctx)
	case "range":
		files, err = e.loadRange(ctx)
	default:
		return Set{}, fmt.Errorf("unknown review mode %q", e.cfg.Mode)
	}
	if err != nil {
		return Set{}, err
	}
	e.loaded = true
	return Set{Files: files, Excluded: excl}, nil
}

// CommitMessage trả nội dung message của commit đã seal ở chế độ commit
// ("git log -1 --format=%B <sha>"), sau khi sanitize giống config
// (bỏ ký tự điều khiển trừ \n\t, bỏ zero-width) và cắt 8000 rune. Bất kỳ
// lỗi nào (không phải commit mode, git lỗi) trả chuỗi rỗng — không bao giờ
// làm fail lần chạy.
func (e *engine) CommitMessage(ctx context.Context) string {
	if e.cfg.Mode != "commit" || e.sealedCommit == "" {
		return ""
	}
	out, err := e.runGit(ctx, maxBackgroundBytes, "log", "-1", "--format=%B", "--end-of-options", e.sealedCommit)
	if err != nil {
		return ""
	}
	// %B luôn nối newline cuối; trim để không dư dòng rỗng trong prompt.
	s := strings.Map(func(r rune) rune {
		if (r != '\n' && r != '\t' && unicode.IsControl(r)) || isZeroWidthRune(r) {
			return -1
		}
		return r
	}, strings.TrimSpace(string(out)))
	if r := []rune(s); len(r) > maxBackgroundRunes {
		s = string(r[:maxBackgroundRunes])
	}
	return s
}

// isZeroWidthRune nhận diện ký tự zero-width thường dùng để giấu payload.
func isZeroWidthRune(r rune) bool {
	switch r {
	case '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff':
		return true
	}
	return false
}

// Giới hạn nội dung commit message trả về cho background: trùng trần của
// config sanitize.
const (
	maxBackgroundBytes = 64 << 10
	maxBackgroundRunes = 8000
)

// ReadFile trả về dòng [start,end] (1-based, inclusive) của path. Path
// được kiểm tra containment trước; workspace đọc từ đĩa, các mode khác
// đọc từ object store tại SHA đã seal.
func (e *engine) ReadFile(ctx context.Context, p string, start, end int) ([]string, error) {
	if !e.loaded {
		return nil, errors.New("engine not loaded")
	}
	clean, err := cleanRelPath(p)
	if err != nil {
		return nil, err
	}
	var data []byte
	if e.cfg.Mode == "workspace" {
		data, err = e.readDiskFile(clean)
	} else {
		sha := e.sealedTo
		if e.cfg.Mode == "commit" {
			sha = e.sealedCommit
		}
		data, err = e.runGit(ctx, MaxFileSize, "show", sha+":"+clean)
	}
	if err != nil {
		return nil, err
	}
	lines := splitLines(data)
	if start < 1 || end < start || end > len(lines) {
		return nil, fmt.Errorf("invalid line range [%d,%d] for %q: file has %d lines", start, end, p, len(lines))
	}
	return lines[start-1 : end], nil
}

func (e *engine) loadWorkspace(ctx context.Context) ([]FileDiff, []ExcludedFile, error) {
	base, err := e.workspaceBase(ctx)
	if err != nil {
		return nil, nil, err
	}
	e.sealedBase = base
	out, err := e.runGit(ctx, maxGitOutput, e.diffArgs(base, "")...)
	if err != nil {
		return nil, nil, err
	}
	files, err := parseUnifiedDiff(out)
	if err != nil {
		return nil, nil, err
	}
	untracked, excluded, err := e.untrackedFiles(ctx)
	if err != nil {
		return nil, nil, err
	}
	files = append(files, untracked...)
	for i := range files {
		if err := fillDiskContent(e, &files[i]); err != nil {
			return nil, nil, err
		}
	}
	return files, excluded, nil
}

// workspaceBase seal HEAD; repo unborn (chưa có commit) thì dùng SHA cây
// rỗng làm base.
func (e *engine) workspaceBase(ctx context.Context) (string, error) {
	if sha, err := e.sealRef(ctx, "HEAD"); err == nil {
		return sha, nil
	}
	return e.emptyTree(ctx)
}

func (e *engine) loadCommit(ctx context.Context) ([]FileDiff, error) {
	sha, err := e.sealRef(ctx, e.cfg.Commit)
	if err != nil {
		return nil, err
	}
	e.sealedCommit = sha
	if e.firstParent, err = e.firstParentOf(ctx, sha); err != nil {
		return nil, err
	}
	out, err := e.runGit(ctx, maxGitOutput, e.showArgs(sha)...)
	if err != nil {
		return nil, err
	}
	files, err := parseUnifiedDiff(out)
	if err != nil {
		return nil, err
	}
	if err := fillGitContent(ctx, e, files, sha); err != nil {
		return nil, err
	}
	return files, nil
}

func (e *engine) loadRange(ctx context.Context) ([]FileDiff, error) {
	to := e.cfg.To
	if to == "" {
		to = "HEAD"
	}
	fromSha, err := e.sealRef(ctx, e.cfg.From)
	if err != nil {
		return nil, err
	}
	toSha, err := e.sealRef(ctx, to)
	if err != nil {
		return nil, err
	}
	base, err := e.mergeBase(ctx, fromSha, toSha)
	if err != nil {
		return nil, err
	}
	e.sealedBase, e.sealedTo = base, toSha
	out, err := e.runGit(ctx, maxGitOutput, e.diffArgs(base, toSha)...)
	if err != nil {
		return nil, err
	}
	files, err := parseUnifiedDiff(out)
	if err != nil {
		return nil, err
	}
	if err := fillGitContent(ctx, e, files, toSha); err != nil {
		return nil, err
	}
	return files, nil
}

// mergeBase trả về merge-base của hai SHA đã seal; hai nhánh không có
// tổ tiên chung là lỗi cứng.
func (e *engine) mergeBase(ctx context.Context, from, to string) (string, error) {
	out, err := e.runGit(ctx, maxRefOutputLimit, "merge-base", "--end-of-options", from, to)
	if err != nil {
		// exit 1 với stdout rỗng là "không có merge-base", không phải lỗi git.
		if gitExitCode(err) == 1 && len(bytes.TrimSpace(out)) == 0 {
			return "", errors.New("no merge base")
		}
		return "", err
	}
	base := strings.TrimSpace(string(out))
	if base == "" {
		return "", errors.New("no merge base")
	}
	return base, nil
}

// diffArgs dựng bộ cờ diff cứng hoá (chống diff driver ngoài, textconv,
// khoá index). to rỗng thì diff base với working tree, ngược lại diff
// giữa hai revision.
func (e *engine) diffArgs(base, to string) []string {
	args := []string{
		"diff", "--no-ext-diff", "--no-textconv", "--find-renames",
		"--src-prefix=a/", "--dst-prefix=b/", "--no-color",
		"-U" + strconv.Itoa(e.cfg.DiffContext),
		"--end-of-options", base,
	}
	if to != "" {
		args = append(args, to)
	}
	return append(args, "--")
}

// showArgs dựng lệnh show cho commit mode. --diff-merges=first-parent là
// bắt buộc: show mặc định trên merge commit phát combined diff (@@@) mà
// parser không được phép thấy.
func (e *engine) showArgs(sha string) []string {
	return []string{
		"show", "--diff-merges=first-parent", "--no-ext-diff", "--no-textconv",
		"--find-renames", "--src-prefix=a/", "--dst-prefix=b/", "--no-color",
		"-U" + strconv.Itoa(e.cfg.DiffContext),
		"--end-of-options", sha,
	}
}

// untrackedFiles list file untracked (đã respects .gitignore) và dựng
// FileDiff giả lập: một hunk thêm toàn bộ file. File symlink thoát ra
// ngoài gốc repo bị bỏ qua và ghi vào Excluded với lý do "unreadable
// path"; file binary (NUL trong 8000 byte đầu) hoặc quá lớn chỉ được
// đánh dấu Binary.
func (e *engine) untrackedFiles(ctx context.Context) ([]FileDiff, []ExcludedFile, error) {
	out, err := e.runGit(ctx, maxGitOutput, "ls-files", "-z", "--others", "--exclude-standard")
	if err != nil {
		return nil, nil, err
	}
	var files []FileDiff
	var excluded []ExcludedFile
	for p := range strings.SplitSeq(string(out), "\x00") {
		if p == "" {
			continue
		}
		fd, err := e.synthUntracked(p)
		if err != nil {
			if _, ok := errors.AsType[*containmentError](err); ok {
				excluded = append(excluded, ExcludedFile{Path: p, Reason: "unreadable path"})
				continue
			}
			return nil, nil, err
		}
		files = append(files, fd)
	}
	return files, excluded, nil
}

func (e *engine) synthUntracked(p string) (FileDiff, error) {
	clean, err := cleanRelPath(p)
	if err != nil {
		return FileDiff{}, err
	}
	full := filepath.Join(e.root, filepath.FromSlash(clean))
	if _, err := os.Lstat(full); err != nil {
		// file biến mất giữa ls-files và stat: không còn nằm trong workspace.
		return FileDiff{Path: p, Status: "added"}, nil
	}
	abs, err := filepath.EvalSymlinks(full)
	if err != nil {
		return FileDiff{}, &containmentError{path: p}
	}
	abs = filepath.Clean(abs)
	if abs != e.rootAbs && !strings.HasPrefix(abs, e.rootAbs+string(os.PathSeparator)) {
		return FileDiff{}, &containmentError{path: p}
	}
	info, err := os.Stat(abs)
	if err != nil {
		return FileDiff{}, fmt.Errorf("read untracked file %q: %w", p, err)
	}
	if info.Size() > MaxFileSize {
		return FileDiff{Path: p, Status: "added", Binary: true}, nil
	}
	// #nosec G304 -- abs là path đã qua kiểm chứng containment (resolveUnderRoot).
	data, err := os.ReadFile(abs)
	if err != nil {
		return FileDiff{}, fmt.Errorf("read untracked file %q: %w", p, err)
	}
	if i := bytes.IndexByte(data[:min(len(data), untrackedPeek)], 0); i >= 0 {
		return FileDiff{Path: p, Status: "added", Binary: true}, nil
	}
	lines := splitLines(data)
	hunk := Hunk{OldStart: 0, OldCount: 0, NewStart: 1, NewCount: len(lines)}
	for _, ln := range lines {
		hunk.Lines = append(hunk.Lines, Line{Kind: '+', Text: ln})
	}
	return FileDiff{Path: p, Status: "added", Hunks: []Hunk{hunk}, NewContent: lines}, nil
}

// fillDiskContent đọc nội dung mới của file từ đĩa cho workspace mode;
// file binary/deleted bỏ qua.
func fillDiskContent(e *engine, fd *FileDiff) error {
	if fd.Binary || fd.Status == "deleted" || fd.NewContent != nil {
		return nil
	}
	data, err := e.readDiskFile(fd.Path)
	if err != nil {
		return err
	}
	fd.NewContent = splitLines(data)
	return nil
}

// fillGitContent đọc nội dung mới của file từ object store qua "git show
// <sha>:<path>" cho commit/range mode; file binary/deleted bỏ qua.
func fillGitContent(ctx context.Context, e *engine, files []FileDiff, sha string) error {
	for i := range files {
		fd := &files[i]
		if fd.Binary || fd.Status == "deleted" || fd.NewContent != nil {
			continue
		}
		out, err := e.runGit(ctx, MaxFileSize, "show", sha+":"+fd.Path)
		if err != nil {
			return err
		}
		fd.NewContent = splitLines(out)
	}
	return nil
}

// cleanRelPath chuẩn hoá path do caller (lớp agent/LLM) cung cấp: phải là
// đường dẫn tương đối dạng slash, không rỗng, không tuyệt đối, không
// chứa đoạn "..", kể cả dạng "a/../b" vốn sẽ clean về path hợp lệ.
func cleanRelPath(p string) (string, error) {
	if p == "" {
		return "", errors.New("empty path")
	}
	if strings.HasPrefix(p, "/") {
		return "", fmt.Errorf("absolute path %q", p)
	}
	if slices.Contains(strings.Split(p, "/"), "..") {
		return "", fmt.Errorf("path %q escapes repository", p)
	}
	c := path.Clean(p)
	if c == "." || c == ".." || strings.HasPrefix(c, "../") {
		return "", fmt.Errorf("path %q escapes repository", p)
	}
	return c, nil
}

// resolveUnderRoot giải quyết filepath.Join(root, clean) qua EvalSymlinks
// và xác nhận kết quả vẫn nằm dưới rootAbs. Đường dẫn chưa tồn tại trả
// lỗi của Lstat để caller tự báo lỗi đọc thông thường; symlink thoát ra
// ngoài gốc trả containmentError.
func (e *engine) resolveUnderRoot(clean string) (string, error) {
	full := filepath.Join(e.root, filepath.FromSlash(clean))
	if _, err := os.Lstat(full); err != nil {
		return "", fmt.Errorf("stat %s: %w", clean, err)
	}
	abs, err := filepath.EvalSymlinks(full)
	if err != nil {
		return "", &containmentError{path: clean}
	}
	abs = filepath.Clean(abs)
	if abs != e.rootAbs && !strings.HasPrefix(abs, e.rootAbs+string(os.PathSeparator)) {
		return "", &containmentError{path: clean}
	}
	return abs, nil
}

// readDiskFile đọc file trong workspace sau khi đã kiểm chứng path nằm
// dưới thư mục gốc (qua symlink-aware containment); chặn cả file vượt
// ngưỡng dung lượng.
func (e *engine) readDiskFile(clean string) ([]byte, error) {
	abs, err := e.resolveUnderRoot(clean)
	if err != nil {
		if _, ok := errors.AsType[*containmentError](err); ok {
			return nil, err
		}
		return nil, fmt.Errorf("read %q: %w", clean, err)
	}
	info, err := os.Stat(abs)
	if err != nil {
		return nil, fmt.Errorf("read %q: %w", clean, err)
	}
	if info.Size() > MaxFileSize {
		return nil, fmt.Errorf("file %q exceeds %d bytes", clean, MaxFileSize)
	}
	// #nosec G304 -- abs là path đã qua kiểm chứng containment (resolveUnderRoot).
	data, err := os.ReadFile(abs)
	if err != nil {
		return nil, fmt.Errorf("read %q: %w", clean, err)
	}
	return data, nil
}
