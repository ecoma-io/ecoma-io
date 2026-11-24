package output_test

import (
	"bytes"
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/santhosh-tekuri/jsonschema/v6"

	"ecoma.io/tools/cli/code-review/internal/report"
)

// update cho phép ghi lại snapshot thay vì so sánh:
//
//	go test ./internal/output/... -update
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
					if err := os.WriteFile(snapshot, []byte(got), 0o644); err != nil {
						t.Fatalf("write snapshot %s: %v", snapshot, err)
					}
					return
				}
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
