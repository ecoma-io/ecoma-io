package migration

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/cli/db-migrator/internal/lifecycle"
	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

func testSchema(t *testing.T, tables ...schema.Table) schema.Schema {
	t.Helper()
	s := schema.Schema{FormatVersion: schema.FormatVersion, Tables: tables}
	if err := schema.Validate(s); err != nil {
		t.Fatalf("invalid test schema: %v", err)
	}
	return s
}

func usersTable(t *testing.T) schema.Table {
	t.Helper()
	return schema.Table{Name: "users", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
		{Name: "email", Type: "text"},
	}}
}

func sampleMigration(t *testing.T) Migration {
	t.Helper()
	result := testSchema(t, usersTable(t))
	return Migration{
		FormatVersion:   MigrationFormatVersion,
		ID:              "0001",
		Slug:            "create-users",
		Ops:             []Op{{Kind: OpCreateTable, Table: "users", Columns: result.Tables[0].Columns}},
		ResultingSchema: result,
	}
}

func TestMigrationChecksumIsDeterministicAndOrderSensitive(t *testing.T) {
	a := sampleMigration(t)
	b := sampleMigration(t)
	sa, err := a.Checksum()
	if err != nil {
		t.Fatal(err)
	}
	sb, err := b.Checksum()
	if err != nil {
		t.Fatal(err)
	}
	if sa != sb {
		t.Fatalf("identical migrations must have identical checksums: %s vs %s", sa, sb)
	}
	a.Ops = nil
	sc, err := a.Checksum()
	if err != nil {
		t.Fatal(err)
	}
	if sc == sa {
		t.Fatal("changing ops must change the checksum")
	}
}

func TestMigrationFileRoundTripAndTamperDetection(t *testing.T) {
	dir := t.TempDir()
	m := sampleMigration(t)
	if err := WriteMigration(dir, m); err != nil {
		t.Fatal(err)
	}
	loaded, err := LoadMigrations(dir)
	if err != nil {
		t.Fatalf("LoadMigrations: %v", err)
	}
	if len(loaded) != 1 || loaded[0].ID != m.ID || loaded[0].Slug != m.Slug || len(loaded[0].Ops) != 1 {
		t.Fatalf("unexpected load result: %+v", loaded)
	}

	path := filepath.Join(dir, m.FileName())
	// #nosec G304 -- Why: path ghép từ dir test t.TempDir() và tên file do
	// chính test sinh ra; Safety: không có nguồn dữ liệu ngoài test; Scope:
	// đúng một lời gọi ReadFile trong test này.
	raw, _ := os.ReadFile(path)
	tampered := strings.Replace(string(raw), `"create_table"`, `"drop_table"`, 1)
	// #nosec G703 -- Why: path đến từ t.TempDir() của framework test; Safety:
	// đường dẫn chỉ tồn tại trong vòng đời test; Scope: đúng một lời gọi.
	if err := os.WriteFile(path, []byte(tampered), 0o600); err != nil {
		t.Fatal(err)
	}
	_, err = LoadMigrations(dir)
	if err == nil || !strings.Contains(err.Error(), "modified after planning") {
		t.Fatalf("want tamper detection, got %v", err)
	}
}

func TestLoadMigrationsRejectsForeignFilesAndDuplicates(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "README.txt"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadMigrations(dir); err == nil || !strings.Contains(err.Error(), "does not match") {
		t.Fatalf("want foreign-file rejection, got %v", err)
	}

	dir = t.TempDir()
	m := sampleMigration(t)
	if err := WriteMigration(dir, m); err != nil {
		t.Fatal(err)
	}
	dup := m
	dup.Slug = "other"
	if err := WriteMigration(dir, dup); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadMigrations(dir); err == nil || !strings.Contains(err.Error(), "duplicate migration id") {
		t.Fatalf("want duplicate id rejection, got %v", err)
	}
}

func TestValidateMigrationShape(t *testing.T) {
	bad := []Migration{
		{FormatVersion: 2, ID: "0001", Slug: "x", ResultingSchema: testSchema(t, usersTable(t))},
		{FormatVersion: 1, ID: "1", Slug: "x", ResultingSchema: testSchema(t, usersTable(t))},
		{FormatVersion: 1, ID: "0001", Slug: "Bad_Slug", ResultingSchema: testSchema(t, usersTable(t))},
		{FormatVersion: 1, ID: "0001", Slug: "x", ResultingSchema: schema.Schema{FormatVersion: 99}},
	}
	for i, m := range bad {
		if err := validateMigrationShape(m); err == nil {
			t.Errorf("case %d: want error", i)
		}
	}
}

func TestDeriveSlug(t *testing.T) {
	cases := []struct {
		op   Op
		want string
	}{
		{Op{Kind: OpCreateTable, Table: "users"}, "create-users"},
		{Op{Kind: OpAddColumn, Column: "email"}, "add-email"},
		{Op{Kind: OpShadowMarkColumn, Column: "___email"}, "shadow-mark-email"},
		{Op{Kind: OpShadowRestoreTable, Table: "___legacy"}, "shadow-restore-legacy"},
		{Op{Kind: OpDropColumn, Column: "___email"}, "drop-email"},
	}
	for _, tc := range cases {
		if got := deriveSlug(tc.op); got != tc.want {
			t.Errorf("deriveSlug(%s): want %q, got %q", tc.op.Kind, tc.want, got)
		}
	}
}

func TestSeqNumber(t *testing.T) {
	if seqNumber("0042") != 42 || seqNumber("0001") != 1 {
		t.Fatal("seqNumber is wrong")
	}
}

func TestCompileOpsTracksPhysicalNamesThroughShadowStates(t *testing.T) {
	state := testSchema(t, usersTable(t))
	marked := schema.Table{Name: "___users", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
		{Name: "___email", Type: "text"},
		{Name: "phone", Type: "text"},
	}}
	cand := testSchema(t, marked)
	changes := lifecycle.Diff(state, cand)
	ops, err := CompileOps(changes, state, cand)
	if err != nil {
		t.Fatalf("CompileOps: %v", err)
	}
	wantKinds := []OpKind{OpShadowMarkTable, OpShadowMarkColumn, OpAddColumn}
	if len(ops) != len(wantKinds) {
		t.Fatalf("want %d ops, got %+v", len(wantKinds), ops)
	}
	for i, k := range wantKinds {
		if ops[i].Kind != k {
			t.Fatalf("op %d: want %s, got %s", i, k, ops[i].Kind)
		}
	}
	if ops[1].Table != "___users" || ops[1].Column != "email" || ops[1].To != "___email" {
		t.Fatalf("column mark must target the already-marked table: %+v", ops[1])
	}
	if ops[2].Table != "___users" {
		t.Fatalf("column add must target the marked table: %+v", ops[2])
	}

	result := testSchema(t, usersTable(t))
	for _, op := range ops {
		if err := applyOp(&result, op); err != nil {
			t.Fatalf("apply %s: %v", op.Kind, err)
		}
	}
	got, err := schema.Canonical(result)
	if err != nil {
		t.Fatal(err)
	}
	want, err := schema.Canonical(cand)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("applying ops must reach the candidate:\n got %s\nwant %s", got, want)
	}
}

func TestLoadMigrationsRejectsShapeInvalidFileWithValidChecksum(t *testing.T) {
	dir := t.TempDir()
	forged := sampleMigration(t)
	forged.FormatVersion = 99
	sum, err := forged.Checksum()
	if err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(migrationFile{Checksum: sum, Migration: forged})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, forged.FileName()), append(data, '\n'), 0o600); err != nil {
		t.Fatal(err)
	}

	_, err = LoadMigrations(dir)
	if err == nil || !strings.Contains(err.Error(), "unsupported formatVersion 99") {
		t.Fatalf("checksum-valid but shape-invalid file must be refused, got %v", err)
	}
}
