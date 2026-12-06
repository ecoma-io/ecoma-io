package output_test

import (
	"bytes"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/output"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// update cho phép ghi lại snapshot thay vì so sánh:
//
//	go test ./tests/output/... -update
var update = flag.Bool("update", false, "rewrite snapshot files under .snapshots")

// fixtures ánh xạ tên snapshot với hàm dựng RunResult tương ứng.
var fixtures = map[string]func() report.RunResult{
	"full":    fullResult,
	"nofiles": emptyResult,
}

func TestSnapshotOutput(t *testing.T) {
	for name, build := range fixtures {
		for _, format := range []string{"text", "json", "sarif"} {
			t.Run(name+"/"+format, func(t *testing.T) {
				got := renderToString(t, format, build())
				snapshot := filepath.Join(".snapshots", name+"."+format+".snap")
				if *update {
					if err := os.WriteFile(snapshot, []byte(got), 0o600); err != nil {
						t.Fatalf("write snapshot %s: %v", snapshot, err)
					}
					return
				}
				// #nosec G304 -- snapshot là file artifact do test tự sinh
				// dưới .snapshots, không phải input người dùng.
				want, err := os.ReadFile(snapshot)
				if err != nil {
					t.Fatalf("read snapshot %s: %v (run tests with -update to create)", snapshot, err)
				}
				if got != string(want) {
					t.Errorf("output differs from %s\n--- got ---\n%s\n--- want ---\n%s", snapshot, got, want)
				}
			})
		}
	}
}

// sarifSchemaResource là URI tự đặt để đăng ký schema vendored với
// compiler — chỉ làm định danh resource, không fetch qua mạng.
const sarifSchemaResource = "https://example.invalid/sarif-schema-2.1.0.json"

// compileSARIFSchema compile schema chính thức SARIF 2.1.0 đã vendored
// trong .fixtures. Schema gốc của OASIS là draft-04, tự chứa (không $ref
// ngoài) nên compile không cần mạng. Bật format-assertion: draft-04 mặc
// định đã assert, gọi tường minh để ý đồ rõ ràng; các format "uri" và
// "uri-reference" dùng validator dựng sẵn của thư viện.
func compileSARIFSchema(t *testing.T) *jsonschema.Schema {
	t.Helper()
	// #nosec G304 -- fixture vendored với path thành phần hằng số trong test.
	f, err := os.Open(filepath.Join(".fixtures", "sarif-schema-2.1.0.json"))
	if err != nil {
		t.Fatalf("open vendored schema: %v", err)
	}
	defer func() { _ = f.Close() }()
	doc, err := jsonschema.UnmarshalJSON(f)
	if err != nil {
		t.Fatalf("decode vendored schema: %v", err)
	}
	compiler := jsonschema.NewCompiler()
	compiler.AssertFormat()
	if err := compiler.AddResource(sarifSchemaResource, doc); err != nil {
		t.Fatalf("add schema resource: %v", err)
	}
	sch, err := compiler.Compile(sarifSchemaResource)
	if err != nil {
		t.Fatalf("compile schema: %v", err)
	}
	return sch
}

func TestSnapshotSARIFValidatesAgainstOfficialSchema(t *testing.T) {
	sch := compileSARIFSchema(t)
	for name := range fixtures {
		t.Run(name, func(t *testing.T) {
			// #nosec G304 -- snapshot là file artifact do test tự sinh
			// dưới .snapshots, không phải input người dùng.
			raw, err := os.ReadFile(filepath.Join(".snapshots", name+".sarif.snap"))
			if err != nil {
				t.Fatalf("read snapshot: %v", err)
			}
			doc, err := jsonschema.UnmarshalJSON(bytes.NewReader(raw))
			if err != nil {
				t.Fatalf("decode snapshot: %v", err)
			}
			if err := sch.Validate(doc); err != nil {
				t.Errorf("snapshot SARIF fails official schema: %v", err)
			}
		})
	}
}

// TestSchemaValidationRejectsInvalidSARIF là đối chứng âm: bảo đảm bộ
// validate schema thật sự bắt lỗi, để TestSnapshotSARIF... không vô hiệu.
func TestSchemaValidationRejectsInvalidSARIF(t *testing.T) {
	sch := compileSARIFSchema(t)
	doc, err := jsonschema.UnmarshalJSON(strings.NewReader(
		`{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"x"}},"results":[{"level":"fatal"}]}]}`))
	if err != nil {
		t.Fatalf("decode doc: %v", err)
	}
	if err := sch.Validate(doc); err == nil {
		t.Fatal("invalid SARIF accepted, schema validation is not working")
	}
}

// fullResult dựng RunResult đại diện cho snapshot: đủ bốn severity và đủ năm
// category, path có dấu tiếng Việt và khoảng trắng, range nhiều dòng,
// suggestion nhiều dòng, hai finding trùng path+rule+quote, hai warning,
// hai group (một group failed) và status partial-failed. Thứ tự khai báo
// cố ý chưa sắp xếp để snapshot chứng minh việc sắp xếp.
func fullResult() report.RunResult {
	return report.RunResult{
		Status: report.StatusPartialFailed,
		Findings: []finding.Finding{
			{
				Path:      "docs/release notes.md",
				StartLine: 2, EndLine: 2,
				Severity: finding.SeverityLow, Category: finding.CategoryStyle,
				Title:        "Trailing whitespace",
				Message:      "Line ends with two trailing spaces.",
				ExistingCode: "See the release process.  ",
			},
			{
				Path:      "src/app/query.go",
				StartLine: 60, EndLine: 62,
				Severity: finding.SeverityHigh, Category: finding.CategoryBug,
				Title:        "Unchecked error from db.Query",
				Message:      "The error from db.Query is discarded before rows is used.\nCallers cannot distinguish an empty result from a failed query.",
				ExistingCode: "rows, err := db.Query(stmt)\nif err == nil {\n\tdefer rows.Close()\n}",
			},
			{
				Path:      "src/app/query.go",
				StartLine: 60, EndLine: 62,
				Severity: finding.SeverityHigh, Category: finding.CategoryBug,
				Title:        "Rows not closed on error path",
				Message:      "rows.Close is only deferred on the success path.",
				ExistingCode: "rows, err := db.Query(stmt)\nif err == nil {\n\tdefer rows.Close()\n}",
			},
			{
				Path:      "src/app/query.go",
				StartLine: 40, EndLine: 48,
				Severity: finding.SeverityCritical, Category: finding.CategorySecurity,
				Title:        "SQL injection in user filter",
				Message:      "The name filter is concatenated into the SQL statement, so a quote in user input breaks the query and opens SQL injection.",
				Suggestion:   "Use parameterized queries:\ndb.Query(\"SELECT * FROM users WHERE name = $1\", name)",
				ExistingCode: "func filterUsers(name string) ([]User, error) {\n\tstmt := \"SELECT * FROM users WHERE name = '\" + name + \"'\"\n\treturn db.Query(stmt)",
			},
			{
				Path:      "src/app/server.go",
				StartLine: 100, EndLine: 100,
				Severity: finding.SeverityLow, Category: finding.CategoryMaintainability,
				Title:        "Handler has too many responsibilities",
				ExistingCode: "func (s *Server) handleImport(w http.ResponseWriter, r *http.Request) {",
			},
			{
				Path:      "src/họ tên/quantre.js",
				StartLine: 12, EndLine: 14,
				Severity: finding.SeverityMedium, Category: finding.CategoryPerformance,
				Title:        "Quadratic lookup inside render loop",
				Message:      "The render loop calls indexOf for every item.",
				Suggestion:   "Build a Set once before the loop.",
				ExistingCode: "const items = list.filter(isActive);\nconst seen = new Set();\nconst total = items.length; // đếm các mục 😊",
			},
		},
		Warnings: []string{
			"group 2 exceeded max rounds, stopping early",
			"finding dropped: quote not found in src/legacy/format.go",
		},
		Usage:     report.Usage{PromptTokens: 10240, CompletionTokens: 512},
		ToolCalls: 18,
		Groups: []report.GroupStat{
			{Files: []string{"src/app/query.go", "src/app/server.go"}, Rounds: 8, Findings: 5},
			{Files: []string{"docs/release notes.md", "src/họ tên/quantre.js"}, Rounds: 20, Findings: 1, Failed: true},
		},
	}
}

// emptyResult là RunResult rỗng ở trạng thái no-files.
func emptyResult() report.RunResult {
	return report.RunResult{Status: report.StatusNoFiles}
}

// renderToString chạy renderer của format và trả về output chuỗi.
func renderToString(t *testing.T, format string, res report.RunResult) string {
	t.Helper()
	renderer, err := output.New(format)
	if err != nil {
		t.Fatalf("New(%q) error = %v, want nil", format, err)
	}
	var b strings.Builder
	if err := renderer.Render(res, &b); err != nil {
		t.Fatalf("Render(%q) error = %v, want nil", format, err)
	}
	return b.String()
}
