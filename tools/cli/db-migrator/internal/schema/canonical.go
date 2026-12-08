package schema

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
)

// ArtifactName và ChecksumFileName là cặp artifact được phát hành.
const (
	ArtifactName      = "schema.json"
	ChecksumFileName  = "schema.sha256"
	checksumFileDelim = "  "
)

var checksumLineRe = regexp.MustCompile(`^([0-9a-f]{64})` + checksumFileDelim + regexp.QuoteMeta(ArtifactName) + `\n$`)

// schemaDoc là shape khi parse: metadata được chấp nhận nhưng bị bỏ, và
// formatVersion dùng pointer để phân biệt "thiếu" với giá trị 0.
type schemaDoc struct {
	FormatVersion *int            `json:"formatVersion"`
	Metadata      json.RawMessage `json:"metadata,omitempty"`
	Tables        []Table         `json:"tables"`
}

// Parse decode và validate schema từ JSON nguồn hoặc artifact. Bất kỳ schema
// nào đi vào hệ thống đều phải đi qua hàm này.
func Parse(data []byte) (Schema, error) {
	var doc schemaDoc
	if err := DecodeStrict(data, &doc, true); err != nil {
		return Schema{}, fmt.Errorf("parse schema: %w", err)
	}
	if doc.FormatVersion == nil {
		return Schema{}, errors.New("parse schema: missing formatVersion")
	}
	if *doc.FormatVersion != FormatVersion {
		return Schema{}, fmt.Errorf("parse schema: unsupported formatVersion %d (want %d)", *doc.FormatVersion, FormatVersion)
	}
	if doc.Tables == nil {
		return Schema{}, errors.New("parse schema: missing tables")
	}
	s := Schema{FormatVersion: *doc.FormatVersion, Tables: doc.Tables}
	if err := Validate(s); err != nil {
		return Schema{}, fmt.Errorf("invalid schema: %w", err)
	}
	return s, nil
}

// Canonical serialize schema ở dạng tối giản và ổn định: bảng và cột được sắp
// xếp theo tên, field theo thứ tự khai báo. Metadata không bao giờ xuất hiện.
func Canonical(s Schema) ([]byte, error) {
	c := Schema{FormatVersion: s.FormatVersion, Tables: make([]Table, len(s.Tables))}
	for i, t := range s.Tables {
		ct := Table{Name: t.Name, Columns: make([]Column, len(t.Columns))}
		copy(ct.Columns, t.Columns)
		sort.Slice(ct.Columns, func(a, b int) bool { return ct.Columns[a].Name < ct.Columns[b].Name })
		c.Tables[i] = ct
	}
	sort.Slice(c.Tables, func(a, b int) bool { return c.Tables[a].Name < c.Tables[b].Name })
	b, err := json.Marshal(c)
	if err != nil {
		return nil, fmt.Errorf("marshal canonical schema: %w", err)
	}
	return b, nil
}

// ChecksumBytes là SHA-256 hex của đúng các byte đưa vào.
func ChecksumBytes(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// Checksum là SHA-256 trên canonical serialization của schema.
func Checksum(s Schema) (string, error) {
	b, err := Canonical(s)
	if err != nil {
		return "", err
	}
	return ChecksumBytes(b), nil
}

// WriteArtifacts ghi cặp schema.json (canonical + LF) và schema.sha256 vào dir;
// trả về artifact checksum đã ghi (trùng nội dung schema.sha256).
func WriteArtifacts(s Schema, dir string) (string, error) {
	b, err := Canonical(s)
	if err != nil {
		return "", err
	}
	artifact := append([]byte(nil), b...)
	artifact = append(artifact, '\n')
	sum := ChecksumBytes(artifact)
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return "", fmt.Errorf("create artifact dir: %w", err)
	}
	if err := os.WriteFile(filepath.Join(dir, ArtifactName), artifact, 0o600); err != nil {
		return "", fmt.Errorf("write %s: %w", ArtifactName, err)
	}
	line := sum + checksumFileDelim + ArtifactName + "\n"
	if err := os.WriteFile(filepath.Join(dir, ChecksumFileName), []byte(line), 0o600); err != nil {
		return "", fmt.Errorf("write %s: %w", ChecksumFileName, err)
	}
	return sum, nil
}

// ReadArtifacts đọc cặp artifact từ dir, xác minh checksum theo đúng grammar
// nghiêm ngặt trước khi parse.
func ReadArtifacts(dir string) (Schema, error) {
	// #nosec G304 -- Why: dir là thư mục artifact do caller (CLI flag) cung
	// cấp, tên file là hằng số package; Safety: chỉ parse JSON và checksum,
	// không thực thi; Scope: đúng một lời gọi ReadFile cho artifact.
	artifact, err := os.ReadFile(filepath.Join(dir, ArtifactName))
	if err != nil {
		return Schema{}, fmt.Errorf("read %s: %w", ArtifactName, err)
	}
	// #nosec G304 -- Why: tương tự artifact, tên checksum file là hằng số
	// package và dir đến từ cấu hình caller; Safety: nội dung được kiểm tra
	// bằng regex grammar trước khi dùng; Scope: đúng một lời gọi ReadFile.
	sumFile, err := os.ReadFile(filepath.Join(dir, ChecksumFileName))
	if err != nil {
		return Schema{}, fmt.Errorf("read %s: %w", ChecksumFileName, err)
	}
	m := checksumLineRe.FindSubmatch(sumFile)
	if m == nil {
		return Schema{}, fmt.Errorf("invalid %s: want one line \"<64 lowercase hex>  %s\"", ChecksumFileName, ArtifactName)
	}
	if ChecksumBytes(artifact) != string(m[1]) {
		return Schema{}, fmt.Errorf("checksum mismatch for %s: file digest %s does not match content", ArtifactName, m[1])
	}
	return Parse(artifact)
}

// VerifyArtifactPair xác minh và parse một cặp artifact đã download từ release.
func VerifyArtifactPair(schemaJSON, schemaSHA []byte) (Schema, error) {
	m := checksumLineRe.FindSubmatch(schemaSHA)
	if m == nil {
		return Schema{}, fmt.Errorf("invalid %s content: want one line \"<64 lowercase hex>  %s\"", ChecksumFileName, ArtifactName)
	}
	if ChecksumBytes(schemaJSON) != string(m[1]) {
		return Schema{}, fmt.Errorf("checksum mismatch for downloaded %s", ArtifactName)
	}
	return Parse(schemaJSON)
}
