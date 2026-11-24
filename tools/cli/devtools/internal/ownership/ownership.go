// Package ownership áp quy ước sở hữu file của workspace: mỗi project khai
// báo qua project.json (được git track); file không nằm trong project con nào
// thuộc về project root khi workspace root tự có project.json. Nx plugin lint
// đọc cùng quy ước qua target `lint` nhưng engine là bộ diễn giải duy nhất.
package ownership

import (
	"path/filepath"
	"slices"
	"sort"
)

// projectManifest là file khai báo project theo convention của workspace.
const projectManifest = "project.json"

// Result là kết quả phân bổ: file theo project root (relative slash, "." cho
// root), và root project có tồn tại hay không.
type Result struct {
	FilesByRoot map[string][]string
	HasRoot     bool
}

// Attribute gán mỗi file cho project root gần nhất theo đường dẫn (thư mục
// chứa project.json gần nhất phía trên file); file không thuộc project nào
// về "." khi root project tồn tại, bị bỏ khi không. files là đường dẫn
// relative-to-root dạng slash (đầu ra của git ls-files).
func Attribute(files []string) Result {
	roots := make(map[string]bool)
	for _, file := range files {
		if filepath.ToSlash(filepath.Base(file)) != projectManifest {
			continue
		}
		roots[filepath.ToSlash(filepath.Dir(file))] = true
	}

	res := Result{FilesByRoot: make(map[string][]string), HasRoot: roots["."]}
	for _, file := range files {
		root := nearestRoot(roots, filepath.ToSlash(filepath.Dir(file)))
		if root == "" {
			continue
		}
		res.FilesByRoot[root] = append(res.FilesByRoot[root], file)
	}
	for root := range res.FilesByRoot {
		files := res.FilesByRoot[root]
		sort.Strings(files)
		res.FilesByRoot[root] = files
	}
	return res
}

// nearestRoot tìm project root gần nhất phía trên dir (bao gồm chính dir);
// trả "" khi không có.
func nearestRoot(roots map[string]bool, dir string) string {
	for {
		if roots[dir] {
			return dir
		}
		if dir == "." {
			return ""
		}
		dir = filepath.ToSlash(filepath.Dir(dir))
	}
}

// Known trả danh sách project root đã sort — dùng để từ chối --project trỏ
// vào root không tồn tại thay vì no-op im lặng.
func (r Result) Known() []string {
	out := make([]string, 0, len(r.FilesByRoot))
	for root := range r.FilesByRoot {
		out = append(out, root)
	}
	if !rootsContain(out, ".") && r.HasRoot {
		out = append(out, ".")
	}
	sort.Strings(out)
	return out
}

func rootsContain(roots []string, root string) bool {
	return slices.Contains(roots, root)
}
