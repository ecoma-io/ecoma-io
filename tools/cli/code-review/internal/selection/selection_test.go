package selection

import (
	"reflect"
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/rules"
)

func TestSelectRules(t *testing.T) {
	tests := []struct {
		name       string
		file       diff.FileDiff
		wantReason string // rỗng nghĩa là được review
	}{
		{name: "binary", file: diff.FileDiff{Path: "x.png", Status: "modified", Binary: true}, wantReason: "binary file"},
		{name: "secret beats binary", file: diff.FileDiff{Path: ".ssh/id_rsa", Status: "modified", Binary: true}, wantReason: "matches a built-in secret path"},
		{name: "secret ssh dir", file: diff.FileDiff{Path: ".ssh/config", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret ssh dir nested", file: diff.FileDiff{Path: "home/u/.ssh/config", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret id_rsa", file: diff.FileDiff{Path: ".ssh/id_rsa", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret id_rsa nested", file: diff.FileDiff{Path: "home/u/.ssh/id_rsa", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret id_dsa", file: diff.FileDiff{Path: "keys/id_dsa", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret id_ecdsa", file: diff.FileDiff{Path: "keys/id_ecdsa", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret id_ed25519", file: diff.FileDiff{Path: "keys/id_ed25519", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret netrc", file: diff.FileDiff{Path: ".netrc", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret underscore netrc", file: diff.FileDiff{Path: "sub/_netrc", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret npmrc", file: diff.FileDiff{Path: "sub/.npmrc", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret pypirc", file: diff.FileDiff{Path: ".pypirc", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret dockercfg", file: diff.FileDiff{Path: ".dockercfg", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret env", file: diff.FileDiff{Path: ".env", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret env local", file: diff.FileDiff{Path: ".env.local", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "secret env nested", file: diff.FileDiff{Path: "apps/api/.env.production", Status: "modified"}, wantReason: "matches a built-in secret path"},
		{name: "env example template kept", file: diff.FileDiff{Path: ".env.example", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "env sample template kept", file: diff.FileDiff{Path: "config/.env.sample", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "env template kept", file: diff.FileDiff{Path: ".env.template", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "env dotfile lookalike kept", file: diff.FileDiff{Path: "envfile.go", Status: "modified"}, wantReason: ""},
		{name: "secret pem", file: diff.FileDiff{Path: "certs/server.pem", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "secret key", file: diff.FileDiff{Path: "a/b/private.key", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "not a pem", file: diff.FileDiff{Path: "a/x.pemx.go", Status: "modified"}, wantReason: ""},
		{name: "id_rsa pub not secret but unsupported ext", file: diff.FileDiff{Path: "keys/id_rsa.pub", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "deleted", file: diff.FileDiff{Path: "a.go", Status: "deleted"}, wantReason: "deleted file"},
		{name: "deleted beats pattern", file: diff.FileDiff{Path: "a_test.go", Status: "deleted"}, wantReason: "deleted file"},
		{name: "markdown kept", file: diff.FileDiff{Path: "README.md", Status: "modified"}, wantReason: ""},
		{name: "unsupported no ext", file: diff.FileDiff{Path: "Makefile", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "unsupported beats pattern", file: diff.FileDiff{Path: "data.json", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "go test", file: diff.FileDiff{Path: "a_test.go", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "go test nested", file: diff.FileDiff{Path: "pkg/internal/a_test.go", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "ts test", file: diff.FileDiff{Path: "a.test.ts", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "ts spec", file: diff.FileDiff{Path: "src/a.spec.ts", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "testdata", file: diff.FileDiff{Path: "pkg/testdata/input.go", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "fixtures", file: diff.FileDiff{Path: "fixtures/a.py", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "snapshots", file: diff.FileDiff{Path: "src/__snapshots__/x.ts", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "snap ext unsupported first", file: diff.FileDiff{Path: "x.ts.snap", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "pb go", file: diff.FileDiff{Path: "gen/x.pb.go", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "pb cc", file: diff.FileDiff{Path: "gen/x.pb.cc", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "gen go", file: diff.FileDiff{Path: "gen/x.gen.go", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "generated any ext", file: diff.FileDiff{Path: "src/x.generated.ts", Status: "modified"}, wantReason: "excluded by default pattern"},
		// ext của package-lock/yarn.lock/go.sum/Cargo.lock không nằm trong
		// allowlist nên rule 5 (unsupported) khớp trước rule 6; riêng
		// pnpm-lock.yaml (.yaml nằm trong allowlist) trượt rule 5 và bị
		// rule 6 loại theo đúng thứ tự pipeline.
		{name: "pnpm lock", file: diff.FileDiff{Path: "pnpm-lock.yaml", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "package lock", file: diff.FileDiff{Path: "sub/package-lock.json", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "yarn lock", file: diff.FileDiff{Path: "yarn.lock", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "go sum", file: diff.FileDiff{Path: "go.sum", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "cargo lock", file: diff.FileDiff{Path: "Cargo.lock", Status: "modified"}, wantReason: "unsupported file type"},
		{name: "min js", file: diff.FileDiff{Path: "dist/x.min.js", Status: "modified"}, wantReason: "excluded by default pattern"},
		{name: "plain go kept", file: diff.FileDiff{Path: "a.go", Status: "modified"}, wantReason: ""},
		{name: "renamed kept", file: diff.FileDiff{Path: "b.go", OldPath: "a.go", Status: "renamed"}, wantReason: ""},
		{name: "ts kept", file: diff.FileDiff{Path: "src/App.tsx", Status: "modified"}, wantReason: ""},
		{name: "sh kept", file: diff.FileDiff{Path: "run.sh", Status: "modified"}, wantReason: ""},
		{name: "proto kept", file: diff.FileDiff{Path: "api/v1/api.proto", Status: "modified"}, wantReason: ""},
		{name: "tf kept", file: diff.FileDiff{Path: "infra/main.tf", Status: "modified"}, wantReason: ""},
		{name: "css kept", file: diff.FileDiff{Path: "ui/src/style.css", Status: "modified"}, wantReason: ""},
		{name: "yaml kept", file: diff.FileDiff{Path: ".github/workflows/ci.yaml", Status: "modified"}, wantReason: ""},
		{name: "yml kept", file: diff.FileDiff{Path: ".golangci.yml", Status: "modified"}, wantReason: ""},
		{name: "test in name only kept", file: diff.FileDiff{Path: "testing.go", Status: "modified"}, wantReason: ""},
		{name: "a_test.go.txt unsupported", file: diff.FileDiff{Path: "a_test.go.txt", Status: "modified"}, wantReason: "unsupported file type"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			reviewed, excluded := Select([]diff.FileDiff{tc.file}, rules.Filter{})
			if tc.wantReason == "" {
				if len(reviewed) != 1 || len(excluded) != 0 {
					t.Fatalf("reviewed=%v excluded=%v, want reviewed", reviewed, excluded)
				}
				if reviewed[0].Path != tc.file.Path {
					t.Errorf("reviewed[0].Path = %q", reviewed[0].Path)
				}
				return
			}
			if len(excluded) != 1 || len(reviewed) != 0 {
				t.Fatalf("reviewed=%v excluded=%v, want excluded %q", reviewed, excluded, tc.wantReason)
			}
			if excluded[0].Reason != tc.wantReason || excluded[0].Path != tc.file.Path {
				t.Errorf("excluded = %+v, want reason %q", excluded[0], tc.wantReason)
			}
		})
	}
}

func TestSelectTooLarge(t *testing.T) {
	// diff lớn: ~700k chars → 175k token ước lượng > 160000.
	big := diff.FileDiff{
		Path:   "big.go",
		Status: "modified",
		Hunks:  []diff.Hunk{{OldStart: 1, OldCount: 1, NewStart: 1, NewCount: 1, Lines: []diff.Line{{Kind: '+', Text: strings.Repeat("a", 700000)}}}},
	}
	// diff vừa: ~600k chars → 150k token, dưới ngưỡng.
	okay := diff.FileDiff{
		Path:   "okay.go",
		Status: "modified",
		Hunks:  []diff.Hunk{{OldStart: 1, OldCount: 1, NewStart: 1, NewCount: 1, Lines: []diff.Line{{Kind: '+', Text: strings.Repeat("a", 600000)}}}},
	}
	reviewed, excluded := Select([]diff.FileDiff{big, okay}, rules.Filter{})
	if len(reviewed) != 1 || reviewed[0].Path != "okay.go" {
		t.Errorf("reviewed = %v, want okay.go only", reviewed)
	}
	if len(excluded) != 1 || excluded[0].Reason != "diff too large" || excluded[0].Path != "big.go" {
		t.Errorf("excluded = %+v, want big.go diff too large", excluded)
	}
}

func TestSelectCopySemantics(t *testing.T) {
	input := []diff.FileDiff{
		{Path: "big.go", Status: "modified", Hunks: []diff.Hunk{{NewCount: 1, Lines: []diff.Line{{Kind: '+', Text: strings.Repeat("a", 700000)}}}}},
		{Path: "a.go", Status: "modified"},
	}
	orig := diff.FileDiff{Path: "big.go", Status: "modified", Hunks: input[0].Hunks}
	Select(input, rules.Filter{})
	if !reflect.DeepEqual(input[0], orig) {
		t.Error("Select mutated the input FileDiff")
	}
	if input[0].TooLarge {
		t.Error("Select must not set TooLarge on the caller's copy")
	}
}

func TestSelectOrderPreserved(t *testing.T) {
	input := []diff.FileDiff{
		{Path: "z.go", Status: "modified"},
		{Path: "z.txt", Status: "modified"}, // unsupported
		{Path: "y.go", Status: "modified"},
		{Path: "y_test.go", Status: "modified"},           // pattern
		{Path: "x.go", Status: "deleted"},                 // deleted
		{Path: "w.png", Status: "modified", Binary: true}, // binary
	}
	reviewed, excluded := Select(input, rules.Filter{})
	if got := paths(reviewed); !reflect.DeepEqual(got, []string{"z.go", "y.go"}) {
		t.Errorf("reviewed order = %v", got)
	}
	if got := reasons(excluded); !reflect.DeepEqual(got, []string{
		"unsupported file type", "excluded by default pattern", "deleted file", "binary file",
	}) {
		t.Errorf("excluded reasons order = %v", got)
	}
	if got := paths2(excluded); !reflect.DeepEqual(got, []string{"z.txt", "y_test.go", "x.go", "w.png"}) {
		t.Errorf("excluded order = %v", got)
	}
}

func TestSelectEmpty(t *testing.T) {
	reviewed, excluded := Select(nil, rules.Filter{})
	if len(reviewed) != 0 || len(excluded) != 0 {
		t.Errorf("Select(nil) = %v, %v", reviewed, excluded)
	}
}

func TestSelectUserFilter(t *testing.T) {
	goFile := diff.FileDiff{Path: "src/a.go", Status: "modified"}

	// Exclude khớp → loại với lý do đúng.
	_, excluded := Select([]diff.FileDiff{goFile}, rules.Filter{Exclude: []string{"src/**"}})
	if len(excluded) != 1 || excluded[0].Reason != "excluded by rule.json exclude pattern" {
		t.Errorf("exclude hit = %+v, want reason %q", excluded, "excluded by rule.json exclude pattern")
	}

	// Include không khớp → loại.
	_, excluded = Select([]diff.FileDiff{goFile}, rules.Filter{Include: []string{"docs/**"}})
	if len(excluded) != 1 || excluded[0].Reason != "not matched by rule.json include patterns" {
		t.Errorf("include miss = %+v, want reason %q", excluded, "not matched by rule.json include patterns")
	}

	// Include khớp và exclude không khớp → được review.
	reviewed, excluded := Select([]diff.FileDiff{goFile}, rules.Filter{
		Include: []string{"src/**"},
		Exclude: []string{"nope/**"},
	})
	if len(reviewed) != 1 || len(excluded) != 0 {
		t.Errorf("reviewed=%v excluded=%v, want reviewed", reviewed, excluded)
	}

	// Bộ lọc user chỉ áp sau các rule nội bộ: file test vẫn do default
	// pattern loại ngay cả khi include khớp.
	_, excluded = Select([]diff.FileDiff{{Path: "a_test.go", Status: "modified"}}, rules.Filter{Include: []string{"**"}})
	if len(excluded) != 1 || excluded[0].Reason != "excluded by default pattern" {
		t.Errorf("internal filter must win = %+v, want %q", excluded, "excluded by default pattern")
	}
}

func TestSelectSecretGateBeatsUserFilter(t *testing.T) {
	env := diff.FileDiff{Path: ".env", Status: "modified"}

	// Include khớp mọi path không thể nhận .env vào review.
	_, excluded := Select([]diff.FileDiff{env}, rules.Filter{Include: []string{"**/*"}})
	if len(excluded) != 1 || excluded[0].Reason != "matches a built-in secret path" {
		t.Errorf("include **/* = %+v, want secret reason", excluded)
	}

	// User exclude trúng .env thì lý do vẫn là lý do secret, không phải lý do user.
	_, excluded = Select([]diff.FileDiff{env}, rules.Filter{Exclude: []string{"**/.env"}})
	if len(excluded) != 1 || excluded[0].Reason != "matches a built-in secret path" {
		t.Errorf("exclude **/.env = %+v, want secret reason kept", excluded)
	}
}

func TestSelectEmptyFilterIsNoOp(t *testing.T) {
	input := []diff.FileDiff{
		{Path: "a.go", Status: "modified"},
		{Path: "b.py", Status: "modified"},
	}
	reviewed, excluded := Select(input, rules.Filter{})
	if len(reviewed) != 2 || len(excluded) != 0 {
		t.Errorf("reviewed=%v excluded=%v, want both reviewed", reviewed, excluded)
	}
}

func TestSelectDeterministic(t *testing.T) {
	input := []diff.FileDiff{
		{Path: "a.go", Status: "modified"},
		{Path: "b.md", Status: "modified"},
		{Path: "c_test.go", Status: "modified"},
		{Path: "d.py", Status: "modified"},
		{Path: ".ssh/id_rsa", Status: "modified"},
	}
	r1, e1 := Select(input, rules.Filter{})
	r2, e2 := Select(input, rules.Filter{})
	if !reflect.DeepEqual(r1, r2) || !reflect.DeepEqual(e1, e2) {
		t.Error("Select is not deterministic for identical input")
	}
}

func TestMatchPattern(t *testing.T) {
	tests := []struct {
		pattern string
		target  string
		want    bool
	}{
		{pattern: "**/*_test.go", target: "a_test.go", want: true},
		{pattern: "**/*_test.go", target: "x/y/a_test.go", want: true},
		{pattern: "**/*_test.go", target: "a/b/c/d_test.go", want: true},
		{pattern: "**/*_test.go", target: "a_test.ts", want: false},
		{pattern: ".ssh/**", target: ".ssh/config", want: true},
		{pattern: ".ssh/**", target: ".ssh/deep/key", want: true},
		{pattern: ".ssh/**", target: "x/.ssh/config", want: false},
		{pattern: "**/id_rsa", target: "id_rsa", want: true},
		{pattern: "**/id_rsa", target: "keys/id_rsa", want: true},
		{pattern: "**/id_rsa", target: "id_rsa.pub", want: false},
		{pattern: "**/*.pem", target: "a.pem", want: true},
		{pattern: "**/*.pem", target: "a/b/c.pem", want: true},
		{pattern: "**/*.pem", target: "a.pem.txt", want: false},
		{pattern: "**/*.min.js", target: "dist/x.min.js", want: true},
		{pattern: "a/*.go", target: "a/b.go", want: true},
		{pattern: "a/*.go", target: "a/b/c.go", want: false},
		{pattern: "a/*.go", target: "x/b.go", want: false},
		{pattern: "**/*.generated.*", target: "x.generated.ts", want: true},
		{pattern: "**/testdata/**", target: "pkg/testdata/a/b.go", want: true},
		{pattern: "**/pnpm-lock.yaml", target: "sub/pnpm-lock.yaml", want: true},
		{pattern: "**/go.sum", target: "go.sum", want: true},
		{pattern: "**/__snapshots__/**", target: "a/__snapshots__/b", want: true},
		{pattern: "exact.go", target: "exact.go", want: true},
		{pattern: "exact.go", target: "sub/exact.go", want: false},
		{pattern: "*.go", target: "b.go", want: true},
		{pattern: "*.go", target: "sub/b.go", want: false},
		{pattern: "a?.go", target: "ab.go", want: true},
		{pattern: "a?.go", target: "abc.go", want: false},
	}
	for _, tc := range tests {
		if got := matchPattern(tc.pattern, tc.target); got != tc.want {
			t.Errorf("matchPattern(%q, %q) = %v, want %v", tc.pattern, tc.target, got, tc.want)
		}
	}
}

func paths(files []diff.FileDiff) []string {
	var out []string
	for _, f := range files {
		out = append(out, f.Path)
	}
	return out
}

func paths2(files []diff.ExcludedFile) []string {
	var out []string
	for _, f := range files {
		out = append(out, f.Path)
	}
	return out
}

func reasons(files []diff.ExcludedFile) []string {
	var out []string
	for _, f := range files {
		out = append(out, f.Reason)
	}
	return out
}
