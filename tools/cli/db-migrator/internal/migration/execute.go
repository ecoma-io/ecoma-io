package migration

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// Executor chạy migration forward-only trên một Database.
type Executor struct {
	DB Database
	// Now sinh timestamp cho history; nil dùng time.Now UTC.
	Now func() time.Time
}

func (e *Executor) now() time.Time {
	if e.Now != nil {
		return e.Now()
	}
	return time.Now().UTC()
}

// FailOn là injection lỗi deterministic cho demo/test: migration có ID chỉ định
// sẽ fail sau khi đúng OpIndex ops đã thực thi (1-based; partial marker ghi
// nhận OpIndex ops có thể đã chạy).
type FailOn struct {
	MigrationID string
	OpIndex     int
}

func emptySchema() schema.Schema {
	return schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{}}
}

func stateChecksum(state schema.Schema) (string, error) {
	sum, err := schema.Checksum(state)
	if err != nil {
		return "", fmt.Errorf("checksum schema state: %w", err)
	}
	return sum, nil
}

// ValidateConsistency kiểm tra: applied history là prefix liên tục của chuỗi
// file, checksum history khớp file, không gap sequence, và state-chain (schema
// state của adapter phải bằng snapshot của migration applied cuối cùng; rỗng
// khi history rỗng). Đây là hàng rào dùng chung bởi Plan và Migrate.
func ValidateConsistency(ctx context.Context, db Database, dir string) error {
	migs, err := LoadMigrations(dir)
	if err != nil {
		return err
	}
	hist, err := db.History(ctx)
	if err != nil {
		return fmt.Errorf("read history: %w", err)
	}
	if err := validateHistoryFiles(migs, hist); err != nil {
		return err
	}
	return validateStateChain(ctx, db, migs, hist)
}

func validateHistoryFiles(migs []Migration, hist []HistoryEntry) error {
	seen := map[string]bool{}
	for i, h := range hist {
		if seen[h.ID] {
			return fmt.Errorf("history anomaly: duplicate applied migration %s", h.ID)
		}
		seen[h.ID] = true
		if h.Status != StatusApplied {
			return fmt.Errorf("history anomaly: entry %s has status %q", h.ID, h.Status)
		}
		if i >= len(migs) {
			return fmt.Errorf("history anomaly: applied migration %s has no migration file", h.ID)
		}
		if migs[i].ID != h.ID {
			return fmt.Errorf("history anomaly: applied migration %s does not line up with file %s at position %d", h.ID, migs[i].ID, i)
		}
		sum, err := migs[i].Checksum()
		if err != nil {
			return err
		}
		if h.Checksum != sum {
			return fmt.Errorf("history anomaly: migration %s was modified after being applied (history checksum %s, file checksum %s); applied migrations are immutable", h.ID, h.Checksum, sum)
		}
	}
	for i, m := range migs {
		if want := fmt.Sprintf("%04d", i+1); m.ID != want {
			return fmt.Errorf("history anomaly: migration sequence gap: file position %d has id %s, want %s", i, m.ID, want)
		}
	}
	return nil
}

func validateStateChain(ctx context.Context, db Database, migs []Migration, hist []HistoryEntry) error {
	state, found, err := db.SchemaState(ctx)
	if err != nil {
		return fmt.Errorf("read schema state: %w", err)
	}
	if len(hist) == 0 {
		if !found {
			return nil
		}
		sum, err := stateChecksum(state)
		if err != nil {
			return err
		}
		emptySum, err := stateChecksum(emptySchema())
		if err != nil {
			return err
		}
		if sum != emptySum {
			return errors.New("state-chain anomaly: database schema state exists but history is empty; out-of-band DDL detected")
		}
		return nil
	}
	if !found {
		return fmt.Errorf("state-chain anomaly: history has %d applied migrations but adapter has no schema state", len(hist))
	}
	sum, err := stateChecksum(state)
	if err != nil {
		return err
	}
	last, err := migs[len(hist)-1].ResultingSchemaChecksum()
	if err != nil {
		return err
	}
	if sum != last {
		return fmt.Errorf("state-chain anomaly: schema state does not match the snapshot of last applied migration %s; out-of-band DDL detected", migs[len(hist)-1].ID)
	}
	return nil
}

// ResultingSchemaChecksum là checksum canonical của snapshot schema.
func (m Migration) ResultingSchemaChecksum() (string, error) {
	sum, err := schema.Checksum(m.ResultingSchema)
	if err != nil {
		return "", fmt.Errorf("checksum resulting schema: %w", err)
	}
	return sum, nil
}

// Migrate chạy toàn bộ migration pending theo thứ tự sequence. Không có
// rollback: migration fail (không transactional) được ghi partial marker và
// chặn chain cho đến khi operator acknowledge. Adapter transactional chạy ops
// trong InTx; lỗi ở đó không để lại partial nào.
func (e *Executor) Migrate(ctx context.Context, dir string, failOn *FailOn) ([]string, error) {
	p, err := e.DB.Partial(ctx)
	if err != nil {
		return nil, fmt.Errorf("read partial marker: %w", err)
	}
	if p != nil {
		return nil, fmt.Errorf("migration %s is in partial state (possibly %d ops executed); automatic retry is forbidden — acknowledge with the migration retired or repair manually", p.MigrationID, p.ExecutedOps)
	}
	if err := ValidateConsistency(ctx, e.DB, dir); err != nil {
		return nil, err
	}
	migs, err := LoadMigrations(dir)
	if err != nil {
		return nil, err
	}
	hist, err := e.DB.History(ctx)
	if err != nil {
		return nil, fmt.Errorf("read history: %w", err)
	}
	var applied []string
	if failOn != nil {
		if err := validateFailOn(migs[len(hist):], *failOn); err != nil {
			return nil, err
		}
	}
	for _, m := range migs[len(hist):] {
		if err := e.runOne(ctx, m, failOn); err != nil {
			return applied, fmt.Errorf("migration %s_%s: %w", m.ID, m.Slug, err)
		}
		applied = append(applied, m.ID)
	}
	return applied, nil
}

func validateFailOn(pending []Migration, failOn FailOn) error {
	for _, m := range pending {
		if failOn.MigrationID != m.ID {
			continue
		}
		if failOn.OpIndex <= 0 {
			return errors.New("fail-on injection must target op index >= 1")
		}
		if failOn.OpIndex > len(m.Ops) {
			return fmt.Errorf("fail-on op index %d exceeds the %d ops of migration %s", failOn.OpIndex, len(m.Ops), m.ID)
		}
		return nil
	}
	return fmt.Errorf("fail-on migration %s did not match any pending migration", failOn.MigrationID)
}

func (e *Executor) runOne(ctx context.Context, m Migration, failOn *FailOn) error {
	sum, err := m.Checksum()
	if err != nil {
		return err
	}
	stopAt := len(m.Ops)
	inject := failOn != nil && failOn.MigrationID == m.ID
	if inject {
		if failOn.OpIndex <= 0 {
			return errors.New("fail-on injection must target op index >= 1")
		}
		if failOn.OpIndex > len(m.Ops) {
			return fmt.Errorf("fail-on op index %d exceeds the %d ops of migration %s", failOn.OpIndex, len(m.Ops), m.ID)
		}
		stopAt = failOn.OpIndex
	}
	if e.DB.Capabilities().TransactionalDDL {
		return e.runTransactional(ctx, m, sum, stopAt, inject)
	}
	for i := 0; i < stopAt; i++ {
		if err := e.DB.Exec(ctx, m.Ops[i]); err != nil {
			return e.recordPartial(ctx, m, sum, i, err)
		}
	}
	if inject {
		return e.recordInjectedPartial(ctx, m, sum, stopAt)
	}
	return e.commit(ctx, m, sum)
}

func (e *Executor) runTransactional(ctx context.Context, m Migration, sum string, stopAt int, inject bool) error {
	tx, ok := e.DB.(TxDatabase)
	if !ok {
		return errors.New("adapter reports TransactionalDDL but does not implement TxDatabase")
	}
	err := tx.InTx(ctx, func(session Database) error {
		for i := range stopAt {
			if err := session.Exec(ctx, m.Ops[i]); err != nil {
				return fmt.Errorf("op %d (%s): %w", i+1, m.Ops[i].Kind, err)
			}
		}
		if inject {
			return fmt.Errorf("injected failure after %d executed ops", stopAt)
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("transactional execution rolled back: %w", err)
	}
	return e.commit(ctx, m, sum)
}

func (e *Executor) commit(ctx context.Context, m Migration, sum string) error {
	entry := HistoryEntry{
		ID:        m.ID,
		Slug:      m.Slug,
		Checksum:  sum,
		Status:    StatusApplied,
		AppliedAt: e.now().UTC().Format(time.RFC3339),
	}
	if err := e.DB.AppendHistory(ctx, entry); err != nil {
		return fmt.Errorf("record history: %w", err)
	}
	if err := e.DB.SaveState(ctx, m.ResultingSchema); err != nil {
		return fmt.Errorf("persist schema state: %w", err)
	}
	return nil
}

func (e *Executor) recordInjectedPartial(ctx context.Context, m Migration, sum string, executed int) error {
	p := PartialState{
		MigrationID:       m.ID,
		Slug:              m.Slug,
		MigrationChecksum: sum,
		ExecutedOps:       executed,
		FailedOpIndex:     executed,
	}
	if err := e.DB.RecordPartial(ctx, p); err != nil {
		return fmt.Errorf("record partial state: %w", err)
	}
	return fmt.Errorf("injected failure after %d executed ops; partial state recorded", executed)
}

func (e *Executor) recordPartial(ctx context.Context, m Migration, sum string, executed int, cause error) error {
	p := PartialState{
		MigrationID:       m.ID,
		Slug:              m.Slug,
		MigrationChecksum: sum,
		ExecutedOps:       executed,
		FailedOpIndex:     executed,
	}
	if err := e.DB.RecordPartial(ctx, p); err != nil {
		return fmt.Errorf("op %d (%s) failed (%w) and recording partial state also failed: %w", executed+1, m.Ops[executed].Kind, cause, err)
	}
	return fmt.Errorf("op %d (%s) failed: %w; partial execution recorded — automatic retry is forbidden", executed+1, m.Ops[executed].Kind, cause)
}

// Entry là trạng thái một migration file trong report của Status.
type Entry struct {
	ID    string
	Slug  string
	State string
}

// Trạng thái có thể có của một migration file.
const (
	StateAppliedOK           = "applied-ok"
	StateChecksumMismatch    = "checksum-mismatch"
	StatePending             = "pending"
	StatePartial             = "partial"
	StateUnappliedHistoryGap = "history-mismatch"
)

// Report là kết quả status: per-file state, anomalies và cờ sạch cho CI.
type Report struct {
	Entries   []Entry
	Anomalies []string
}

// Clean trả về true khi không có anomaly nào.
func (r Report) Clean() bool {
	return len(r.Anomalies) == 0
}

// Status báo cáo trạng thái từng migration file so với history, partial marker
// và state-chain; mọi bất thường đều xuất hiện trong Anomalies.
func (e *Executor) Status(ctx context.Context, dir string) (Report, error) {
	var rep Report
	migs, err := LoadMigrations(dir)
	if err != nil {
		return rep, err
	}
	hist, err := e.DB.History(ctx)
	if err != nil {
		return rep, fmt.Errorf("read history: %w", err)
	}
	p, err := e.DB.Partial(ctx)
	if err != nil {
		return rep, fmt.Errorf("read partial marker: %w", err)
	}
	for i, m := range migs {
		st := Entry{ID: m.ID, Slug: m.Slug}
		switch {
		case p != nil && p.MigrationID == m.ID:
			st.State = StatePartial
			rep.Anomalies = append(rep.Anomalies, fmt.Sprintf("migration %s is in partial state (%d ops possibly executed); manual resolution required", m.ID, p.ExecutedOps))
		case i < len(hist) && hist[i].ID == m.ID:
			sum, err := m.Checksum()
			if err != nil {
				return rep, err
			}
			if hist[i].Checksum == sum {
				st.State = StateAppliedOK
			} else {
				st.State = StateChecksumMismatch
				rep.Anomalies = append(rep.Anomalies, fmt.Sprintf("migration %s was modified after being applied (history %s, file %s)", m.ID, hist[i].Checksum, sum))
			}
		case i < len(hist):
			st.State = StateUnappliedHistoryGap
			rep.Anomalies = append(rep.Anomalies, fmt.Sprintf("history entry %s does not line up with file %s at position %d", hist[i].ID, m.ID, i))
		default:
			st.State = StatePending
		}
		rep.Entries = append(rep.Entries, st)
	}
	if err := ValidateConsistency(ctx, e.DB, dir); err != nil {
		rep.Anomalies = append(rep.Anomalies, err.Error())
	}
	if p != nil {
		found := false
		for _, m := range migs {
			if m.ID == p.MigrationID {
				found = true
			}
		}
		if !found {
			rep.Anomalies = append(rep.Anomalies, fmt.Sprintf("partial marker references migration %s whose file is missing", p.MigrationID))
		}
	}
	return rep, nil
}

// AcknowledgePartial là hành động operator duy nhất để vượt qua partial:
// xác minh file pending khớp đúng nội dung đã fail, không cho phép khi còn
// file chưa-applied khác phía sau, xoá file chưa-applied rồi mới gỡ marker
// (crash giữa chừng vẫn giữ phía an toàn: marker còn, chain bị chặn). Không
// bao giờ tự chạy lại ops; plan sẽ sinh lại file ở cùng sequence từ state.
func (e *Executor) AcknowledgePartial(ctx context.Context, dir string) (string, error) {
	p, err := e.DB.Partial(ctx)
	if err != nil {
		return "", fmt.Errorf("read partial marker: %w", err)
	}
	if p == nil {
		return "", errors.New("no partial execution recorded; nothing to acknowledge")
	}
	migs, err := LoadMigrations(dir)
	if err != nil {
		return "", err
	}
	hist, err := e.DB.History(ctx)
	if err != nil {
		return "", fmt.Errorf("read history: %w", err)
	}
	applied := map[string]bool{}
	for _, h := range hist {
		applied[h.ID] = true
	}
	for _, m := range migs {
		if m.ID == p.MigrationID || applied[m.ID] {
			continue
		}
		return "", fmt.Errorf("cannot acknowledge migration %s while unapplied migration file %s exists; retire or apply it first", p.MigrationID, m.ID)
	}
	for _, m := range migs {
		if m.ID != p.MigrationID {
			continue
		}
		sum, err := m.Checksum()
		if err != nil {
			return "", err
		}
		if sum != p.MigrationChecksum {
			return "", fmt.Errorf("migration %s file changed since the partial failure (failed checksum %s, file %s); refusing to acknowledge a different migration", m.ID, p.MigrationChecksum, sum)
		}
		if err := os.Remove(filepath.Join(dir, m.FileName())); err != nil {
			return "", fmt.Errorf("retire migration file: %w", err)
		}
		if err := e.DB.ClearPartial(ctx); err != nil {
			return "", fmt.Errorf("clear partial marker: %w", err)
		}
		return m.ID, nil
	}
	return "", fmt.Errorf("partial marker references migration %s but no such file exists in %s", p.MigrationID, dir)
}
