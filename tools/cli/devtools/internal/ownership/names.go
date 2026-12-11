// ProjectName đọc tên Nx project khai báo tại project root theo quy ước đặt
// tên của plugin commitlint nx-scopes, để scope commit và project được nói
// bằng cùng một bộ tên.

package ownership

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

// projectManifestContent là phần khai báo tên của project.json cần đọc.
type projectManifestContent struct {
	Name string
}

// ProjectName trả tên Nx project khai báo tại root (đường dẫn relative slash,
// "." cho root workspace); root không có manifest hoặc không khai báo name
// fallback về basename — với root "." là basename của workspaceRoot. Mirror
// readProjectName của plugin nx-scopes: fallback tên thư mục và strip npm
// scope.
func ProjectName(workspaceRoot, root string) string {
	dir := workspaceRoot
	if root != "." {
		dir = filepath.Join(workspaceRoot, filepath.FromSlash(root))
	}
	manifestPath := filepath.Join(dir, projectManifest)
	// #nosec G304 -- Why: đường dẫn ghép từ workspace root + project root do
	// ownership.Attribute tính từ git ls-files, không nhận đầu vào ngoài của
	// devtools. Safety: chỉ đọc file khai báo project.json đã biết định dạng.
	// Scope: một dòng đọc duy nhất của hàm.
	raw, err := os.ReadFile(manifestPath)
	if err == nil {
		var manifest projectManifestContent
		if jsonErr := json.Unmarshal(raw, &manifest); jsonErr == nil && manifest.Name != "" {
			return stripNpmScope(manifest.Name)
		}
	}
	return stripNpmScope(filepath.Base(dir))
}

// HasManifest trả true khi root khai báo project.json trên working tree.
// Diff liệt kê cả path cũ của rename/xoá nên Attribute tổng hợp được root
// không còn manifest; root không định danh được phải bị loại trước khi đặt
// tên project.
func HasManifest(workspaceRoot, root string) bool {
	dir := workspaceRoot
	if root != "." {
		dir = filepath.Join(workspaceRoot, filepath.FromSlash(root))
	}
	_, err := os.Stat(filepath.Join(dir, projectManifest))
	return err == nil
}

// stripNpmScope bỏ tiền tố scope của tên package npm-scoped, ví dụ
// `@workspace/foo` thành `foo`.
func stripNpmScope(name string) string {
	if strings.HasPrefix(name, "@") {
		_, after, found := strings.Cut(name, "/")
		if found {
			return after
		}
	}
	return name
}
