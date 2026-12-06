// Package projectsmap quét trực tiếp các project.json của workspace và render
// bản đồ một dòng mỗi project thay vì chạy `nx graph` — nguồn sự thật về
// project là project.json, không phải Nx.
//
// Quy tắc walk được đối chiếu 1:1 với tools/plugins/commitlint/nx-scopes
// (bản thân nó có test bám theo `nx show projects`): đi qua cả dot-directory
// (.agents, .github, .opengrep có project thật), bỏ đúng
// node_modules/dist/out-tsc/coverage/.git/.nx theo tên; thư mục chứa
// project.json được emit và không đi sâu hơn, ngoại trừ workspace root luôn
// đi xuống (root project song tồn với mọi project con; project không được
// lồng nhau).
package projectsmap

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"math"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// ignoredDirs là thư mục bị bỏ qua khi walk, theo đúng bộ nx-scopes dùng.
var ignoredDirs = map[string]bool{
	"node_modules": true,
	"dist":         true,
	"out-tsc":      true,
	"coverage":     true,
	".git":         true,
	".nx":          true,
}

// manifestFile là tên file khai báo project Nx.
const manifestFile = "project.json"

// projectManifest là subset project.json mà map cần.
type projectManifest struct {
	Name     string `json:"name"`
	Metadata struct {
		Description string `json:"description"`
	} `json:"metadata"`
}

// Scan đi từ workspaceRoot, trả về các cặp (name, root, description) theo
// thứ tự walk. Lỗi đọc directory hoặc parse manifest được trả về kèm path.
func Scan(workspaceRoot string) ([]Project, error) {
	var projects []Project
	type frame struct {
		dir  string
		root bool
	}
	// FIFO để thứ tự walk theo chiều rộng, ổn định theo tên thư mục.
	queue := []frame{{dir: workspaceRoot, root: true}}

	for len(queue) > 0 {
		current := queue[0]
		queue = queue[1:]

		manifestPath := filepath.Join(current.dir, manifestFile)
		if manifest, err := readManifest(manifestPath); err == nil {
			projects = append(projects, Project{
				Name:        manifestName(manifest, current.dir),
				Root:        displayRoot(workspaceRoot, current.dir),
				Description: manifest.Metadata.Description,
			})
			// Project không lồng nhau: chỉ root được đi tiếp xuống.
			if !current.root {
				continue
			}
		} else if !errors.Is(err, fs.ErrNotExist) {
			return nil, fmt.Errorf("%s: %w", manifestPath, err)
		}

		entries, err := os.ReadDir(current.dir)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", current.dir, err)
		}
		for _, entry := range entries {
			if !entry.IsDir() || ignoredDirs[entry.Name()] {
				continue
			}
			queue = append(queue, frame{dir: filepath.Join(current.dir, entry.Name())})
		}
	}

	return projects, nil
}

// Project là một dòng của bản đồ.
type Project struct {
	Name        string
	Root        string
	Description string
}

// RenderLines xuất một dòng mỗi project: `name (root): description`, giữ
// nguyên thứ tự đầu vào — thứ tự output là hợp đồng của SortByFirstCommit.
// Description rỗng cho dòng kết thúc ở dấu hai chấm.
func RenderLines(projects []Project) []string {
	lines := make([]string, 0, len(projects))
	for _, project := range projects {
		if project.Description == "" {
			lines = append(lines, fmt.Sprintf("%s (%s):", project.Name, project.Root))
			continue
		}
		lines = append(lines, fmt.Sprintf("%s (%s): %s", project.Name, project.Root, project.Description))
	}
	return lines
}

// uncommittedDate đẩy project chưa có date (chưa commit, hoặc lịch sử không
// đọc được) xuống sau mọi project đã có commit.
const uncommittedDate = math.MaxInt64

// SortByFirstCommit đặt root project (Root ".") lên đầu, rồi các project còn
// lại theo ngày commit đầu tiên tăng dần (dates: project root -> giây unix
// author time; entry thiếu xem như chưa commit), hoà nhau sort theo Name để
// output tất định. Mục tiêu là ổn định tiền tố output cho prompt cache:
// project mới có ngày commit muộn nhất nên được append vào cuối thay vì chèn
// vào giữa làm mất cache toàn bộ phần sau.
func SortByFirstCommit(projects []Project, dates map[string]int64) {
	firstDate := func(p Project) int64 {
		if d, ok := dates[p.Root]; ok {
			return d
		}
		return uncommittedDate
	}
	sort.Slice(projects, func(i, j int) bool {
		a, b := projects[i], projects[j]
		if (a.Root == ".") != (b.Root == ".") {
			return a.Root == "."
		}
		if da, db := firstDate(a), firstDate(b); da != db {
			return da < db
		}
		return a.Name < b.Name
	})
}

// readManifest đọc và parse project.json.
func readManifest(path string) (projectManifest, error) {
	var manifest projectManifest
	// #nosec G304 -- path đến từ walk tự làm trên workspace root, không phải
	// input người dùng.
	text, err := os.ReadFile(path)
	if err != nil {
		return manifest, fmt.Errorf("reading manifest: %w", err)
	}
	if err := json.Unmarshal(text, &manifest); err != nil {
		return manifest, fmt.Errorf("parsing manifest: %w", err)
	}
	return manifest, nil
}

// manifestName lấy name khai báo trong project.json (strip `@scope/`), fallback
// về basename của thư mục khi name rỗng.
func manifestName(manifest projectManifest, dir string) string {
	name := manifest.Name
	if idx := strings.IndexByte(name, '/'); idx >= 0 {
		name = name[idx+1:]
	}
	if name == "" {
		name = filepath.Base(dir)
	}
	return name
}

// displayRoot trả về root của project theo dạng tương đối từ workspaceRoot,
// dùng forward slash; workspaceRoot là ".".
func displayRoot(workspaceRoot, dir string) string {
	relative, err := filepath.Rel(workspaceRoot, dir)
	if err != nil {
		return filepath.ToSlash(dir)
	}
	return filepath.ToSlash(relative)
}
