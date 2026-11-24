package rules

import "testing"

func TestMatchGlob(t *testing.T) {
	tests := []struct {
		pattern string
		path    string
		want    bool
	}{
		// "**" khớp không hoặc nhiều đoạn.
		{pattern: "**/*.go", path: "a.go", want: true},
		{pattern: "**/*.go", path: "x/y/a.go", want: true},
		{pattern: "a/**/b.go", path: "a/b.go", want: true},
		{pattern: "a/**/b.go", path: "a/x/y/b.go", want: true},
		{pattern: "a/**/b.go", path: "a/x/b/c.go", want: false},
		{pattern: "**", path: "any/deep/path.txt", want: true},
		// Brace expansion một mức.
		{pattern: "**/*.{ts,vue}", path: "src/App.vue", want: true},
		{pattern: "**/*.{ts,vue}", path: "src/App.ts", want: true},
		{pattern: "**/*.{ts,vue}", path: "src/App.js", want: false},
		{pattern: "a/{x,y}/b.go", path: "a/x/b.go", want: true},
		{pattern: "a/{x,y}/b.go", path: "a/y/b.go", want: true},
		{pattern: "a/{x,y}/b.go", path: "a/z/b.go", want: false},
		// Lồng một mức brace.
		{pattern: "a/{x,y{1,2}}.go", path: "a/y2.go", want: true},
		{pattern: "a/{x,y{1,2}}.go", path: "a/y3.go", want: false},
		// Pattern không chứa "/" chỉ khớp basename.
		{pattern: "*.go", path: "b.go", want: true},
		{pattern: "*.go", path: "deep/nest/b.go", want: true},
		{pattern: "b.go", path: "deep/b.go", want: true},
		{pattern: "b.go", path: "deep/b.go.txt", want: false},
		{pattern: "*.go", path: "b.ts", want: false},
		// Pattern chứa "/" khớp toàn bộ path.
		{pattern: "pkg/*.go", path: "pkg/a.go", want: true},
		{pattern: "pkg/*.go", path: "pkg/deep/a.go", want: false},
		{pattern: "pkg/*.go", path: "other/a.go", want: false},
		{pattern: "pkg/*.go", path: "a.go", want: false},
		// Không phân biệt hoa/thường.
		{pattern: "**/*.GO", path: "x/y.go", want: true},
		{pattern: "**/*.go", path: "x/y.GO", want: true},
		{pattern: "Makefile", path: "x/makefile", want: true},
		// "?" đúng một ký tự trong đoạn, không vượt qua "/".
		{pattern: "a?.go", path: "ab.go", want: true},
		{pattern: "a?.go", path: "abc.go", want: false},
		{pattern: "dir/a?c.go", path: "dir/a/c.go", want: false},
		// Pattern hỏng → false, không panic.
		{pattern: "[", path: "a.go", want: false},
		{pattern: "a{b", path: "ab", want: false},
		{pattern: "a[{]", path: "a", want: false},
	}
	for _, tc := range tests {
		if got := MatchGlob(tc.pattern, tc.path); got != tc.want {
			t.Errorf("MatchGlob(%q, %q) = %v, want %v", tc.pattern, tc.path, got, tc.want)
		}
	}
}
