package toolchain

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// ToolStatus là trạng thái cài một tool: Installed=false kèm Problem mô tả
// lý do (không cài, version lệch, binary hỏng, symlink vắng/méo).
type ToolStatus struct {
	Name      string  `json:"name"`
	Version   string  `json:"version"`
	Installed bool    `json:"installed"`
	Problem   *string `json:"problem"`
}

// Check verify một tool: binary tồn tại, metadata khớp manifest, binary report
// đúng version, và symlink tại `.toolchains/<name>` trỏ đúng đích — engine
// spawn qua symlink nên link vắng/méo thì spawn vẫn ENOENT.
func Check(m *manifest.Manifest, dirs Dirs, name string) ToolStatus {
	tool, ok := m.Tools[name]
	if !ok || !tool.Installable() {
		problem := "not installable"
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}
	hostPath, err := binaryPath(m, dirs, name)
	if err != nil {
		problem := err.Error()
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}
	linkPath := filepath.Join(dirs.BinDir, name)

	if info, err := os.Lstat(hostPath); err != nil || !info.Mode().IsRegular() {
		problem := "not installed"
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}
	if problem := checkMetadata(hostPath, tool); problem != nil {
		return ToolStatus{Name: name, Version: tool.Version, Problem: problem}
	}
	if err := verifyVersion(hostPath, tool); err != nil {
		problem := err.Error()
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}

	if info, err := os.Lstat(linkPath); err != nil || info.Mode()&os.ModeSymlink == 0 {
		problem := "symlink missing"
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}
	target, err := os.Readlink(linkPath)
	if err != nil {
		problem := err.Error()
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}
	if target != hostPath {
		if _, statErr := os.Lstat(target); statErr != nil {
			problem := "symlink dangling"
			return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
		}
		problem := "symlink mismatch"
		return ToolStatus{Name: name, Version: tool.Version, Problem: &problem}
	}
	return ToolStatus{Name: name, Version: tool.Version, Installed: true}
}

// CheckAll chạy Check cho mọi tool installable (theo thứ tự manifest đã sort).
func CheckAll(m *manifest.Manifest, dirs Dirs, names []string) ([]ToolStatus, error) {
	selected, err := SelectTools(m, names)
	if err != nil {
		return nil, err
	}
	out := make([]ToolStatus, 0, len(selected))
	for _, name := range selected {
		out = append(out, Check(m, dirs, name))
	}
	return out, nil
}

// checkMetadata so metadata của binary trong cache với manifest; trả problem
// khi version lệch hoặc checksum artifact/binary lệch (tool venv không có
// checksum để so — nội dung venv thay đổi hợp lệ theo cây dependency).
func checkMetadata(binaryPath string, tool manifest.Tool) *string {
	// #nosec G304 -- Why: đường dẫn là metadata đặt cạnh binary trong cache,
	// tên file `.json` pin bởi devtools. Safety: đọc-only; lỗi đọc chỉ báo
	// trạng thái không healthy, không dùng nội dung cho thực thi. Scope: đọc
	// metadata duy nhất của package check.
	raw, err := os.ReadFile(binaryPath + ".json")
	if err != nil {
		problem := "metadata missing"
		return &problem
	}
	var metadata InstallMetadata
	if err := json.Unmarshal(raw, &metadata); err != nil {
		problem := "metadata invalid"
		return &problem
	}
	if metadata.Version != tool.Version {
		problem := fmt.Sprintf("metadata version %s != manifest version %s", metadata.Version, tool.Version)
		return &problem
	}
	if tool.IsVenv() {
		return nil
	}
	asset, ok := tool.Assets[HostKey()]
	if !ok {
		problem := "no asset for host " + HostKey()
		return &problem
	}
	if metadata.ArtifactSha256 != asset.SHA256 {
		problem := fmt.Sprintf("metadata artifact checksum %s != manifest checksum %s", metadata.ArtifactSha256, asset.SHA256)
		return &problem
	}
	if current, _ := hashFile(binaryPath); current != metadata.BinarySha256 {
		problem := fmt.Sprintf("binary checksum %s != metadata checksum %s", current, metadata.BinarySha256)
		return &problem
	}
	return nil
}

// Which trả đường dẫn tuyệt đối của binary đã cài trong cache; không fallback
// sang system PATH.
func Which(m *manifest.Manifest, dirs Dirs, name string) (string, error) {
	return binaryPath(m, dirs, name)
}

// binaryPath suy đường dẫn binary trong cache của một tool installable.
func binaryPath(m *manifest.Manifest, dirs Dirs, name string) (string, error) {
	tool, ok := m.Tools[name]
	if !ok || !tool.Installable() {
		return "", fmt.Errorf("unknown or non-installable tool %q", name)
	}
	rel := filepath.Join(name, tool.Version, hostDirKey())
	if tool.IsVenv() {
		rel = filepath.Join(rel, "venv", "bin", name)
	} else {
		rel = filepath.Join(rel, name)
	}
	return filepath.Join(dirs.CacheRoot, rel), nil
}
