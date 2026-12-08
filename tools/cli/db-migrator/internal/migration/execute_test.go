package migration

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

type memDB struct {
	txal      bool
	hist      []HistoryEntry
	partial   *PartialState
	work      *schema.Schema
	failOpNbr int
	execNbr   int
}

func cloneSchema(s schema.Schema) schema.Schema {
	out := schema.Schema{FormatVersion: s.FormatVersion}
	for _, tb := range s.Tables {
		out.Tables = append(out.Tables, schema.Table{Name: tb.Name, Columns: append([]schema.Column(nil), tb.Columns...)})
	}
	return out
}

func (m *memDB) History(_ context.Context) ([]HistoryEntry, error) {
	return append([]HistoryEntry(nil), m.hist...), nil
}

func (m *memDB) AppendHistory(_ context.Context, e HistoryEntry) error {
	m.hist = append(m.hist, e)
	return nil
}

func (m *memDB) Partial(_ context.Context) (*PartialState, error) {
	return m.partial, nil
}

func (m *memDB) RecordPartial(_ context.Context, p PartialState) error {
	m.partial = &p
	return nil
}

func (m *memDB) ClearPartial(_ context.Context) error {
	m.partial = nil
	return nil
}

func (m *memDB) Capabilities() Capabilities {
	return Capabilities{TransactionalDDL: m.txal}
}

func (m *memDB) SchemaState(_ context.Context) (schema.Schema, bool, error) {
	if m.work == nil {
		return schema.Schema{}, false, nil
	}
	return cloneSchema(*m.work), true, nil
}

func (m *memDB) SaveState(_ context.Context, s schema.Schema) error {
	c := cloneSchema(s)
	m.work = &c
	return nil
}

func (m *memDB) Exec(_ context.Context, op Op) error {
	m.execNbr++
	if m.failOpNbr == m.execNbr {
		return errors.New("injected exec failure")
	}
	if m.work == nil {
		empty := schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{}}
		m.work = &empty
	}
	return applyOp(m.work, op)
}

func (m *memDB) runTx(_ context.Context, fn func(Database) error) error {
	child := &memDB{txal: true, failOpNbr: m.failOpNbr, execNbr: m.execNbr}
	if m.work != nil {
		c := cloneSchema(*m.work)
		child.work = &c
	}
	if err := fn(child); err != nil {
		return err
	}
	m.execNbr = child.execNbr
	m.work = child.work
	return nil
}

type txDB struct {
	*memDB
}

func (t *txDB) InTx(ctx context.Context, fn func(Database) error) error {
	return t.runTx(ctx, fn)
}

func migrateEnv(t *testing.T) (context.Context, *FileDB, string) {
	t.Helper()
	dir := t.TempDir()
	db, err := OpenFileDB(filepath.Join(dir, "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	return context.Background(), db, filepath.Join(dir, "migrations")
}

func twoTableSchema(t *testing.T) schema.Schema {
	t.Helper()
	return testSchema(t, usersTable(t), postsTable())
}

func mustMigrate(ctx context.Context, t *testing.T, db Database, mdir string) []string {
	t.Helper()
	applied, err := (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return applied
}

func TestMigrateAppliesPendingInOrderAndPersists(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	mustMigrate(ctx, t, db, mdir)
	base := testSchema(t, usersTable(t))
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t), Base: &base, Slug: "add-posts-table"}); err != nil {
		t.Fatal(err)
	}

	applied := mustMigrate(ctx, t, db, mdir)
	if len(applied) != 1 || applied[0] != "0002" {
		t.Fatalf("second migrate must apply only 0002: %v", applied)
	}
	hist, err := db.History(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(hist) != 2 || hist[0].ID != "0001" || hist[1].ID != "0002" || hist[1].Slug != "add-posts-table" {
		t.Fatalf("history wrong: %+v", hist)
	}
	if hist[0].Status != StatusApplied || hist[0].AppliedAt == "" {
		t.Fatalf("entry must be applied with timestamp: %+v", hist[0])
	}
	state, found, err := db.SchemaState(ctx)
	if err != nil || !found {
		t.Fatalf("schema state: %v %v", found, err)
	}
	got, err := schema.Canonical(state)
	if err != nil {
		t.Fatal(err)
	}
	want, err := schema.Canonical(twoTableSchema(t))
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("state must equal final candidate:\n got %s\nwant %s", got, want)
	}

	reopened, err := OpenFileDB(filepath.Join(filepath.Dir(mdir), "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := reopened.History(ctx); err != nil {
		t.Fatal(err)
	}
	rep, err := (&Executor{DB: reopened}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if !rep.Clean() || len(rep.Entries) != 2 {
		t.Fatalf("reopened workspace must be clean: %+v", rep)
	}
	for _, e := range rep.Entries {
		if e.State != StateAppliedOK {
			t.Fatalf("entry %s: want applied-ok, got %s", e.ID, e.State)
		}
	}
	if applied := mustMigrate(ctx, t, reopened, mdir); len(applied) != 0 {
		t.Fatalf("idempotent migrate must apply nothing, got %v", applied)
	}
}

func TestInjectedFailureRecordsPartialAndBlocksRetry(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}

	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 1})
	if err == nil || !strings.Contains(err.Error(), "injected failure after 1 executed ops") {
		t.Fatalf("want injected failure, got %v", err)
	}
	p, err := db.Partial(ctx)
	if err != nil || p == nil {
		t.Fatalf("partial marker must exist: %v %v", p, err)
	}
	if p.MigrationID != "0001" || p.ExecutedOps != 1 || p.FailedOpIndex != 1 {
		t.Fatalf("partial marker wrong: %+v", p)
	}
	hist, _ := db.History(ctx)
	if len(hist) != 0 {
		t.Fatalf("failed migration must not appear in history: %+v", hist)
	}

	_, err = (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "partial state") {
		t.Fatalf("retry must be blocked by partial marker, got %v", err)
	}

	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Clean() {
		t.Fatalf("status must report partial: %+v", rep)
	}
	found := false
	for _, e := range rep.Entries {
		if e.ID == "0001" && e.State == StatePartial {
			found = true
		}
	}
	if !found {
		t.Fatalf("entry 0001 must be classified partial: %+v", rep.Entries)
	}
}

func TestAcknowledgeRetiresFileAndPlanRegeneratesSameSequence(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	if _, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 2}); err == nil {
		t.Fatal("want injected failure")
	}

	ackID, err := (&Executor{DB: db}).AcknowledgePartial(ctx, mdir)
	if err != nil {
		t.Fatalf("acknowledge: %v", err)
	}
	if ackID != "0001" {
		t.Fatalf("acknowledged migration id: %s", ackID)
	}
	if p, _ := db.Partial(ctx); p != nil {
		t.Fatalf("marker must be cleared: %+v", p)
	}
	migs, err := LoadMigrations(mdir)
	if err != nil || len(migs) != 0 {
		t.Fatalf("file must be retired: %v %v", migs, err)
	}
	if _, err := (&Executor{DB: db}).AcknowledgePartial(ctx, mdir); err == nil ||
		!strings.Contains(err.Error(), "no partial execution recorded") {
		t.Fatalf("second acknowledge must refuse: %v", err)
	}

	r, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)})
	if err != nil {
		t.Fatalf("replan: %v", err)
	}
	if r.Migration.ID != "0001" {
		t.Fatalf("plan must regenerate the same sequence, got %s", r.Migration.ID)
	}
	applied := mustMigrate(ctx, t, db, mdir)
	if len(applied) != 1 || applied[0] != "0001" {
		t.Fatalf("post-ack migrate failed: %v", applied)
	}
	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil || !rep.Clean() {
		t.Fatalf("workspace must be clean after recovery: %v %+v", err, rep)
	}
}

func TestAcknowledgeRefusesChangedFile(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	if _, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 2}); err == nil {
		t.Fatal("want injected failure")
	}

	migs, err := LoadMigrations(mdir)
	if err != nil {
		t.Fatal(err)
	}
	edited := migs[0]
	edited.Ops = edited.Ops[:1]
	if err := WriteMigration(mdir, edited); err != nil {
		t.Fatal(err)
	}
	_, err = (&Executor{DB: db}).AcknowledgePartial(ctx, mdir)
	if err == nil || !strings.Contains(err.Error(), "file changed since the partial failure") {
		t.Fatalf("acknowledge must refuse a different file: %v", err)
	}
	if p, _ := db.Partial(ctx); p == nil {
		t.Fatal("marker must survive the refused acknowledge")
	}
}

func TestRealOpFailureRecordsPartial(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	migs, err := LoadMigrations(mdir)
	if err != nil || len(migs) != 1 {
		t.Fatalf("migrations: %v %v", migs, err)
	}
	broken := migs[0]
	broken.Ops = append(broken.Ops, Op{Kind: OpDropColumn, Table: "ghost", Column: "x"})
	if err := WriteMigration(mdir, broken); err != nil {
		t.Fatal(err)
	}

	_, err = (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "op 3 (drop_column) failed") || !strings.Contains(err.Error(), "partial execution recorded") {
		t.Fatalf("want op failure recorded as partial, got %v", err)
	}
	p, _ := db.Partial(ctx)
	if p == nil || p.ExecutedOps != 2 {
		t.Fatalf("two create ops must be recorded as executed: %+v", p)
	}
}

func TestTransactionalFailureRollsBackWithoutPartial(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &txDB{memDB: &memDB{txal: true}}
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}

	db.failOpNbr = 2
	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "transactional execution rolled back") {
		t.Fatalf("want rollback, got %v", err)
	}
	if p, _ := db.Partial(ctx); p != nil {
		t.Fatalf("transactional failure must not record partial: %+v", p)
	}
	if hist, _ := db.History(ctx); len(hist) != 0 {
		t.Fatalf("history must stay empty: %+v", hist)
	}
	if _, found, _ := db.SchemaState(ctx); found {
		t.Fatal("rollback must leave no schema state")
	}

	db.failOpNbr = 0
	applied := mustMigrate(ctx, t, db, mdir)
	if len(applied) != 1 {
		t.Fatalf("clean retry must succeed: %v", applied)
	}
}

func TestTransactionalInjectedFailureRollsBack(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &txDB{memDB: &memDB{txal: true}}
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}

	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 2})
	if err == nil || !strings.Contains(err.Error(), "transactional execution rolled back") {
		t.Fatalf("want rollback on injection, got %v", err)
	}
	if p, _ := db.Partial(ctx); p != nil {
		t.Fatalf("no partial for transactional adapter: %+v", p)
	}
}

func TestTransactionalAdapterWithoutTxInterfaceIsRejected(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &memDB{txal: true}
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "does not implement TxDatabase") {
		t.Fatalf("want TxDatabase rejection, got %v", err)
	}
}

func TestEditedAppliedMigrationIsDetected(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	mustMigrate(ctx, t, db, mdir)

	migs, err := LoadMigrations(mdir)
	if err != nil {
		t.Fatal(err)
	}
	edited := migs[0]
	edited.Ops = edited.Ops[:1]
	if err := WriteMigration(mdir, edited); err != nil {
		t.Fatal(err)
	}

	_, err = (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "modified after being applied") {
		t.Fatalf("migrate must refuse an edited applied migration, got %v", err)
	}
	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Clean() {
		t.Fatalf("status must report the edit: %+v", rep)
	}
	bad := false
	for _, e := range rep.Entries {
		if e.ID == "0001" && e.State == StateChecksumMismatch {
			bad = true
		}
	}
	if !bad {
		t.Fatalf("entry 0001 must be checksum-mismatch: %+v", rep.Entries)
	}
}

func TestHandAppendedHistoryIsDetected(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &memDB{hist: []HistoryEntry{{ID: "0001", Slug: "ghost", Checksum: "aa", Status: StatusApplied, AppliedAt: "2026-01-01T00:00:00Z"}}}
	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "has no migration file") {
		t.Fatalf("want orphan history detection, got %v", err)
	}
}

func TestHistoryFileMisalignmentIsDetected(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &memDB{}
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	migs, err := LoadMigrations(mdir)
	if err != nil {
		t.Fatal(err)
	}
	sum, err := migs[0].Checksum()
	if err != nil {
		t.Fatal(err)
	}
	db.hist = []HistoryEntry{{ID: "0002", Slug: migs[0].Slug, Checksum: sum, Status: StatusApplied, AppliedAt: "2026-01-01T00:00:00Z"}}
	_, err = (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "does not line up") {
		t.Fatalf("want misalignment detection, got %v", err)
	}
}

func TestStatusClassifiesPendingAndSequenceGaps(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if len(rep.Entries) != 1 || rep.Entries[0].State != StatePending || !rep.Clean() {
		t.Fatalf("planned-only status: %+v", rep)
	}
	mustMigrate(ctx, t, db, mdir)

	if err := WriteMigration(mdir, Migration{
		FormatVersion:   MigrationFormatVersion,
		ID:              "0004",
		Slug:            "gap",
		Ops:             []Op{{Kind: OpCreateTable, Table: "posts", Columns: postsTable().Columns}},
		ResultingSchema: twoTableSchema(t),
	}); err != nil {
		t.Fatal(err)
	}
	rep, err = (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Clean() {
		t.Fatalf("sequence gap must be reported: %+v", rep)
	}
	hasGap := false
	for _, a := range rep.Anomalies {
		if strings.Contains(a, "sequence gap") {
			hasGap = true
		}
	}
	if !hasGap {
		t.Fatalf("want gap anomaly: %+v", rep.Anomalies)
	}
	_, err = (&Executor{DB: db}).Migrate(ctx, mdir, nil)
	if err == nil || !strings.Contains(err.Error(), "sequence gap") {
		t.Fatalf("migrate must refuse a gap, got %v", err)
	}
}

func TestFailOnInvalidIndexIsRejected(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 0})
	if err == nil || !strings.Contains(err.Error(), "op index >= 1") {
		t.Fatalf("want invalid fail-on rejection, got %v", err)
	}
	_, err = (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 99})
	if err == nil || !strings.Contains(err.Error(), "exceeds the 1 ops of migration 0001") {
		t.Fatalf("op index beyond the op count must be rejected, got %v", err)
	}
	p, _ := db.Partial(ctx)
	if p != nil {
		t.Fatalf("invalid fail-on must leave no partial marker: %+v", p)
	}
}

func TestFailOnTargetingAppliedMigrationIsRejected(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	mustMigrate(ctx, t, db, mdir)

	_, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 1})
	if err == nil || !strings.Contains(err.Error(), "did not match any pending migration") {
		t.Fatalf("fail-on against an applied migration must be refused, got %v", err)
	}
	if p, _ := db.Partial(ctx); p != nil {
		t.Fatalf("unmatched fail-on must leave no partial marker: %+v", p)
	}
}

func TestPartialAfterSuccessfulMigrationKeepsPreState(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	applyPending(ctx, t, db, mdir)
	first := testSchema(t, usersTable(t))
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t), Base: &first, Slug: "add-posts-table"}); err != nil {
		t.Fatal(err)
	}
	if _, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0002", OpIndex: 1}); err == nil {
		t.Fatal("want injected failure on 0002")
	}

	reopened, err := OpenFileDB(filepath.Join(filepath.Dir(mdir), "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	state, found, err := reopened.SchemaState(ctx)
	if err != nil || !found {
		t.Fatalf("persisted schema state: %v %v", found, err)
	}
	got, err := schema.Canonical(state)
	if err != nil {
		t.Fatal(err)
	}
	want, err := schema.Canonical(first)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("partial on 0002 must keep the 0001 state, not a mid-migration snapshot:\n got %s\nwant %s", got, want)
	}

	if _, err := (&Executor{DB: reopened}).AcknowledgePartial(ctx, mdir); err != nil {
		t.Fatalf("acknowledge after a prior success: %v", err)
	}
	r, err := Plan(ctx, reopened, PlanInput{Dir: mdir, Candidate: twoTableSchema(t), Base: &first, Slug: "add-posts-table"})
	if err != nil || r.Migration == nil || r.Migration.ID != "0002" {
		t.Fatalf("replan after ack must recreate 0002: %+v %v", r.Migration, err)
	}
	applyPending(ctx, t, reopened, mdir)
	rep, err := (&Executor{DB: reopened}).Status(ctx, mdir)
	if err != nil || !rep.Clean() {
		t.Fatalf("workspace must be clean after recovery: %v %+v", err, rep)
	}
}

func TestAcknowledgeRefusesWithLaterPendingFiles(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	if _, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 1}); err == nil {
		t.Fatal("want injected failure")
	}
	if err := WriteMigration(mdir, Migration{
		FormatVersion:   MigrationFormatVersion,
		ID:              "0002",
		Slug:            "gap",
		Ops:             []Op{{Kind: OpCreateTable, Table: "posts", Columns: postsTable().Columns}},
		ResultingSchema: twoTableSchema(t),
	}); err != nil {
		t.Fatal(err)
	}

	_, err := (&Executor{DB: db}).AcknowledgePartial(ctx, mdir)
	if err == nil || !strings.Contains(err.Error(), "while unapplied migration file 0002 exists") {
		t.Fatalf("acknowledge must refuse with later pending files, got %v", err)
	}
	if p, _ := db.Partial(ctx); p == nil {
		t.Fatal("marker must survive the refused acknowledge")
	}
}

func TestHistoryTimestampsUseExecutorClock(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	ex := &Executor{DB: db, Now: func() time.Time { return time.Date(2026, 12, 8, 10, 30, 0, 0, time.UTC) }}
	if _, err := ex.Migrate(ctx, mdir, nil); err != nil {
		t.Fatal(err)
	}
	hist, err := db.History(ctx)
	if err != nil || len(hist) != 1 {
		t.Fatalf("history: %+v %v", hist, err)
	}
	if hist[0].AppliedAt != "2026-12-08T10:30:00Z" {
		t.Fatalf("AppliedAt must come from Executor.Now, got %s", hist[0].AppliedAt)
	}
}

func TestStatusClassifiesMisalignedHistoryEntry(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &memDB{}
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: twoTableSchema(t)}); err != nil {
		t.Fatal(err)
	}
	migs, err := LoadMigrations(mdir)
	if err != nil {
		t.Fatal(err)
	}
	sum, err := migs[0].Checksum()
	if err != nil {
		t.Fatal(err)
	}
	db.hist = []HistoryEntry{{ID: "0009", Slug: migs[0].Slug, Checksum: sum, Status: StatusApplied, AppliedAt: "2026-01-01T00:00:00Z"}}

	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Clean() || len(rep.Entries) != 1 || rep.Entries[0].State != StateUnappliedHistoryGap {
		t.Fatalf("misaligned position must be history-mismatch: %+v %+v", rep.Entries, rep.Anomalies)
	}
	misaligned := false
	for _, a := range rep.Anomalies {
		if strings.Contains(a, "does not line up") {
			misaligned = true
		}
	}
	if !misaligned {
		t.Fatalf("want misalignment anomaly: %+v", rep.Anomalies)
	}
}

func TestStatusReportsOrphanHistory(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	mdir := filepath.Join(dir, "migrations")
	db := &memDB{hist: []HistoryEntry{{ID: "0001", Slug: "ghost", Checksum: "aa", Status: StatusApplied, AppliedAt: "2026-01-01T00:00:00Z"}}}

	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Clean() || len(rep.Entries) != 0 {
		t.Fatalf("orphan history must be anomalous with no entries: %+v %+v", rep.Entries, rep.Anomalies)
	}
	orphan := false
	for _, a := range rep.Anomalies {
		if strings.Contains(a, "has no migration file") {
			orphan = true
		}
	}
	if !orphan {
		t.Fatalf("want orphan-history anomaly: %+v", rep.Anomalies)
	}
}

func TestStatusReportsPartialMarkerWithMissingFile(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	if _, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0001", OpIndex: 1}); err == nil {
		t.Fatal("want injected failure")
	}
	migs, err := LoadMigrations(mdir)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(mdir, migs[0].FileName())); err != nil {
		t.Fatal(err)
	}

	rep, err := (&Executor{DB: db}).Status(ctx, mdir)
	if err != nil {
		t.Fatal(err)
	}
	if rep.Clean() || len(rep.Entries) != 0 {
		t.Fatalf("marker without a file must be anomalous: %+v %+v", rep.Entries, rep.Anomalies)
	}
	missing := false
	for _, a := range rep.Anomalies {
		if strings.Contains(a, "whose file is missing") {
			missing = true
		}
	}
	if !missing {
		t.Fatalf("want partial-file-missing anomaly: %+v", rep.Anomalies)
	}
}

func TestFailOnUnmatchedSeqAppliesNothing(t *testing.T) {
	ctx, db, mdir := migrateEnv(t)
	if _, err := Plan(ctx, db, PlanInput{Dir: mdir, Candidate: testSchema(t, usersTable(t))}); err != nil {
		t.Fatal(err)
	}
	if err := WriteMigration(mdir, Migration{
		FormatVersion:   MigrationFormatVersion,
		ID:              "0002",
		Slug:            "add-posts-table",
		Ops:             []Op{{Kind: OpCreateTable, Table: "posts", Columns: postsTable().Columns}},
		ResultingSchema: twoTableSchema(t),
	}); err != nil {
		t.Fatal(err)
	}

	applied, err := (&Executor{DB: db}).Migrate(ctx, mdir, &FailOn{MigrationID: "0003", OpIndex: 1})
	if err == nil || !strings.Contains(err.Error(), "did not match any pending migration") {
		t.Fatalf("unmatched fail-on must be refused, got %v", err)
	}
	if len(applied) != 0 {
		t.Fatalf("unmatched fail-on must apply nothing, got %v", applied)
	}
	hist, _ := db.History(ctx)
	if len(hist) != 0 {
		t.Fatalf("history must stay empty: %+v", hist)
	}
	if p, _ := db.Partial(ctx); p != nil {
		t.Fatalf("unmatched fail-on must leave no partial marker: %+v", p)
	}
}
