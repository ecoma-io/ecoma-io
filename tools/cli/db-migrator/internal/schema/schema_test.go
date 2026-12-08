package schema

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func mustParse(t *testing.T, data string) Schema {
	t.Helper()
	s, err := Parse([]byte(data))
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	return s
}

func sampleSchema(t *testing.T) Schema {
	t.Helper()
	return mustParse(t, `{
		"formatVersion": 1,
		"tables": [
			{"name": "users", "columns": [
				{"name": "id", "type": "uuid", "primaryKey": true},
				{"name": "email", "type": "text", "unique": true}
			]},
			{"name": "orders", "columns": [
				{"name": "id", "type": "uuid", "primaryKey": true},
				{"name": "user_id", "type": "uuid"}
			]}
		]
	}`)
}

func TestParseRejectsMissingFormatVersion(t *testing.T) {
	_, err := Parse([]byte(`{"tables": []}`))
	if err == nil || !strings.Contains(err.Error(), "missing formatVersion") {
		t.Fatalf("want missing formatVersion error, got %v", err)
	}
}

func TestParseRejectsUnsupportedFormatVersion(t *testing.T) {
	for _, v := range []string{"0", "2"} {
		_, err := Parse([]byte(`{"formatVersion": ` + v + `, "tables": []}`))
		if err == nil || !strings.Contains(err.Error(), "unsupported formatVersion") {
			t.Fatalf("formatVersion %s: want unsupported error, got %v", v, err)
		}
	}
}

func TestParseRejectsMissingTables(t *testing.T) {
	_, err := Parse([]byte(`{"formatVersion": 1}`))
	if err == nil || !strings.Contains(err.Error(), "missing tables") {
		t.Fatalf("want missing tables error, got %v", err)
	}
}

func TestParseAcceptsMetadataButNeverSerializesIt(t *testing.T) {
	s := mustParse(t, `{"formatVersion": 1, "metadata": {"generatedAt": "2026-01-01"}, "tables": []}`)
	b, err := Canonical(s)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "metadata") || strings.Contains(string(b), "generatedAt") {
		t.Fatalf("metadata leaked into canonical bytes: %s", b)
	}
}

func TestParseRejectsUnknownFields(t *testing.T) {
	_, err := Parse([]byte(`{"formatVersion": 1, "tables": [], "tabels": []}`))
	if err == nil || !strings.Contains(err.Error(), "unknown field") {
		t.Fatalf("want unknown field error, got %v", err)
	}
}

func TestParseRejectsDuplicateJSONKeys(t *testing.T) {
	_, err := Parse([]byte(`{"formatVersion": 1, "tables": [], "tables": [{"name":"x","columns":[{"name":"y","type":"text"}]}]}`))
	if err == nil || !strings.Contains(err.Error(), "duplicate JSON key") {
		t.Fatalf("want duplicate key error, got %v", err)
	}
	nested := `{"formatVersion": 1, "tables": [{"name":"users","columns":[{"name":"id","type":"text","type":"int"}]}]}`
	if _, err := Parse([]byte(nested)); err == nil || !strings.Contains(err.Error(), "duplicate JSON key") {
		t.Fatalf("nested duplicate key: want error, got %v", err)
	}
}

func TestDecodeStrictRejectsDuplicateKeysOutsideSchema(t *testing.T) {
	var v struct {
		A int `json:"a"`
	}
	err := DecodeStrict([]byte(`{"a": 1, "a": 2}`), &v, false)
	if err == nil || !strings.Contains(err.Error(), "duplicate JSON key") {
		t.Fatalf("want duplicate key error, got %v", err)
	}
}

func TestValidateRejectsInvalidDefinitions(t *testing.T) {
	cases := map[string]string{
		"duplicate table":         `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"int"}]},{"name":"users","columns":[{"name":"id","type":"int"}]}]}`,
		"shadow collision":        `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"int"}]},{"name":"___users","columns":[{"name":"id","type":"int"}]}]}`,
		"duplicate column":        `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"int"},{"name":"id","type":"int"}]}]}`,
		"shadow column collision": `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"email","type":"int"},{"name":"___email","type":"int"}]}]}`,
		"empty table":             `{"formatVersion":1,"tables":[{"name":"users","columns":[]}]}`,
		"bad identifier":          `{"formatVersion":1,"tables":[{"name":"Users","columns":[{"name":"id","type":"int"}]}]}`,
		"leading underscore":      `{"formatVersion":1,"tables":[{"name":"_users","columns":[{"name":"id","type":"int"}]}]}`,
		"double underscore":       `{"formatVersion":1,"tables":[{"name":"__users","columns":[{"name":"id","type":"int"}]}]}`,
		"quadruple underscore":    `{"formatVersion":1,"tables":[{"name":"____users","columns":[{"name":"id","type":"int"}]}]}`,
		"shadow uppercase":        `{"formatVersion":1,"tables":[{"name":"___Users","columns":[{"name":"id","type":"int"}]}]}`,
		"bad column identifier":   `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id x","type":"int"}]}]}`,
		"bad type":                `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"varchar2"}]}]}`,
		"empty type":              `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":""}]}]}`,
	}
	for name, doc := range cases {
		if _, err := Parse([]byte(doc)); err == nil {
			t.Errorf("%s: want error, got nil", name)
		}
	}
}

func TestValidateAcceptsShadowNames(t *testing.T) {
	s := mustParse(t, `{"formatVersion":1,"tables":[{"name":"___users","columns":[{"name":"___email","type":"text"}]}]}`)
	if err := Validate(s); err != nil {
		t.Fatalf("shadow names must validate: %v", err)
	}
}

func TestCanonicalIsDeterministicRegardlessOfInputOrder(t *testing.T) {
	a := sampleSchema(t)
	b := mustParse(t, `{
		"formatVersion": 1,
		"tables": [
			{"name": "orders", "columns": [
				{"name": "user_id", "type": "uuid"},
				{"name": "id", "type": "uuid", "primaryKey": true}
			]},
			{"name": "users", "columns": [
				{"name": "email", "type": "text", "unique": true},
				{"name": "id", "type": "uuid", "primaryKey": true}
			]}
		]
	}`)
	ba, err := Canonical(a)
	if err != nil {
		t.Fatal(err)
	}
	bb, err := Canonical(b)
	if err != nil {
		t.Fatal(err)
	}
	if string(ba) != string(bb) {
		t.Fatalf("canonical bytes differ:\n%s\n%s", ba, bb)
	}
	ca, _ := Checksum(a)
	cb, _ := Checksum(b)
	if ca != cb {
		t.Fatalf("checksums differ: %s vs %s", ca, cb)
	}
}

func TestEmptySchemaCanonicalForm(t *testing.T) {
	b, err := Canonical(Schema{FormatVersion: FormatVersion, Tables: []Table{}})
	if err != nil {
		t.Fatal(err)
	}
	if string(b) != `{"formatVersion":1,"tables":[]}` {
		t.Fatalf("unexpected canonical empty schema: %s", b)
	}
}

func TestArtifactRoundTrip(t *testing.T) {
	dir := t.TempDir()
	s := sampleSchema(t)
	fileSum, err := WriteArtifacts(s, dir)
	if err != nil {
		t.Fatal(err)
	}
	// #nosec G304 -- Why: đường dẫn test ghép từ t.TempDir() và tên artifact
	// hằng số; Safety: file chỉ tồn tại trong vòng đời test; Scope: đúng một
	// lời gọi ReadFile.
	raw, err := os.ReadFile(filepath.Join(dir, ArtifactName))
	if err != nil {
		t.Fatal(err)
	}
	if fileSum != ChecksumBytes(raw) {
		t.Fatalf("WriteArtifacts checksum %s does not match artifact bytes digest %s", fileSum, ChecksumBytes(raw))
	}
	canonical, _ := Canonical(s)
	if string(raw) != string(canonical)+"\n" {
		t.Fatalf("artifact bytes are not canonical+LF: %q", raw)
	}
	got, err := ReadArtifacts(dir)
	if err != nil {
		t.Fatalf("ReadArtifacts: %v", err)
	}
	sum, _ := Checksum(s)
	gotSum, _ := Checksum(got)
	if sum != gotSum {
		t.Fatalf("round-trip checksum mismatch: %s vs %s", sum, gotSum)
	}
}

func TestReadArtifactsRejectsTamperedArtifact(t *testing.T) {
	dir := t.TempDir()
	if _, err := WriteArtifacts(sampleSchema(t), dir); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, ArtifactName)
	// #nosec G304 -- Why: đường dẫn test ghép từ t.TempDir() và tên artifact
	// hằng số; Safety: file chỉ tồn tại trong vòng đời test; Scope: đúng một
	// lời gọi ReadFile.
	raw, _ := os.ReadFile(path)
	// #nosec G703 -- Why: path đến từ t.TempDir() của framework test; Safety:
	// thư mục chỉ tồn tại trong vòng đời test; Scope: đúng một lời gọi.
	if err := os.WriteFile(path, append(raw, byte(0x20)), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadArtifacts(dir); err == nil || !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("want checksum mismatch, got %v", err)
	}
}

func TestReadArtifactsRejectsBadChecksumFileGrammar(t *testing.T) {
	valid := `{"formatVersion":1,"tables":[]}`
	cases := map[string]string{
		"uppercase hex":    strings.ToUpper(ChecksumBytes([]byte(valid))) + "  schema.json\n",
		"missing filename": ChecksumBytes([]byte(valid)) + "\n",
		"single space":     ChecksumBytes([]byte(valid)) + " schema.json\n",
		"wrong filename":   ChecksumBytes([]byte(valid)) + "  other.json\n",
		"two lines":        ChecksumBytes([]byte(valid)) + "  schema.json\nzz  schema.json\n",
		"missing LF":       ChecksumBytes([]byte(valid)) + "  schema.json",
		"not hex":          "xyz  schema.json\n",
		"binary marker":    ChecksumBytes([]byte(valid)) + " *schema.json\n",
	}
	for name, content := range cases {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, ArtifactName), []byte(valid), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, ChecksumFileName), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := ReadArtifacts(dir); err == nil || !strings.Contains(err.Error(), ChecksumFileName) {
			t.Errorf("%s: want checksum-file error, got %v", name, err)
		}
	}
}

func TestVerifyArtifactPair(t *testing.T) {
	body := []byte(`{"formatVersion":1,"tables":[]}`)
	sum := ChecksumBytes(body)
	sha := []byte(sum + "  schema.json\n")
	if _, err := VerifyArtifactPair(body, sha); err != nil {
		t.Fatalf("valid pair must verify: %v", err)
	}
	if _, err := VerifyArtifactPair([]byte(`{"formatVersion":1,"tables":[]}`), []byte(strings.Repeat("0", 64)+"  schema.json\n")); err == nil || !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("want mismatch, got %v", err)
	}
}

func TestShadowHelpers(t *testing.T) {
	if IsShadow("users") || !IsShadow("___users") {
		t.Fatal("IsShadow is wrong")
	}
	if ShadowName("email") != "___email" {
		t.Fatal("ShadowName is wrong")
	}
	orig, err := OriginalName("___email")
	if err != nil || orig != "email" {
		t.Fatalf("OriginalName: %q %v", orig, err)
	}
	for _, bad := range []string{"users", "_email", "__email", "____email", "___Email", "___"} {
		if _, err := OriginalName(bad); err == nil {
			t.Errorf("OriginalName(%q): want error", bad)
		}
	}
	if LogicalID("___users") != "users" || LogicalID("users") != "users" {
		t.Fatal("LogicalID is wrong")
	}
}
