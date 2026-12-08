package migration

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

func planEnv(t *testing.T) (context.Context, *FileDB, string) {
	t.Helper()
	dir := t.TempDir()
	db, err := OpenFileDB(filepath.Join(dir, "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	return context.Background(), db, filepath.Join(dir, "migrations")
}

func dirFiles(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		names = append(names, e.Name())
	}
	return names
}

func applyPending(ctx context.Context, t *testing.T, db *FileDB, mdir string) {
	t.Helper()
	ex := &Executor{DB: db}
	if _, err := ex.Migrate(ctx, mdir, nil); err != nil {
		t.Fatalf("migrate: %v", err)
	}
}

func postsTable() schema.Table {
	return schema.Table{Name: "posts", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
	}}
}

func TestPlanAssignsSequenceAndRespectsSlug(t *testing.T) {
	ctx, db, mdir := planEnv(t)

	r1, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))})
	if err != nil {
		t.Fatalf("first plan: %v", err)
	}
	if !r1.Created || r1.Migration == nil || r1.Migration.ID != "0001" || r1.Migration.Slug != "create-users" {
		t.Fatalf("unexpected first plan: %+v", r1)
	}
	applyPending(ctx, t, db, mdir)

	second := testSchema(t, usersTable(t), postsTable())
	first := testSchema(t, usersTable(t))
	r2, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: second, Base: &first, Slug: "add-posts-table"})
	if err != nil {
		t.Fatalf("second plan: %v", err)
	}
	if r2.Migration.ID != "0002" || r2.Migration.Slug != "add-posts-table" {
		t.Fatalf("sequence/slug not honored: %+v", r2.Migration)
	}
	if len(r2.Migration.Ops) != 1 || r2.Migration.Ops[0].Kind != OpCreateTable || r2.Migration.Ops[0].Table != "posts" {
		t.Fatalf("second migration must only create posts: %+v", r2.Migration.Ops)
	}
	if r2.Migration.Ops[0].Columns[0].Name != "id" {
		t.Fatalf("create op must carry column definitions: %+v", r2.Migration.Ops[0])
	}
}

func TestPlanCompilesShadowStagesFromState(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	applyPending(ctx, t, db, mdir)

	marked := schema.Table{Name: "___users", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
		{Name: "___email", Type: "text"},
		{Name: "phone", Type: "text"},
	}}
	base := testSchema(t, usersTable(t))
	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, marked), Base: &base})
	if err != nil {
		t.Fatalf("plan shadow stage: %v", err)
	}
	wantKinds := []OpKind{OpShadowMarkTable, OpShadowMarkColumn, OpAddColumn}
	if len(r.Migration.Ops) != len(wantKinds) {
		t.Fatalf("want %d ops, got %+v", len(wantKinds), r.Migration.Ops)
	}
	for i, k := range wantKinds {
		if r.Migration.Ops[i].Kind != k {
			t.Fatalf("op %d: want %s, got %s", i, k, r.Migration.Ops[i].Kind)
		}
	}
	got, err := schema.Canonical(r.Migration.ResultingSchema)
	if err != nil {
		t.Fatal(err)
	}
	want, err := schema.Canonical(testSchema(t, marked))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("snapshot must equal candidate:\n got %s\nwant %s", got, want)
	}
}

func TestPlanRefusesFindingsAgainstBaselineAndWritesNothing(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	base := testSchema(t, usersTable(t))
	cand := testSchema(t, schema.Table{Name: "users", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
	}})

	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: cand, Base: &base})
	if err == nil || !strings.Contains(err.Error(), "decomposition into lifecycle stages is required") {
		t.Fatalf("want baseline gate refusal, got %v", err)
	}
	if len(r.Findings) == 0 {
		t.Fatal("refusal must surface findings")
	}
	if names := dirFiles(t, mdir); len(names) != 0 {
		t.Fatalf("refused plan must not write migration files, got %v", names)
	}
}

func TestPlanRefusesFindingsAgainstDatabaseState(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	boot := testSchema(t, usersTable(t))
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: boot}); err != nil {
		t.Fatal(err)
	}
	applyPending(ctx, t, db, mdir)

	empty := testSchema(t)
	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: empty, Base: &empty})
	if err == nil || !strings.Contains(err.Error(), "findings against the current database state") {
		t.Fatalf("want state gate refusal, got %v", err)
	}
	if len(r.Findings) == 0 {
		t.Fatal("refusal must surface findings")
	}
}

func TestPlanWithoutDiffWritesNothing(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	cand := testSchema(t, usersTable(t))
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: cand}); err != nil {
		t.Fatal(err)
	}
	applyPending(ctx, t, db, mdir)

	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: cand, Base: &cand})
	if err != nil {
		t.Fatalf("no-diff plan must succeed: %v", err)
	}
	if r.Created || r.Migration != nil {
		t.Fatalf("no-diff plan must not create a migration: %+v", r)
	}
	if names := dirFiles(t, mdir); len(names) != 1 {
		t.Fatalf("no-diff plan must not add files, got %v", names)
	}
}

func TestPlanBlockedByPartialMarker(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	if err := db.RecordPartial(ctx, PartialState{MigrationID: "0001", Slug: "create-users"}); err != nil {
		t.Fatal(err)
	}

	_, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))})
	if err == nil || !strings.Contains(err.Error(), "partial state") {
		t.Fatalf("want partial block, got %v", err)
	}
}

func TestPlanBlockedByStateChainDivergence(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	if err := db.SaveState(ctx, testSchema(t, usersTable(t))); err != nil {
		t.Fatal(err)
	}

	_, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))})
	if err == nil || !strings.Contains(err.Error(), "out-of-band DDL detected") {
		t.Fatalf("want state-chain refusal, got %v", err)
	}
}

func TestPlanCompilesNoOpsWhenShadowPersists(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	applyPending(ctx, t, db, mdir)

	marked := schema.Table{Name: "___users", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
		{Name: "___email", Type: "text"},
	}}
	base := testSchema(t, usersTable(t))
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, marked), Base: &base}); err != nil {
		t.Fatalf("shadow-mark plan: %v", err)
	}
	applyPending(ctx, t, db, mdir)

	same, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, marked), Base: &base})
	if err != nil {
		t.Fatalf("replanning the identical candidate with a persisted shadow must be a no-op: %v", err)
	}
	if same.Created {
		t.Fatalf("identical candidate with persisted shadow must plan nothing: %+v", same.Migration)
	}

	grown := schema.Table{Name: "___users", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
		{Name: "___email", Type: "text"},
		{Name: "phone", Type: "text"},
	}}
	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, grown), Base: &base})
	if err != nil {
		t.Fatalf("adding a column inside a shadow-marked table must plan: %v", err)
	}
	if len(r.Migration.Ops) != 1 || r.Migration.Ops[0].Kind != OpAddColumn || r.Migration.Ops[0].Table != "___users" || r.Migration.Ops[0].Column != "phone" {
		t.Fatalf("want a single add_column on the physical shadow table: %+v", r.Migration.Ops)
	}
}

func TestPlanRefusesWhilePendingMigrationsExist(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	_, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)})
	if err == nil || !strings.Contains(err.Error(), "refusing to plan while") {
		t.Fatalf("plan must refuse while a pending file exists, got %v", err)
	}
	if names := dirFiles(t, mdir); len(names) != 1 {
		t.Fatalf("refused plan must not add files, got %v", names)
	}
}

func TestPlanRefusesShadowColumnInsideAddedTable(t *testing.T) {
	ctx, db, mdir := planEnv(t)
	cand := testSchema(t, schema.Table{Name: "audit", Columns: []schema.Column{
		{Name: "id", Type: "uuid", PrimaryKey: true},
		{Name: "___data", Type: "text"},
	}})

	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: cand})
	if err == nil || !strings.Contains(err.Error(), "lifecycle findings") {
		t.Fatalf("unknown shadow inside an added table must be refused, got %v", err)
	}
	if len(r.Findings) == 0 {
		t.Fatal("refusal must surface findings")
	}
	if names := dirFiles(t, mdir); len(names) != 0 {
		t.Fatalf("refused plan must not write migration files, got %v", names)
	}
}
