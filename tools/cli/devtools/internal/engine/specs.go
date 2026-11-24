package engine

import (
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"

	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/route"
)

// spec là một lần gọi tool đã build đủ argv; file list nối vào cuối argv lúc
// spawn (đường dẫn tương đối với dir của run).
type spec struct {
	class   string
	tool    string // tên trong manifest, làm key phân loại status
	mode    Mode
	args    []string
	files   []string // absolute; chuyển sang relative-with-dir lúc spawn
	dir     string   // cwd của run (absolute)
	toolCfg manifest.Tool
	// dotSlash: token file mang tiền tố `./` (golangci-lint yêu cầu).
	dotSlash bool
	// listOutput: tool check kiểu gofmt -l / shfmt -l luôn exit 0 — stdout
	// non-empty mới là files-failed.
	listOutput bool
	// formatter: failure được phân loại StatusFormatterFailed thay vì
	// StatusFilesFailed để consumer phân biệt (policy agent-hooks: formatter
	// lỗi chỉ report).
	formatter bool
	// synthetic: run không spawn, trả thẳng kết quả cố định.
	synthetic *Run
}

// bareSQLMessage khớp thông điệp chặn của agent-hooks trước khi delegate.
const bareSQLMessage = "SQL files must declare a dialect in the filename as " +
	"name.<dialect>.sql (a sqlfluff dialect, e.g. postgres, sqlite)"

// buildSpecs trả spec theo phase, mỗi phần tử ngoài cùng là một class để
// executor chạy song song giữa các class mà giữ thứ tự kết quả ổn định.
func buildSpecs(m *manifest.Manifest, mode Mode, root string, groups []route.Group) ([][]spec, [][]spec, error) {
	var formatClasses, lintClasses [][]spec
	for _, g := range groups {
		class := m.ByName(g.Class)
		if class == nil {
			return nil, nil, fmt.Errorf("route returned unknown class %q", g.Class)
		}
		formatSpecs, err := formatSpecsFor(m, mode, root, class, g)
		if err != nil {
			return nil, nil, err
		}
		if len(formatSpecs) > 0 {
			formatClasses = append(formatClasses, formatSpecs)
		}
		lintSpecs, err := lintSpecsFor(m, mode, root, class, g)
		if err != nil {
			return nil, nil, err
		}
		if len(lintSpecs) > 0 {
			lintClasses = append(lintClasses, lintSpecs)
		}
	}
	return formatClasses, lintClasses, nil
}

// formatSpecsFor dựng spec formatter cho group; nil class.Format, mode
// lint-check (đọc-only tuyệt đối) hoặc mode check mà tool không có argv check
// thì không có gì.
func formatSpecsFor(m *manifest.Manifest, mode Mode, root string, class *manifest.Class, g route.Group) ([]spec, error) {
	if class.Format == nil || mode == ModeLintCheck || (mode == ModeFormatCheck && class.Format.Check == nil) {
		return nil, nil
	}
	cfg, err := m.ToolSpec(class.Format.Tool)
	if err != nil {
		return nil, err
	}
	args := class.Format.Check
	if mode != ModeFormatCheck {
		args = class.Format.Write
	}

	if class.DialectSuffixRegex != "" {
		// Mỗi dialect một run; file thiếu dialect bị bỏ qua ở phase format —
		// cùng hành vi lefthook (job sqlfluff chỉ match file có suffix).
		dialects := sortedKeys(g.ByDialect)
		out := make([]spec, 0, len(dialects))
		for _, dialect := range dialects {
			fullArgs := append(append([]string{}, args...), class.Format.DialectArg, dialect)
			out = append(out, spec{
				class: class.Name, tool: class.Format.Tool, mode: mode,
				args: fullArgs, files: g.ByDialect[dialect], dir: root,
				toolCfg: cfg, formatter: true,
			})
		}
		return out, nil
	}

	if len(g.Files) == 0 {
		return nil, nil
	}
	out := []spec{{
		class: class.Name, tool: class.Format.Tool, mode: mode,
		args: args, files: g.Files, dir: root,
		toolCfg: cfg, formatter: true,
		listOutput: class.Format.Tool == "gofmt" || class.Format.Tool == "shfmt",
	}}
	if class.Format.Tool == "rustfmt" {
		applyRustEdition(root, &out[0])
	}
	return out, nil
}

// lintSpecsFor dựng spec linter cho group; mode format thuần không có phase
// lint.
func lintSpecsFor(m *manifest.Manifest, mode Mode, root string, class *manifest.Class, g route.Group) ([]spec, error) {
	if mode == ModeFormatWrite || mode == ModeFormatCheck || len(class.Lint) == 0 {
		return nil, nil
	}
	var out []spec
	for _, capability := range class.Lint {
		cfg, err := m.ToolSpec(capability.Tool)
		if err != nil {
			return nil, err
		}
		args := capability.Check
		if mode == ModeLintFix {
			args = capability.Fix
		} else if args == nil {
			// Check-only gate: manifest thiếu argv check là lỗ hổng im lặng
			// (tool biến mất khỏi gate) — lỗi thay vì chạy argv rỗng.
			return nil, fmt.Errorf("class %q: tool %q declares no check args", class.Name, capability.Tool)
		}

		switch {
		case class.DialectSuffixRegex != "":
			out = append(out, dialectLintSpecs(class, capability, cfg, args, mode, root, g)...)
		case class.LintScope != nil && class.LintScope.Marker == "go.mod":
			out = append(out, golangciSpecs(class.Name, capability.Tool, cfg, args, mode, root, g.Files)...)
		case class.LintScope != nil && class.LintScope.Marker == "Cargo.toml":
			specs, err := cargoSpecs(class.Name, capability.Tool, cfg, args, mode, root, g.Files)
			if err != nil {
				return nil, err
			}
			out = append(out, specs...)
		default:
			if len(g.Files) == 0 {
				continue
			}
			out = append(out, spec{
				class: class.Name, tool: capability.Tool, mode: mode,
				args: args, files: g.Files, dir: root,
				toolCfg: cfg,
			})
		}
	}
	return out, nil
}

// dialectLintSpecs: sqlfluff lint mỗi dialect một run; file thiếu dialect bị
// chặn bằng synthetic run thay vì fallback dialect mặc định.
func dialectLintSpecs(class *manifest.Class, capability manifest.Capability, cfg manifest.Tool, args []string, mode Mode, root string, g route.Group) []spec {
	var out []spec
	for _, file := range g.BareDialect {
		out = append(out, spec{
			class: class.Name, tool: capability.Tool, mode: mode, dir: root,
			synthetic: &Run{
				Class: class.Name, Tool: capability.Tool, Mode: mode,
				Status: StatusFilesFailed, Files: []string{rel(root, file)},
				Output: bareSQLMessage + ":\n" + rel(root, file),
			},
		})
	}
	dialects := sortedKeys(g.ByDialect)
	for _, dialect := range dialects {
		fullArgs := append(append([]string{}, args...), capability.DialectArg, dialect)
		out = append(out, spec{
			class: class.Name, tool: capability.Tool,
			args: fullArgs, files: g.ByDialect[dialect], dir: root,
			toolCfg: cfg,
		})
	}
	return out
}

// golangciSpecs nhóm file theo module root (go.mod gần nhất, fallback root —
// cùng fallback của agent-hooks) và trả tối đa hai spec mỗi module với cwd =
// module root để golangci resolve config đúng. File ở package con truyền
// bằng pattern thư mục (một invocation nhận được nhiều pattern), file ngay
// gốc module truyền bằng named file — go/build từ chối trộn named file với
// package pattern trong một invocation, nên hai dạng phải tách run.
func golangciSpecs(class, tool string, cfg manifest.Tool, args []string, mode Mode, root string, files []string) []spec {
	byModule := make(map[string][]string)
	var moduleOrder []string
	for _, file := range files {
		dir := nearestDirWith(file, "go.mod", root)
		if dir == "" {
			dir = root
		}
		if _, ok := byModule[dir]; !ok {
			moduleOrder = append(moduleOrder, dir)
		}
		byModule[dir] = append(byModule[dir], file)
	}
	sort.Strings(moduleOrder)
	var out []spec
	for _, module := range moduleOrder {
		var dirArgs, rootFiles []string
		seenDirs := make(map[string]bool)
		for _, file := range byModule[module] {
			relDir := filepath.ToSlash(filepath.Dir(rel(module, file)))
			if relDir == "." {
				rootFiles = append(rootFiles, file)
				continue
			}
			if !seenDirs[relDir] {
				seenDirs[relDir] = true
				dirArgs = append(dirArgs, "./"+relDir)
			}
		}
		sort.Strings(dirArgs)
		if len(rootFiles) > 0 {
			out = append(out, spec{
				class: class, tool: tool, mode: mode,
				args: args, files: rootFiles, dir: module,
				toolCfg: cfg, dotSlash: true,
			})
		}
		if len(dirArgs) > 0 {
			out = append(out, spec{
				class: class, tool: tool, mode: mode,
				args: append(append([]string{}, args...), dirArgs...), dir: module,
				toolCfg: cfg,
			})
		}
	}
	return out
}

// cargoSpecs nhóm file theo crate root (Cargo.toml gần nhất) và trả một spec
// mỗi crate: clippy không có chế độ per-file nên chạy cả crate, cwd = crate
// root. Thiếu marker là lỗi tool (không đoán vị trí crate).
func cargoSpecs(class, tool string, cfg manifest.Tool, args []string, mode Mode, root string, files []string) ([]spec, error) {
	byCrate := make(map[string][]string)
	var crateOrder []string
	for _, file := range files {
		dir := nearestDirWith(file, "Cargo.toml", root)
		if dir == "" {
			return nil, fmt.Errorf("class %q: no Cargo.toml found above %s", class, file)
		}
		if _, ok := byCrate[dir]; !ok {
			crateOrder = append(crateOrder, dir)
		}
		byCrate[dir] = append(byCrate[dir], file)
	}
	sort.Strings(crateOrder)
	out := make([]spec, 0, len(crateOrder))
	for _, crate := range crateOrder {
		out = append(out, spec{
			class: class, tool: tool, mode: mode,
			args: args, files: byCrate[crate], dir: crate,
			toolCfg: cfg,
		})
	}
	return out, nil
}

// applyRustEdition đọc edition từ Cargo.toml gần nhất và thêm
// `--edition <ed>` vào đầu args (rustfmt không tự đọc edition của crate);
// đọc/thiếu marker được bỏ qua vì rustfmt vẫn chạy đúng mặc định.
func applyRustEdition(root string, s *spec) {
	crate := nearestDirWith(s.files[0], "Cargo.toml", root)
	if crate == "" {
		return
	}
	data, err := os.ReadFile(filepath.Join(crate, "Cargo.toml"))
	if err != nil {
		return
	}
	re := regexp.MustCompile(`(?m)^\s*edition\s*=\s*"([^"]+)"`)
	if mm := re.FindSubmatch(data); mm != nil {
		s.args = append([]string{"--edition", string(mm[1])}, s.args...)
	}
}

// nearestDirWith tìm thư mục gần nhất (đi từ file lên) chứa marker, chặn tại
// workspace root; trả "" khi không có.
func nearestDirWith(file, marker, root string) string {
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return ""
	}
	absFile, err := filepath.Abs(file)
	if err != nil {
		return ""
	}
	dir := filepath.Dir(absFile)
	for {
		if info, err := os.Stat(filepath.Join(dir, marker)); err == nil && !info.IsDir() {
			return dir
		}
		if dir == absRoot || dir == filepath.Dir(dir) {
			return ""
		}
		dir = filepath.Dir(dir)
	}
}

func sortedKeys(m map[string][]string) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func rel(from, to string) string {
	r, err := filepath.Rel(from, to)
	if err != nil {
		return filepath.Base(to)
	}
	return filepath.ToSlash(r)
}
