package rules

import (
	"testing"
)

func TestNewResolverLayering(t *testing.T) {
	custom := &FileConfig{Rules: []Entry{{Path: "**/*.go", Rule: "custom go"}}}
	project := &FileConfig{Rules: []Entry{
		{Path: "**/*.go", Rule: "project go"},
		{Path: "cmd/**", Rule: "project cmd"},
	}}
	r := NewResolver(custom, project, nil)

	// Lớp custom thắng cả project lẫn built-in.
	if got := r.Resolve("pkg/a.go"); got != "custom go" {
		t.Errorf("Resolve(pkg/a.go) = %q, want %q", got, "custom go")
	}
	// Custom chỉ khai báo *.go: project thắng built-in cho path khác.
	if got := r.Resolve("cmd/main.ts"); got != "project cmd" {
		t.Errorf("Resolve(cmd/main.ts) = %q, want %q", got, "project cmd")
	}
	// Không lớp nào khớp → built-in theo ngôn ngữ, ngoài phạm vi → default.
	if got := r.Resolve("x/y.ts"); got != docText("local-ts_js.md") {
		t.Errorf("Resolve(x/y.ts) = %q, want built-in ts_js doc", got)
	}
	if got := r.Resolve("unknown.xyz"); got != docText("local-default.md") {
		t.Errorf("Resolve(unknown.xyz) = %q, want built-in default doc", got)
	}

	// Lớp project nil được bỏ qua an toàn.
	if got := NewResolver(custom, nil, nil).Resolve("pkg/a.go"); got != "custom go" {
		t.Errorf("Resolve with nil project = %q, want %q", got, "custom go")
	}
}

func TestNewResolverGlobalTier(t *testing.T) {
	global := &FileConfig{Rules: []Entry{{Path: "**/*.go", Rule: "global go"}}}
	project := &FileConfig{Rules: []Entry{{Path: "**/*.go", Rule: "project go"}}}
	custom := &FileConfig{Rules: []Entry{{Path: "**/*.go", Rule: "custom go"}}}

	// Project thắng global.
	if got := NewResolver(nil, project, global).Resolve("a.go"); got != "project go" {
		t.Errorf("Resolve(project vs global) = %q, want %q", got, "project go")
	}
	// Custom thắng cả hai.
	if got := NewResolver(custom, project, global).Resolve("a.go"); got != "custom go" {
		t.Errorf("Resolve(custom vs all) = %q, want %q", got, "custom go")
	}
	// Chỉ global có mặt: dùng global thay built-in.
	if got := NewResolver(nil, nil, global).Resolve("a.go"); got != "global go" {
		t.Errorf("Resolve(global only) = %q, want %q", got, "global go")
	}
	// Cả ba lớp nil → built-in.
	if got := NewResolver(nil, nil, nil).Resolve("x/y.ts"); got != docText("local-ts_js.md") {
		t.Errorf("Resolve(no tiers) = %q, want built-in ts_js doc", got)
	}
}

func TestNewResolverMergeSystemRule(t *testing.T) {
	fc := &FileConfig{Rules: []Entry{
		{Path: "**/*.go", Rule: "user text", MergeSystemRule: true},
		{Path: "a/**", Rule: "plain text"},
	}}
	r := NewResolver(nil, fc, nil)

	// Merge theo đúng định dạng prompt chuẩn.
	want := "## System Rules (Mandatory)\n\n" + builtinDoc("x/a.go") +
		"\n\n---\n\n## User Rules (Mandatory)\n\n" + "user text"
	if got := r.Resolve("x/a.go"); got != want {
		t.Errorf("Resolve(merged) = %q, want %q", got, want)
	}
	// Không merge → nguyên văn entry.Rule.
	if got := r.Resolve("a/x.xyz"); got != "plain text" {
		t.Errorf("Resolve(non-merge) = %q, want %q", got, "plain text")
	}
}

func TestNewResolverFirstMatchWinsWithinLayer(t *testing.T) {
	fc := &FileConfig{Rules: []Entry{
		{Path: "**/*.go", Rule: "first"},
		{Path: "a/b.go", Rule: "second"},
	}}
	if got := NewResolver(nil, fc, nil).Resolve("a/b.go"); got != "first" {
		t.Errorf("Resolve(a/b.go) = %q, want first matching entry %q", got, "first")
	}
}
