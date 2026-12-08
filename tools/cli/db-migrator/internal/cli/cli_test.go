package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

func run(t *testing.T, args ...string) (int, string, string) {
	t.Helper()
	var stdout, stderr bytes.Buffer
	code := Run(args, &stdout, &stderr)
	return code, stdout.String(), stderr.String()
}

func writeCandidate(t *testing.T, dir, name string, s schema.Schema) string {
	t.Helper()
	data, err := schema.Canonical(s)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func usersSchema() schema.Schema {
	return schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{{
		Name: "users",
		Columns: []schema.Column{
			{Name: "id", Type: "uuid", PrimaryKey: true},
			{Name: "email", Type: "text"},
		},
	}}}
}

func usersNoEmailSchema() schema.Schema {
	return schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{{
		Name: "users",
		Columns: []schema.Column{
			{Name: "id", Type: "uuid", PrimaryKey: true},
		},
	}}}
}

func TestBuildWritesArtifacts(t *testing.T) {
	dir := t.TempDir()
	cand := writeCandidate(t, dir, "cand.json", usersSchema())
	out := filepath.Join(dir, "artifacts")

	code, stdout, _ := run(t, "build", "--schema", cand, "--out", out)
	if code != 0 {
		t.Fatalf("build exit %d: %s", code, stdout)
	}
	if _, err := schema.ReadArtifacts(out); err != nil {
		t.Fatalf("artifacts unreadable: %v", err)
	}
	if !strings.Contains(stdout, "checksum ") {
		t.Fatalf("build must print the checksum: %s", stdout)
	}

	code, _, stderr := run(t, "build")
	if code != 2 || !strings.Contains(stderr, "--schema is required") {
		t.Fatalf("missing --schema must be usage error: %d %s", code, stderr)
	}
	code, _, _ = run(t, "build", "--schema", filepath.Join(dir, "missing.json"))
	if code != 1 {
		t.Fatalf("missing candidate file must be runtime error: %d", code)
	}
}

func TestLintBaselineOptionsAndFindings(t *testing.T) {
	dir := t.TempDir()
	base := filepath.Join(dir, "base")
	cand := writeCandidate(t, dir, "cand.json", usersSchema())
	code, _, _ := run(t, "build", "--schema", cand, "--out", base)
	if code != 0 {
		t.Fatal("seed build failed")
	}

	code, stdout, _ := run(t, "lint", "--schema", cand, "--base", base)
	if code != 0 || !strings.Contains(stdout, "no lifecycle findings") {
		t.Fatalf("identical lint must be clean: %d %s", code, stdout)
	}

	code, _, stderr := run(t, "lint", "--schema", cand)
	if code != 2 || !strings.Contains(stderr, "exactly one of") {
		t.Fatalf("no baseline choice must be usage error: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "lint", "--schema", cand, "--base", base, "--no-baseline")
	if code != 2 {
		t.Fatalf("two baseline choices must be usage error: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "lint", "--schema", cand, "--base-release", "v1.0.0")
	if code != 2 || !strings.Contains(stderr, "--repo owner/name is required") {
		t.Fatalf("base-release without repo must be usage error: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "lint", "--schema", cand, "--base-release", "v1.0.0", "--repo", "o/r", "--adapter", "bogus")
	if code != 2 || !strings.Contains(stderr, "unknown adapter") {
		t.Fatalf("unknown adapter must be usage error: %d %s", code, stderr)
	}

	code, stdout, _ = run(t, "lint", "--schema", cand, "--no-baseline")
	if code != 0 || !strings.Contains(stdout, "baseline gate skipped") {
		t.Fatalf("--no-baseline lint: %d %s", code, stdout)
	}
}

func TestLintBreakingAndViolationSemantics(t *testing.T) {
	dir := t.TempDir()
	base := filepath.Join(dir, "base")
	baseSeed := writeCandidate(t, dir, "base.json", usersSchema())
	code, _, _ := run(t, "build", "--schema", baseSeed, "--out", base)
	if code != 0 {
		t.Fatal("seed build failed")
	}
	violationPath := writeCandidate(t, dir, "raw-delete.json", usersNoEmailSchema())
	code, stdout, _ := run(t, "lint", "--schema", violationPath, "--base", base)
	if code != 1 || !strings.Contains(stdout, "BREAKING delete-without-shadow-delete") {
		t.Fatalf("raw delete must fail lint as breaking: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "lint", "--schema", violationPath, "--base", base, "--allow-breaking")
	if code != 0 || !strings.Contains(stdout, "downgraded by --allow-breaking") {
		t.Fatalf("--allow-breaking must downgrade raw delete: %d %s", code, stdout)
	}
	violation := schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{{
		Name: "___users",
		Columns: []schema.Column{
			{Name: "id", Type: "uuid", PrimaryKey: true},
		},
	}}}
	emptyPath := writeCandidate(t, dir, "empty.json", schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{}})
	base2 := filepath.Join(dir, "base2")
	if code, _, e := run(t, "build", "--schema", emptyPath, "--out", base2); code != 0 {
		t.Fatalf("empty build failed: %s", e)
	}
	unknownShadowPath := writeCandidate(t, dir, "unknown-shadow.json", violation)
	code, stdout, _ = run(t, "lint", "--schema", unknownShadowPath, "--base", base2)
	if code != 1 || !strings.Contains(stdout, "VIOLATION") {
		t.Fatalf("unknown shadow must fail lint as violation: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "lint", "--schema", unknownShadowPath, "--base", base2, "--allow-breaking")
	if code != 1 {
		t.Fatalf("--allow-breaking must not rescue violations: %d %s", code, stdout)
	}

	changed := writeCandidate(t, dir, "changed.json", func() schema.Schema {
		s := usersSchema()
		s.Tables[0].Columns[1].Type = "bigint"
		return s
	}())
	code, stdout, _ = run(t, "lint", "--schema", changed, "--base", base)
	if code != 1 || !strings.Contains(stdout, "BREAKING") {
		t.Fatalf("breaking must fail lint: %d %s", code, stdout)
	}
	if !strings.Contains(stdout, "--allow-breaking") {
		t.Fatalf("breaking refusal must hint the flag: %s", stdout)
	}
	code, stdout, _ = run(t, "lint", "--schema", changed, "--base", base, "--allow-breaking")
	if code != 0 || !strings.Contains(stdout, "downgraded by --allow-breaking") {
		t.Fatalf("--allow-breaking must downgrade breaking: %d %s", code, stdout)
	}
}

func TestPlanMigrateStatusHappyPath(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "state.json")
	mdir := filepath.Join(dir, "migrations")
	base := filepath.Join(dir, "artifacts")
	cand := writeCandidate(t, dir, "cand.json", usersSchema())
	if code, _, e := run(t, "build", "--schema", cand, "--out", base); code != 0 {
		t.Fatalf("seed build failed: %s", e)
	}

	code, stdout, _ := run(t, "plan", "--schema", cand, "--base", base, "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "planned 0001_create-users") {
		t.Fatalf("plan: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "migrate", "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "applied 0001") {
		t.Fatalf("migrate: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "status", "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "0001_create-users applied-ok") || !strings.Contains(stdout, "clean") {
		t.Fatalf("status: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "plan", "--schema", cand, "--base", base, "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "no schema difference") {
		t.Fatalf("replan without diff: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "migrate", "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "no pending migration") {
		t.Fatalf("idempotent migrate: %d %s", code, stdout)
	}
}

func TestPlanWithoutBaselineAndHistoryIsRefused(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "state.json")
	mdir := filepath.Join(dir, "migrations")
	cand := writeCandidate(t, dir, "cand.json", usersSchema())
	code, _, stderr := run(t, "plan", "--schema", cand, "--no-baseline", "--db", dbPath, "--migrations", mdir)
	if code != 0 {
		t.Fatalf("first bootstrap plan must succeed: %d %s", code, stderr)
	}
	if code, _, stderr = run(t, "migrate", "--db", dbPath, "--migrations", mdir); code != 0 {
		t.Fatalf("seed migrate failed: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "plan", "--schema", cand, "--no-baseline", "--db", dbPath, "--migrations", mdir)
	if code != 1 || !strings.Contains(stderr, "empty history") {
		t.Fatalf("no-baseline after apply must be refused: %d %s", code, stderr)
	}
}

func TestPartialLifecycleThroughCLI(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "state.json")
	mdir := filepath.Join(dir, "migrations")
	cand := writeCandidate(t, dir, "cand.json", usersSchema())
	code, _, stderr := run(t, "plan", "--schema", cand, "--no-baseline", "--db", dbPath, "--migrations", mdir)
	if code != 0 {
		t.Fatalf("seed plan failed: %d %s", code, stderr)
	}

	code, _, stderr = run(t, "migrate", "--fail-on", "bogus", "--db", dbPath, "--migrations", mdir)
	if code != 2 {
		t.Fatalf("bad --fail-on must be usage error: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "migrate", "--fail-on", "1:0", "--db", dbPath, "--migrations", mdir)
	if code != 2 {
		t.Fatalf("op index 0 must be usage error: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "migrate", "--fail-on", "1:1", "--acknowledge-partial", "1", "--db", dbPath, "--migrations", mdir)
	if code != 2 {
		t.Fatalf("conflicting flags must be usage error: %d %s", code, stderr)
	}

	code, _, stderr = run(t, "migrate", "--fail-on", "1:1", "--db", dbPath, "--migrations", mdir)
	if code != 1 || !strings.Contains(stderr, "partial state recorded") {
		t.Fatalf("injected failure: %d %s", code, stderr)
	}
	code, stdout, _ := run(t, "status", "--db", dbPath, "--migrations", mdir)
	if code != 1 || !strings.Contains(stdout, "partial") {
		t.Fatalf("status must report partial: %d %s", code, stdout)
	}
	code, _, stderr = run(t, "migrate", "--acknowledge-partial", "2", "--db", dbPath, "--migrations", mdir)
	if code != 1 || !strings.Contains(stderr, "belongs to migration 0001") {
		t.Fatalf("wrong ack sequence: %d %s", code, stderr)
	}
	code, stdout, _ = run(t, "migrate", "--acknowledge-partial", "1", "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "acknowledged partial migration 0001") {
		t.Fatalf("ack: %d %s", code, stdout)
	}

	code, stdout, _ = run(t, "plan", "--schema", cand, "--no-baseline", "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "planned 0001_") {
		t.Fatalf("replan must reuse sequence 0001: %d %s", code, stdout)
	}
	code, stdout, _ = run(t, "migrate", "--db", dbPath, "--migrations", mdir)
	if code != 0 || !strings.Contains(stdout, "applied 0001") {
		t.Fatalf("retry after ack: %d %s", code, stdout)
	}
	code, _, _ = run(t, "status", "--db", dbPath, "--migrations", mdir)
	if code != 0 {
		t.Fatalf("workspace must be clean after recovery")
	}
}

func TestSlugAndCommandValidation(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "state.json")
	mdir := filepath.Join(dir, "migrations")
	cand := writeCandidate(t, dir, "cand.json", usersSchema())

	code, _, stderr := run(t, "plan", "--schema", cand, "--no-baseline", "--slug", "Bad_Slug", "--db", dbPath, "--migrations", mdir)
	if code != 2 || !strings.Contains(stderr, "--slug must match") {
		t.Fatalf("invalid slug: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "nonsense")
	if code != 2 || !strings.Contains(stderr, "unknown command") {
		t.Fatalf("unknown command: %d %s", code, stderr)
	}
}

func TestBaselineOptionValidationMatrix(t *testing.T) {
	dir := t.TempDir()
	base := filepath.Join(dir, "base")
	cand := writeCandidate(t, dir, "cand.json", usersSchema())
	if code, _, e := run(t, "build", "--schema", cand, "--out", base); code != 0 {
		t.Fatalf("seed build failed: %s", e)
	}

	code, _, stderr := run(t, "lint", "--schema", cand, "--base", base, "--adapter", "bogus")
	if code != 2 || !strings.Contains(stderr, "unknown adapter") {
		t.Fatalf("adapter must be validated on the --base path too: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "lint", "--schema", cand, "--candidate-version", "not-semver", "--repo", "o/r")
	if code != 2 || !strings.Contains(stderr, "--candidate-version must be a valid SemVer tag") {
		t.Fatalf("candidate-version grammar: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "lint", "--schema", cand, "--base", base, "--candidate-version", "v1.0.0")
	if code != 2 || !strings.Contains(stderr, "cannot be combined") {
		t.Fatalf("candidate-version with an explicit choice: %d %s", code, stderr)
	}
	code, _, stderr = run(t, "lint", "--schema", cand)
	if code != 2 || !strings.Contains(stderr, "or pass --repo for automatic baseline selection") {
		t.Fatalf("no choice without repo: %d %s", code, stderr)
	}
}

func TestAcknowledgeArgumentValidation(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "state.json")
	mdir := filepath.Join(dir, "migrations")

	for _, bad := range []string{"abc", "0"} {
		code, _, stderr := run(t, "migrate", "--acknowledge-partial", bad, "--db", dbPath, "--migrations", mdir)
		if code != 2 {
			t.Fatalf("--acknowledge-partial %q must be a usage error: %d %s", bad, code, stderr)
		}
	}
	code, _, stderr := run(t, "migrate", "--acknowledge-partial", "1", "--db", dbPath, "--migrations", mdir)
	if code != 1 || !strings.Contains(stderr, "no partial execution recorded") {
		t.Fatalf("acknowledge without a partial marker must be a runtime error: %d %s", code, stderr)
	}
}
