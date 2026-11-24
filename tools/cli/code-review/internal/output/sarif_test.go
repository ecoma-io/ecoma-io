package output_test

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"testing"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// sarifDoc tháo gọn đủ field cần assert của một result.
type sarifDocResult struct {
	RuleID    string `json:"ruleId"`
	RuleIndex *int   `json:"ruleIndex"`
	Level     string `json:"level"`
	Message   struct {
		Text string `json:"text"`
	} `json:"message"`
	Locations []struct {
		PhysicalLocation struct {
			ArtifactLocation struct {
				URI string `json:"uri"`
			} `json:"artifactLocation"`
			Region struct {
				StartLine   int `json:"startLine"`
				EndLine     int `json:"endLine"`
				StartColumn int `json:"startColumn"`
				EndColumn   int `json:"endColumn"`
			} `json:"region"`
		} `json:"physicalLocation"`
	} `json:"locations"`
	PartialFingerprints struct {
		PrimaryLocationLineHash string `json:"primaryLocationLineHash"`
	} `json:"partialFingerprints"`
}

type sarifDoc struct {
	Schema  string `json:"$schema"`
	Version string `json:"version"`
	Runs    []struct {
		Tool struct {
			Driver struct {
				Name           string        `json:"name"`
				Version        string        `json:"version"`
				InformationURI string        `json:"informationUri"`
				Rules          []sarifRuleEl `json:"rules"`
			} `json:"driver"`
		} `json:"tool"`
		Invocations []struct {
			ExecutionSuccessful bool `json:"executionSuccessful"`
		} `json:"invocations"`
		Properties struct {
			Status string `json:"status"`
		} `json:"properties"`
		Results []sarifDocResult `json:"results"`
	} `json:"runs"`
}

type sarifRuleEl struct {
	ID               string `json:"id"`
	ShortDescription struct {
		Text string `json:"text"`
	} `json:"shortDescription"`
	FullDescription struct {
		Text string `json:"text"`
	} `json:"fullDescription"`
	Help struct {
		Text string `json:"text"`
	} `json:"help"`
}

// decodeSARIF parse output SARIF thành struct để assert.
func decodeSARIF(t *testing.T, s string) sarifDoc {
	t.Helper()
	var doc sarifDoc
	if err := json.Unmarshal([]byte(s), &doc); err != nil {
		t.Fatalf("decode SARIF: %v", err)
	}
	return doc
}

// fullDoc render fullResult và trả về run duy nhất đã decode.
func fullDoc(t *testing.T) sarifDoc {
	t.Helper()
	doc := decodeSARIF(t, renderToString(t, "sarif", fullResult()))
	if len(doc.Runs) != 1 {
		t.Fatalf("runs = %d, want 1", len(doc.Runs))
	}
	return doc
}

func TestSARIFHeaderAndRules(t *testing.T) {
	doc := fullDoc(t)
	if doc.Schema != "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json" {
		t.Errorf("$schema = %q", doc.Schema)
	}
	if doc.Version != "2.1.0" {
		t.Errorf("version = %q, want 2.1.0", doc.Version)
	}
	run := doc.Runs[0]
	driver := run.Tool.Driver
	if driver.Name != "ecoma-code-review" {
		t.Errorf("tool name = %q", driver.Name)
	}
	if driver.InformationURI != "https://github.com/ecoma-io" {
		t.Errorf("informationUri = %q", driver.InformationURI)
	}
	wantRules := []string{"ecoma-cr/bug", "ecoma-cr/security", "ecoma-cr/performance", "ecoma-cr/maintainability", "ecoma-cr/style", "ecoma-cr/test", "ecoma-cr/documentation", "ecoma-cr/other"}
	if len(driver.Rules) != len(wantRules) {
		t.Fatalf("rules = %d, want %d", len(driver.Rules), len(wantRules))
	}
	for i, id := range wantRules {
		r := driver.Rules[i]
		if r.ID != id {
			t.Errorf("rules[%d].id = %q, want %q", i, r.ID, id)
		}
		if r.ShortDescription.Text == "" || r.FullDescription.Text == "" || r.Help.Text == "" {
			t.Errorf("rules[%d] (%s) missing description fields", i, id)
		}
	}
	if run.Properties.Status != "partial-failed" {
		t.Errorf("run.properties.status = %q, want partial-failed", run.Properties.Status)
	}
	if len(run.Invocations) != 1 || run.Invocations[0].ExecutionSuccessful != false {
		t.Errorf("invocation = %+v, want executionSuccessful false", run.Invocations)
	}
	if len(run.Results) != 6 {
		t.Errorf("results = %d, want 6", len(run.Results))
	}
}

// TestSARIFExecutionSuccessfulTable: partial-failed và failed → false;
// complete, partial-budget, no-files → true.
func TestSARIFExecutionSuccessfulTable(t *testing.T) {
	cases := []struct {
		status report.Status
		want   bool
	}{
		{report.StatusComplete, true},
		{report.StatusPartialBudget, true},
		{report.StatusNoFiles, true},
		{report.StatusPartialFailed, false},
		{report.StatusFailed, false},
	}
	for _, tt := range cases {
		t.Run(string(tt.status), func(t *testing.T) {
			doc := decodeSARIF(t, renderToString(t, "sarif", report.RunResult{Status: tt.status}))
			invocations := doc.Runs[0].Invocations
			if len(invocations) != 1 || invocations[0].ExecutionSuccessful != tt.want {
				t.Errorf("invocation = %+v, want executionSuccessful %v", invocations, tt.want)
			}
		})
	}
}

// TestSARIFNoFindingsEmitsEmptyResultsArray: không findings thì results là
// [] (không null) và vẫn đủ metadata.
func TestSARIFNoFindingsEmitsEmptyResultsArray(t *testing.T) {
	got := renderToString(t, "sarif", emptyResult())
	if !strings.Contains(got, `"results": []`) {
		t.Errorf("results not an empty array:\n%s", got)
	}
	if !strings.Contains(got, `"executionSuccessful": true`) {
		t.Errorf("invocation not true for no-files:\n%s", got)
	}
}

// TestSARIFURIsAndRegions kiểm tra URI percent-encode (khoảng trắng, ký tự
// không ASCII, ký tự reserved) và region 1-based với endColumn tính đúng
// UTF-16 (ký tự astral 😊 trong dòng cuối của quote chiếm 2 code unit).
func TestSARIFURIsAndRegions(t *testing.T) {
	doc := fullDoc(t)
	results := doc.Runs[0].Results
	// Thứ tự sau sắp xếp:
	// 0: docs/release notes.md, 1: query.go 40-48, 2+3: query.go 60-62,
	// 4: server.go 100, 5: src/họ tên/quantre.js 12-14.
	check := func(t *testing.T, r sarifDocResult, wantURI string, wantRegion [4]int) {
		t.Helper()
		if len(r.Locations) != 1 {
			t.Fatalf("locations = %d, want 1", len(r.Locations))
		}
		loc := r.Locations[0].PhysicalLocation
		if loc.ArtifactLocation.URI != wantURI {
			t.Errorf("uri = %q, want %q", loc.ArtifactLocation.URI, wantURI)
		}
		region := loc.Region
		if [4]int{region.StartLine, region.EndLine, region.StartColumn, region.EndColumn} != wantRegion {
			t.Errorf("region = %+v, want %v", region, wantRegion)
		}
	}
	// space trong path → %20
	check(t, results[0], "docs/release%20notes.md", [4]int{2, 2, 1, 27})
	// path tiếng Việt: ọ = E1 BB 8D, ê = C3 AA, space = %20. endColumn 46 =
	// 45 code unit UTF-16 của dòng cuối + 1: ký tự astral 😊 chiếm 2 unit
	// (nếu đếm rune sẽ ra 44, nếu đếm byte sẽ ra 48).
	check(t, results[5], "src/h%E1%BB%8D%20t%C3%AAn/quantre.js", [4]int{12, 14, 1, 46})
	// range nhiều dòng: endColumn 23 = 22 code unit UTF-16 của dòng cuối
	// "\treturn db.Query(stmt)" + 1; hai finding bug trùng quote kết thúc
	// bằng "}" cho endColumn 2 (kiểm tra qua snapshot).
	check(t, results[1], "src/app/query.go", [4]int{40, 48, 1, 23})
}

// TestSARIFURIEncodesReservedChars kiểm tra RFC 3986: ký tự reserved phải
// encode (dấu % có sẵn trong tên file phải thành %25 để không nhầm với
// escape), ký tự unreserved giữ nguyên.
func TestSARIFURIEncodesReservedChars(t *testing.T) {
	res := report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{
			{Path: "a b&c%.go", StartLine: 1, EndLine: 1,
				Severity: finding.SeverityLow, Category: finding.CategoryStyle, Title: "x", ExistingCode: "x"},
			{Path: "keep-._~chars.go", StartLine: 1, EndLine: 1,
				Severity: finding.SeverityLow, Category: finding.CategoryStyle, Title: "y", ExistingCode: "y"},
		},
	}
	doc := decodeSARIF(t, renderToString(t, "sarif", res))
	results := doc.Runs[0].Results
	// sắp xếp: "a b&c%.go" < "keep-._~chars.go"
	if uri := results[0].Locations[0].PhysicalLocation.ArtifactLocation.URI; uri != "a%20b%26c%25.go" {
		t.Errorf("uri = %q, want %q", uri, "a%20b%26c%25.go")
	}
	if uri := results[1].Locations[0].PhysicalLocation.ArtifactLocation.URI; uri != "keep-._~chars.go" {
		t.Errorf("uri = %q, want %q (unreserved giữ nguyên)", uri, "keep-._~chars.go")
	}
}

// TestSARIFLevelsRuleIndexMessage kiểm tra level, ruleIndex và message.text
// (Title + message + suggestion) của từng result theo thứ tự sắp xếp.
func TestSARIFLevelsRuleIndexMessage(t *testing.T) {
	doc := fullDoc(t)
	results := doc.Runs[0].Results
	expect := []struct {
		ruleID  string
		ruleIdx int
		level   string
		msg     string
	}{
		{"ecoma-cr/style", 4, "note", "Trailing whitespace\n\nLine ends with two trailing spaces."},
		{"ecoma-cr/security", 1, "error", "SQL injection in user filter\n\nThe name filter is concatenated into the SQL statement, so a quote in user input breaks the query and opens SQL injection.\n\nSuggestion:\nUse parameterized queries:\ndb.Query(\"SELECT * FROM users WHERE name = $1\", name)"},
		{"ecoma-cr/bug", 0, "error", "Unchecked error from db.Query\n\nThe error from db.Query is discarded before rows is used.\nCallers cannot distinguish an empty result from a failed query."},
		{"ecoma-cr/bug", 0, "error", "Rows not closed on error path\n\nrows.Close is only deferred on the success path."},
		{"ecoma-cr/maintainability", 3, "note", "Handler has too many responsibilities"},
		{"ecoma-cr/performance", 2, "warning", "Quadratic lookup inside render loop\n\nThe render loop calls indexOf for every item.\n\nSuggestion:\nBuild a Set once before the loop."},
	}
	if len(results) != len(expect) {
		t.Fatalf("results = %d, want %d", len(results), len(expect))
	}
	for i, e := range expect {
		r := results[i]
		if r.RuleID != e.ruleID || r.Level != e.level {
			t.Errorf("result %d: ruleId = %q level = %q, want %q %q", i, r.RuleID, r.Level, e.ruleID, e.level)
		}
		if r.RuleIndex == nil || *r.RuleIndex != e.ruleIdx {
			t.Errorf("result %d: ruleIndex = %v, want %d", i, r.RuleIndex, e.ruleIdx)
		}
		if r.Message.Text != e.msg {
			t.Errorf("result %d message = %q, want %q", i, r.Message.Text, e.msg)
		}
	}
}

// TestSARIFFingerprints: hai finding cùng path+rule+quote cho cùng hash với
// occurrence :1/:2; hash khớp công thức D13 (sha256 path\x00ruleId\x00quote
// chuẩn hóa, 16 hex đầu).
func TestSARIFFingerprints(t *testing.T) {
	doc := fullDoc(t)
	results := doc.Runs[0].Results
	fp2 := results[2].PartialFingerprints.PrimaryLocationLineHash
	fp3 := results[3].PartialFingerprints.PrimaryLocationLineHash
	if !strings.HasSuffix(fp2, ":1") {
		t.Errorf("first identical quote occurrence = %q, want :1", fp2)
	}
	if !strings.HasSuffix(fp3, ":2") {
		t.Errorf("second identical quote occurrence = %q, want :2", fp3)
	}
	if stripOccurrence(fp2) != stripOccurrence(fp3) {
		t.Errorf("identical quote hashed differently: %q vs %q", fp2, fp3)
	}
	want := fingerprintOfPathRuleQuote("src/app/query.go", "ecoma-cr/bug",
		"rows, err := db.Query(stmt)\nif err == nil {\n\tdefer rows.Close()\n}")
	if stripOccurrence(fp2) != want {
		t.Errorf("hash = %q, want %q (D13 formula)", stripOccurrence(fp2), want)
	}
}

// TestSARIFQuoteNormalizationEquivalence: hai finding mà quote chỉ khác
// whitespace, dòng rỗng và marker diff +/- cho cùng hash (occurrence 1 và 2).
func TestSARIFQuoteNormalizationEquivalence(t *testing.T) {
	res := report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityLow, Category: finding.CategoryBug,
				Title: "one", ExistingCode: "  foo  \n\n+ bar\n"},
			{Path: "a.go", StartLine: 1, EndLine: 1, Severity: finding.SeverityLow, Category: finding.CategoryBug,
				Title: "two", ExistingCode: "foo\n- bar"},
		},
	}
	doc := decodeSARIF(t, renderToString(t, "sarif", res))
	fps := doc.Runs[0].Results
	if len(fps) != 2 {
		t.Fatalf("results = %d, want 2", len(fps))
	}
	if !strings.HasSuffix(fps[0].PartialFingerprints.PrimaryLocationLineHash, ":1") ||
		!strings.HasSuffix(fps[1].PartialFingerprints.PrimaryLocationLineHash, ":2") {
		t.Errorf("normalized quotes should share hash: %q vs %q",
			fps[0].PartialFingerprints.PrimaryLocationLineHash, fps[1].PartialFingerprints.PrimaryLocationLineHash)
	}
}

// fingerprintOfPathRuleQuote tính hash theo đúng công thức D13 để đối
// chiếu với output renderer.
func fingerprintOfPathRuleQuote(path, ruleID, quote string) string {
	var keep []string
	for line := range strings.SplitSeq(quote, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "+") || strings.HasPrefix(line, "-") {
			line = line[1:]
		}
		line = strings.TrimSpace(line)
		if line != "" {
			keep = append(keep, line)
		}
	}
	sum := sha256.Sum256([]byte(path + "\x00" + ruleID + "\x00" + strings.Join(keep, "\n")))
	return hex.EncodeToString(sum[:])[:16]
}

func stripOccurrence(hash string) string {
	if i := strings.LastIndex(hash, ":"); i > 0 {
		return hash[:i]
	}
	return hash
}

// TestSARIFTruncationAt25000: 25005 finding → chỉ giữ 25000 result đầu sau
// khi sắp xếp (không snapshot, chỉ assertion).
func TestSARIFTruncationAt25000(t *testing.T) {
	const want = 25000
	var fs []finding.Finding
	for i := range want + 5 {
		fs = append(fs, finding.Finding{
			Path:      fmt.Sprintf("src/f%05d.go", i),
			StartLine: i%100 + 1, EndLine: i%100 + 1,
			Severity: finding.SeverityLow, Category: finding.CategoryStyle,
			Title:        fmt.Sprintf("finding %d", i),
			ExistingCode: strconv.Itoa(i),
		})
	}
	got := renderToString(t, "sarif", report.RunResult{
		Status: report.StatusComplete, Findings: fs,
	})
	if count := strings.Count(got, `"ruleId":`); count != want {
		t.Errorf("results = %d, want %d", count, want)
	}
	if !strings.Contains(got, `"uri": "src/f00000.go"`) {
		t.Error("first sorted result missing")
	}
	if strings.Contains(got, `"uri": "src/f25000.go"`) {
		t.Error("result beyond first 25000 leaked into output")
	}
}

// TestSARIFDefensiveUnknownCategory: category không chuẩn (không xảy ra sau
// validation upstream) vẫn render được — level warning, ruleIndex bị bỏ.
func TestSARIFDefensiveUnknownCategory(t *testing.T) {
	doc := decodeSARIF(t, renderToString(t, "sarif", report.RunResult{
		Status: report.StatusComplete,
		Findings: []finding.Finding{{
			Path: "a.go", StartLine: 1, EndLine: 1,
			Severity: finding.Severity("blocker"), Category: finding.Category("spelling"),
			Title: "weird", Message: "m", ExistingCode: "x",
		}},
	}))
	r := doc.Runs[0].Results[0]
	if r.Level != "warning" {
		t.Errorf("unknown severity level = %q, want warning", r.Level)
	}
	if r.RuleIndex != nil {
		t.Errorf("unknown category ruleIndex = %d, want nil", *r.RuleIndex)
	}
	if r.RuleID != "ecoma-cr/spelling" {
		t.Errorf("ruleId = %q", r.RuleID)
	}
}
