package output

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"strconv"
	"strings"
	"unicode/utf16"

	"ecoma.io/tools/cli/code-review/internal/finding"
	"ecoma.io/tools/cli/code-review/internal/report"
)

// Các hằng số nhận diện tool trong SARIF: informationUri là placeholder
// ổn định; schema URI là giá trị $schema chuẩn của SARIF 2.1.0 (chỉ là
// định danh, không fetch).
const (
	sarifSchemaURI = "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json"
	toolName       = "ecoma-code-review"
	informationURI = "https://github.com/ecoma-io"
)

// maxSARIFResults là giới hạn số result mỗi run của GitHub Code Scanning.
// Vượt quá thì cắt sau khi sắp xếp (deterministic, giữ 25000 result đầu):
// SARIF không có kênh cảnh báo mức run mà ta kiểm soát được, nên caller
// phải tự ghi nhận việc cắt vào RunResult.Warnings nếu cần.
const maxSARIFResults = 25000

// sarifRenderer xuất RunResult thành một SARIF log 2.1.0 với đúng một run.
type sarifRenderer struct{}

// Các struct dưới đây mô tả đúng và chỉ những field ta phát ra; thứ tự
// field theo khai báo để output ổn định byte-for-byte.
type sarifLog struct {
	Schema  string     `json:"$schema"`
	Version string     `json:"version"`
	Runs    []sarifRun `json:"runs"`
}

type sarifRun struct {
	Tool        sarifTool         `json:"tool"`
	Invocations []sarifInvocation `json:"invocations"`
	Properties  sarifRunProps     `json:"properties"`
	Results     []sarifResult     `json:"results"`
}

type sarifTool struct {
	Driver sarifDriver `json:"driver"`
}

type sarifDriver struct {
	Name           string      `json:"name"`
	InformationURI string      `json:"informationUri"`
	Rules          []sarifRule `json:"rules"`
}

type sarifRule struct {
	ID               string       `json:"id"`
	ShortDescription sarifMessage `json:"shortDescription"`
	FullDescription  sarifMessage `json:"fullDescription"`
	Help             sarifMessage `json:"help"`
}

type sarifMessage struct {
	Text string `json:"text"`
}

// sarifInvocation chỉ mang executionSuccessful — cố ý không có
// commandLine/workingDirectory/environmentVariables để không lộ thông tin
// môi trường chạy.
type sarifInvocation struct {
	ExecutionSuccessful bool `json:"executionSuccessful"`
}

type sarifRunProps struct {
	Status string `json:"status"`
}

type sarifResult struct {
	RuleID              string                   `json:"ruleId"`
	RuleIndex           *int                     `json:"ruleIndex,omitempty"`
	Level               string                   `json:"level"`
	Message             sarifMessage             `json:"message"`
	Locations           []sarifLocation          `json:"locations"`
	PartialFingerprints sarifPartialFingerprints `json:"partialFingerprints"`
}

type sarifLocation struct {
	PhysicalLocation sarifPhysicalLocation `json:"physicalLocation"`
}

type sarifPhysicalLocation struct {
	ArtifactLocation sarifArtifactLocation `json:"artifactLocation"`
	Region           sarifRegion           `json:"region"`
}

// sarifArtifactLocation: URI tương đối của repo, slash xuôi, đã
// percent-encode; cố ý không có uriBaseId hay đường dẫn tuyệt đối.
type sarifArtifactLocation struct {
	URI string `json:"uri"`
}

type sarifRegion struct {
	StartLine   int `json:"startLine"`
	EndLine     int `json:"endLine"`
	StartColumn int `json:"startColumn"`
	EndColumn   int `json:"endColumn"`
}

type sarifPartialFingerprints struct {
	PrimaryLocationLineHash string `json:"primaryLocationLineHash"`
}

// sarifRules cố định 8 rule, một rule cho mỗi category; ruleIndex
// của result là chỉ số trong mảng này.
var sarifRules = []sarifRule{
	{
		ID:               "ecoma-cr/bug",
		ShortDescription: sarifMessage{Text: "Code defect"},
		FullDescription:  sarifMessage{Text: "A defect in the changed code that produces incorrect behavior, such as a logic error, a nil dereference, or a wrong API call."},
		Help:             sarifMessage{Text: "Fix the defect in the changed lines and verify the fix with a test when the behavior is observable."},
	},
	{
		ID:               "ecoma-cr/security",
		ShortDescription: sarifMessage{Text: "Security issue"},
		FullDescription:  sarifMessage{Text: "A security weakness in the changed code, such as injection, unsafe deserialization, or a hardcoded secret."},
		Help:             sarifMessage{Text: "Fix the issue by following the secure coding practices of the language and framework involved."},
	},
	{
		ID:               "ecoma-cr/performance",
		ShortDescription: sarifMessage{Text: "Performance issue"},
		FullDescription:  sarifMessage{Text: "Changed code that is unnecessarily slow or memory hungry for the expected input size."},
		Help:             sarifMessage{Text: "Optimize when the change sits on a hot path or the inefficiency is clear; measure when in doubt."},
	},
	{
		ID:               "ecoma-cr/maintainability",
		ShortDescription: sarifMessage{Text: "Maintainability issue"},
		FullDescription:  sarifMessage{Text: "Changed code that is hard to read, change, or test, such as duplicated logic or unclear naming."},
		Help:             sarifMessage{Text: "Refactor for clarity and consistency with the surrounding code."},
	},
	{
		ID:               "ecoma-cr/style",
		ShortDescription: sarifMessage{Text: "Style issue"},
		FullDescription:  sarifMessage{Text: "Changed code that deviates from the language conventions or the repository formatting rules."},
		Help:             sarifMessage{Text: "Align the code with the project's standard formatting and naming conventions."},
	},
	{
		ID:               "ecoma-cr/test",
		ShortDescription: sarifMessage{Text: "Test issue"},
		FullDescription:  sarifMessage{Text: "A problem in the changed tests, such as a missing assertion, a test that cannot fail, or new behavior left untested."},
		Help:             sarifMessage{Text: "Strengthen the test so it exercises the behavior and fails when the behavior regresses."},
	},
	{
		ID:               "ecoma-cr/documentation",
		ShortDescription: sarifMessage{Text: "Documentation issue"},
		FullDescription:  sarifMessage{Text: "Changed documentation or comments that is inaccurate, incomplete, or misleading for the code it describes."},
		Help:             sarifMessage{Text: "Update the text to match the behavior and intent of the changed code."},
	},
	{
		ID:               "ecoma-cr/other",
		ShortDescription: sarifMessage{Text: "Other issue"},
		FullDescription:  sarifMessage{Text: "A real issue in the changed code that does not fit any other category."},
		Help:             sarifMessage{Text: "Explain the issue concretely and point to the convention or requirement the change violates."},
	},
}

var ruleIndexes = func() map[string]int {
	m := make(map[string]int, len(sarifRules))
	for i, r := range sarifRules {
		m[r.ID] = i
	}
	return m
}()

// Render dựng SARIF log (một run) và ghi ra w. Finding sắp xếp như mọi
// renderer khác; số result vượt maxSARIFResults bị cắt deterministic.
func (sarifRenderer) Render(res report.RunResult, w io.Writer) error {
	fs := sortedFindings(res.Findings)
	if len(fs) > maxSARIFResults {
		fs = fs[:maxSARIFResults]
	}
	seen := make(map[string]int, len(fs))
	results := make([]sarifResult, 0, len(fs))
	for _, f := range fs {
		results = append(results, newSARIFResult(f, seen))
	}
	log := sarifLog{
		Schema:  sarifSchemaURI,
		Version: "2.1.0",
		Runs: []sarifRun{{
			Tool: sarifTool{Driver: sarifDriver{
				Name:           toolName,
				InformationURI: informationURI,
				Rules:          sarifRules,
			}},
			Invocations: []sarifInvocation{{ExecutionSuccessful: runSuccessful(res.Status)}},
			Properties:  sarifRunProps{Status: string(res.Status)},
			Results:     results,
		}},
	}
	b, err := json.MarshalIndent(log, "", "  ")
	if err != nil {
		// Struct thuần data không thể fail; wrap chỉ để error chain đầy đủ.
		return fmt.Errorf("marshal sarif log: %w", err)
	}
	b = append(b, '\n')
	if _, err := w.Write(b); err != nil {
		return fmt.Errorf("write sarif output: %w", err)
	}
	return nil
}

// newSARIFResult dựng một result; seen đếm số result trước đó cùng hash
// trong run để gán occurrence 1-based cho primaryLocationLineHash.
func newSARIFResult(f finding.Finding, seen map[string]int) sarifResult {
	// message.text chỉ chứa nội dung finding, không có prompt nội bộ,
	// output tool hay secret nào.
	text := f.Title
	if f.Message != "" {
		text += "\n\n" + f.Message
	}
	if f.Suggestion != "" {
		text += "\n\nSuggestion:\n" + f.Suggestion
	}
	hash := fingerprintHex(f)
	seen[hash]++
	result := sarifResult{
		RuleID:  f.RuleID(),
		Level:   levelOf(f.Severity),
		Message: sarifMessage{Text: text},
		Locations: []sarifLocation{{
			PhysicalLocation: sarifPhysicalLocation{
				ArtifactLocation: sarifArtifactLocation{URI: encodeURI(f.Path)},
				Region: sarifRegion{
					StartLine:   f.StartLine,
					EndLine:     f.EndLine,
					StartColumn: 1,
					EndColumn:   endColumnOf(f.ExistingCode),
				},
			},
		}},
		// Không phát full fingerprints: spec SARIF §3.27.16 khuyến nghị
		// producer không tự phát.
		PartialFingerprints: sarifPartialFingerprints{
			PrimaryLocationLineHash: hash + ":" + strconv.Itoa(seen[hash]),
		},
	}
	if idx, ok := ruleIndexes[f.RuleID()]; ok {
		result.RuleIndex = &idx
	}
	return result
}

// runSuccessful: invocation duy nhất thành công trừ khi status là
// partial-failed hoặc failed.
func runSuccessful(s report.Status) bool {
	return s != report.StatusPartialFailed && s != report.StatusFailed
}

// levelOf ánh xạ severity sang level SARIF: critical/high → "error",
// medium → "warning", low → "note", không bao giờ "none". Severity lạ
// không xảy ra sau validation upstream; fail-safe chọn "warning" để vẫn
// hiển thị mà không báo động giả.
func levelOf(s finding.Severity) string {
	switch s {
	case finding.SeverityCritical, finding.SeverityHigh:
		return "error"
	case finding.SeverityMedium:
		return "warning"
	case finding.SeverityLow:
		return "note"
	default:
		return "warning"
	}
}

// fingerprintHex trả về 16 hex đầu của sha256 trên path, ruleId và quote
// đã chuẩn hóa, phân tách bằng NUL để không nhập nhằng trường.
func fingerprintHex(f finding.Finding) string {
	sum := sha256.Sum256([]byte(f.Path + "\x00" + f.RuleID() + "\x00" + normalizeQuote(f.ExistingCode)))
	return hex.EncodeToString(sum[:])[:16]
}

// normalizeQuote chuẩn hóa quote cho fingerprint: mỗi dòng được trim, bỏ
// marker diff +/- đầu dòng và bỏ dòng rỗng, rồi nối lại bằng "\n" để hai
// quote chỉ khác whitespace hay marker diff cho cùng một hash.
func normalizeQuote(code string) string {
	var keep []string
	for line := range strings.SplitSeq(code, "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "+") || strings.HasPrefix(line, "-") {
			line = line[1:]
		}
		line = strings.TrimSpace(line)
		if line != "" {
			keep = append(keep, line)
		}
	}
	return strings.Join(keep, "\n")
}

// encodeURI trả về URI của path repo-relative: giữ nguyên dấu '/' phân
// segment, percent-encode từng segment theo RFC 3986 (mọi byte không phải
// unreserved ALPHA/DIGIT/'-'/'.'/'_'/'~' thành %HH hoa).
func encodeURI(p string) string {
	segs := strings.Split(p, "/")
	for i, s := range segs {
		var b strings.Builder
		for j := 0; j < len(s); j++ {
			if c := s[j]; isUnreserved(c) {
				b.WriteByte(c)
			} else {
				b.WriteByte('%')
				b.WriteByte("0123456789ABCDEF"[c>>4])
				b.WriteByte("0123456789ABCDEF"[c&0xF])
			}
		}
		segs[i] = b.String()
	}
	return strings.Join(segs, "/")
}

func isUnreserved(c byte) bool {
	switch {
	case c >= 'A' && c <= 'Z', c >= 'a' && c <= 'z', c >= '0' && c <= '9':
		return true
	case c == '-' || c == '.' || c == '_' || c == '~':
		return true
	default:
		return false
	}
}

// endColumnOf trả về endColumn (exclusive) của vùng: chiều dài UTF-16 của
// dòng cuối trong khoảng + 1. Renderer không có nội dung file nên lấy dòng
// cuối của existing_code vì anchor upstream đã đối chiếu quote với đúng các
// dòng của vùng. Ký tự ngoài BMP (astral) chiếm 2 code unit UTF-16.
func endColumnOf(existingCode string) int {
	code := strings.TrimRight(existingCode, "\n")
	last := code[strings.LastIndex(code, "\n")+1:]
	last = strings.TrimSuffix(last, "\r")
	return utf16Len(last) + 1
}

// utf16Len đếm code unit UTF-16 của chuỗi; rune ngoài BMP cần 2 unit.
func utf16Len(s string) int {
	return len(utf16.Encode([]rune(s)))
}
