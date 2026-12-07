// Package lock cung cấp lock file nguyên tử cho cache dùng chung nhiều tiến
// trình devtools (nhiều working tree cùng máy chia sẻ một cache root).
package lock

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"
)

// staleAge là tuổi tối đa của lock file trước khi bị coi là stale: chủ cũ
// chết giữa chừng khi cài, người sau được quyền takeover qua rename.
const staleAge = 10 * time.Minute

// pollInterval là nhịp chờ khi lock đang bị giữ bởi tiến trình khác.
const pollInterval = 100 * time.Millisecond

// With chạy fn trong khi giữ một lock file nguyên tử (O_CREATE|O_EXCL) tại
// lockPath. Lock mồ một lần chạy chết giữa chừng được nhận là stale sau 10
// phút (mtime) và bị lấy lại qua rename (không Remove trần vì có thể xóa lock
// của chủ mới trong cửa sổ race); trong thời gian đó caller chờ poll 100ms.
// Chủ giữ lock chỉ được xóa khi file vẫn là file mình tạo (os.SameFile) để
// tránh xóa lock của chủ khác sau khi bị lấy lại.
func With[T any](lockPath string, fn func() (T, error)) (T, error) {
	var zero T
	if err := os.MkdirAll(filepath.Dir(lockPath), 0o750); err != nil {
		return zero, fmt.Errorf("create lock dir %s: %w", filepath.Dir(lockPath), err)
	}
	file, err := acquire(lockPath)
	if err != nil {
		return zero, err
	}
	value, fnErr := fn()

	// Chỉ xóa khi lock chưa bị lấy lại: so inode của file hiện tại với file
	// mình tạo. Khác inode nghĩa là chủ khác đang giữ, không đụng.
	if info, statErr := file.Stat(); statErr == nil {
		if current, lerr := os.Lstat(lockPath); lerr == nil && os.SameFile(info, current) {
			_ = os.Remove(lockPath)
		}
	}
	_ = file.Close()
	return value, fnErr
}

// acquire mở lock file nguyên tử; EEXIST thì chờ (poll 100ms) hoặc lấy lại
// lock stale (mtime trên 10 phút). Takeover qua rename sang tên duy nhất thay
// vì Remove: một Remove trần trong cửa sổ giữa Lstat già và Open mới có thể
// xóa nhầm lock vừa được chủ thứ ba tạo.
func acquire(lockPath string) (*os.File, error) {
	for {
		// #nosec G304 -- Why: lockPath ghép từ cache root + tên tool do
		// manifest pin, không phải input người dùng. Safety: O_EXCL không ghi
		// đè; nội dung file rỗng, chỉ đóng vai trò cờ. Scope: điểm tạo lock
		// nguyên tử duy nhất của package.
		file, err := os.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err == nil {
			return file, nil
		}
		if !errors.Is(err, os.ErrExist) {
			return nil, fmt.Errorf("open lock %s: %w", lockPath, err)
		}
		if info, statErr := os.Lstat(lockPath); statErr == nil && time.Since(info.ModTime()) > staleAge {
			stolen := fmt.Sprintf("%s.%d.%d.stolen", lockPath, os.Getpid(), time.Now().UnixNano())
			if err := os.Rename(lockPath, stolen); err == nil {
				_ = os.Remove(stolen)
			}
			continue
		}
		time.Sleep(pollInterval)
	}
}
