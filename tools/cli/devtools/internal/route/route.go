// Package route phân loại file vào class theo manifest. Match case-sensitive
// (khác lefthook glob của lefthook match không phân biệt hoa/thường, gây nghệ
// exclude `dockerfile*.ts`); class dùng FileGlobs xét trước class dùng
// Extensions, mỗi file thuộc đúng một class.
package route

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strings"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// Group là kết quả routing cho một class: file được nhóm theo dialect khi
// class khai báo dialectSuffixRegex.
type Group struct {
	Class string
	// ByDialect: dialect → file paths; chỉ dùng cho class có dialect rule.
	ByDialect map[string][]string
	// BareDialect: file khớp class nhưng không khai báo dialect — bị chặn ở
	// mode lint, bỏ qua ở mode format.
	BareDialect []string
	// Files: file list khi class không có dialect rule.
	Files []string
}

// classMatcher giữ các matcher đã compile của một class.
type classMatcher struct {
	class  *manifest.Class
	globs  []*regexp.Regexp
	extSet map[string]bool
}

// Match pattern kiểu `**/a/**/b.ext`: `**/` đứng đầu là không hoặc nhiều thư
// mục, `/**/` ở giữa là không hoặc nhiều thư mục (ngữ nghĩa minimatch —
// khớp cả file nằm ngay dưới thư mục cha), `*` không vượt `/`.
func globRegex(pattern string) (*regexp.Regexp, error) {
	segments := strings.Split(pattern, "/")
	var b strings.Builder
	b.WriteString("^")
	prevStar := false
	for i, seg := range segments {
		if seg == "**" {
			switch {
			case i == 0:
				// `**/` đứng đầu: khớp tại root hoặc bất kỳ độ sâu nào.
				b.WriteString("(?:[^/]*/)*")
			case i == len(segments)-1:
				if !prevStar {
					b.WriteString("/")
				}
				b.WriteString(".+")
			default:
				// `/**/` ở giữa tự mang dấu `/` (zero reps = một dấu `/`)
				// nên segment tiếp theo không thêm dấu nữa.
				b.WriteString("(?:/[^/]+)*/")
			}
			prevStar = true
			continue
		}
		if i > 0 && !prevStar {
			b.WriteString("/")
		}
		b.WriteString(globSegment(seg))
		prevStar = false
	}
	b.WriteString("$")
	re, err := regexp.Compile(b.String())
	if err != nil {
		return nil, fmt.Errorf("glob %q: %w", pattern, err)
	}
	return re, nil
}

func globSegment(seg string) string {
	var b strings.Builder
	for i := 0; i < len(seg); i++ {
		switch c := seg[i]; c {
		case '*':
			b.WriteString("[^/]*")
		case '?':
			b.WriteString("[^/]")
		default:
			b.WriteString(regexp.QuoteMeta(string(c)))
		}
	}
	return b.String()
}

func buildMatchers(m *manifest.Manifest) ([]classMatcher, []classMatcher, error) {
	var globMatchers, extMatchers []classMatcher
	for i := range m.Classes {
		c := &m.Classes[i]
		mm := classMatcher{class: c, extSet: make(map[string]bool, len(c.Extensions))}
		for _, ext := range c.Extensions {
			mm.extSet[ext] = true
		}
		for _, pattern := range c.FileGlobs {
			re, err := globRegex(pattern)
			if err != nil {
				return nil, nil, err
			}
			mm.globs = append(mm.globs, re)
		}
		if len(c.FileGlobs) > 0 {
			globMatchers = append(globMatchers, mm)
		} else {
			extMatchers = append(extMatchers, mm)
		}
	}
	return globMatchers, extMatchers, nil
}

// Route gán mỗi file vào đúng một class theo thứ tự precedence của manifest;
// file không khớp class nào bị bỏ qua im lặng — cùng hành vi lefthook với
// file ngoài mọi glob.
func Route(m *manifest.Manifest, files []string) ([]Group, error) {
	globMatchers, extMatchers, err := buildMatchers(m)
	if err != nil {
		return nil, err
	}

	groupsByClass := make(map[string]*Group)
	assign := func(mm classMatcher, file string) {
		name := mm.class.Name
		g := groupsByClass[name]
		if g == nil {
			groupsByClass[name] = newGroup(mm.class)
		}
		groupsByClass[name].add(mm.class, file)
	}

	for _, file := range files {
		rel := filepath.ToSlash(file)
		if mm, ok := matchGlob(globMatchers, rel); ok {
			assign(mm, file)
			continue
		}
		if mm, ok := matchExt(extMatchers, rel); ok {
			assign(mm, file)
		}
	}

	// Trả group theo thứ tự class trong manifest (precedence), không theo thứ
	// tự gặp file — output tất định giữa các lần chạy.
	out := make([]Group, 0, len(groupsByClass))
	for i := range m.Classes {
		if g, ok := groupsByClass[m.Classes[i].Name]; ok {
			out = append(out, *g)
		}
	}
	return out, nil
}

func newGroup(class *manifest.Class) *Group {
	g := &Group{Class: class.Name}
	if class.DialectSuffixRegex != "" {
		g.ByDialect = make(map[string][]string)
	}
	return g
}

func (g *Group) add(class *manifest.Class, file string) {
	if g.ByDialect == nil {
		g.Files = append(g.Files, file)
		return
	}
	dialect := class.Dialect(filepath.Base(file))
	if dialect == "" {
		g.BareDialect = append(g.BareDialect, file)
		return
	}
	g.ByDialect[dialect] = append(g.ByDialect[dialect], file)
}

func matchGlob(matchers []classMatcher, rel string) (classMatcher, bool) {
	for _, mm := range matchers {
		for _, re := range mm.globs {
			if re.MatchString(rel) {
				return mm, true
			}
		}
	}
	return classMatcher{}, false
}

func matchExt(matchers []classMatcher, rel string) (classMatcher, bool) {
	ext := strings.TrimPrefix(filepath.Ext(rel), ".")
	for _, mm := range matchers {
		if mm.extSet[ext] {
			return mm, true
		}
	}
	return classMatcher{}, false
}
