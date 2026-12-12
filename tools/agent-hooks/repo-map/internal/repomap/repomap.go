// Package repomap dựng cây thư mục của workspace kèm description của Nx
// project tại thư mục chứa project.json, thay cho bản đồ phẳng một dòng mỗi
// project. Nguồn sự thật về project vẫn là project.json, không phải Nx.
//
// Quy tắc walk kế thừa bản đồ phẳng, đối chiếu với
// tools/plugins/commitlint/nx-scopes (bộ bỏ theo tên) rồi mở rộng thêm hai
// mirror agent: đi qua cả dot-directory (.agents, .github, .opengrep có
// project thật), bỏ đúng node_modules/dist/out-tsc/coverage/.git/.nx cùng
// .claude/.opencode; thư mục chứa project.json là project và không đi sâu
// hơn, ngoại trừ workspace root luôn đi xuống (root project song tồn với mọi
// project con; project không được lồng nhau). Chỉ thư mục được đưa vào cây —
// file là việc của Glob/Grep.
//
// Thứ tự output tất định: os.ReadDir đã sort theo tên; cây alphabet làm
// project mới chèn vào giữa (không còn tính chất append-cuối của bản đồ phẳng
// theo ngày commit đầu tiên) — đánh đổi đọc tự nhiên lấy prompt cache.
package repomap

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// ignoredDirs là thư mục bị bỏ qua khi walk: bộ nx-scopes dùng cộng hai
// mirror agent do `devtools install` sinh (.claude, .opencode) — nội dung
// sinh tự động không thuộc bản đồ, nguồn sự thật .agents vẫn được đi qua.
var ignoredDirs = map[string]bool{
	"node_modules": true,
	"dist":         true,
	"out-tsc":      true,
	"coverage":     true,
	".git":         true,
	".nx":          true,
	".claude":      true,
	".opencode":    true,
}

// manifestFile là tên file khai báo project Nx.
const manifestFile = "project.json"

// descriptionLimit chặn description của từng project để tổng output nằm
// trong ngân sách stdout mà harness đưa vào context trước khi rơi vào chế độ
// persist-thành-file kèm preview (khi đó bản đồ không bao giờ tới được agent).
// Description đầy đủ vẫn nằm trong project.json của project.
const descriptionLimit = 64

// Dir là một node của cây: thư mục relative từ workspaceRoot (".": root) và
// description rỗng nếu không phải thư mục project.
type Dir struct {
	Rel         string
	Description string
	Children    []*Dir
}

// Scan đi từ workspaceRoot, trả về cây thư mục theo quy tắc walk. Lỗi đọc
// directory hoặc parse manifest được trả về kèm path.
func Scan(workspaceRoot string) (*Dir, error) {
	return walkDir(workspaceRoot, true)
}

func walkDir(dir string, isRoot bool) (*Dir, error) {
	node := &Dir{Rel: "."}
	if !isRoot {
		node.Rel = filepath.Base(dir)
	}

	manifestPath := filepath.Join(dir, manifestFile)
	manifest, err := readManifest(manifestPath)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, fmt.Errorf("%s: %w", manifestPath, err)
	}
	if manifest != nil {
		node.Description = manifest.Metadata.Description
		// Project không lồng nhau: thư mục có manifest (khác root) dừng tại đây.
		if !isRoot {
			return node, nil
		}
		// Root luôn đi tiếp xuống dù có manifest để project con song tồn tại.
	}

	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("%s: %w", dir, err)
	}
	for _, entry := range entries {
		if !entry.IsDir() || ignoredDirs[entry.Name()] {
			continue
		}
		child, err := walkDir(filepath.Join(dir, entry.Name()), false)
		if err != nil {
			return nil, err
		}
		node.Children = append(node.Children, child)
	}
	return node, nil
}

// RenderLines xuất cây thành bullet list markdown, mỗi project có description
// đính kèm sau dấu hai chấm. os.ReadDir trả về entries đã sort nên thứ tự
// render là alphabet ở mọi mức.
func RenderLines(root *Dir) []string {
	lines := make([]string, 0)
	var walk func(node *Dir, depth int)
	walk = func(node *Dir, depth int) {
		name := node.Rel
		if name == "." {
			name = "./"
		} else {
			name += "/"
		}
		line := strings.Repeat("  ", depth) + "- " + name
		if node.Description != "" {
			line += ": " + truncate(node.Description)
		}
		lines = append(lines, line)
		for _, child := range node.Children {
			walk(child, depth+1)
		}
	}
	walk(root, 0)
	return lines
}

// truncate cắt description vượt descriptionLimit bằng dấu "..." ASCII ở
// đuôi; ToValidUTF8 bỏ rune bị xé đôi khi cắt rơi vào giữa ký tự đa byte.
func truncate(description string) string {
	if len(description) <= descriptionLimit {
		return description
	}
	return strings.ToValidUTF8(description[:descriptionLimit-3], "") + "..."
}

// readManifest đọc và parse project.json; không tồn tại trả về nil manifest
// với error fs.ErrNotExist nguyên vẹn cho caller phân nhánh.
func readManifest(path string) (*projectManifest, error) {
	// #nosec G304 -- path đến từ walk tự làm trên workspace root, không phải
	// input người dùng.
	text, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("reading manifest: %w", err)
	}
	var manifest projectManifest
	if err := json.Unmarshal(text, &manifest); err != nil {
		return nil, fmt.Errorf("parsing manifest: %w", err)
	}
	return &manifest, nil
}

// projectManifest là subset project.json mà cây cần.
type projectManifest struct {
	Metadata struct {
		Description string `json:"description"`
	} `json:"metadata"`
}
