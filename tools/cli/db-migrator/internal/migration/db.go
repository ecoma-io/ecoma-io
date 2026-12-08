package migration

import (
	"context"
	"fmt"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// Capabilities khai báo năng lượng của adapter; transactional DDL là concern
// của adapter, executor không bao giờ mặc định.
type Capabilities struct {
	TransactionalDDL bool
}

// StatusApplied là giá trị status duy nhất từng được ghi vào history.
const StatusApplied = "applied"

// HistoryEntry là bản ghi một migration đã áp: ID, checksum theo đúng định
// nghĩa Migration.Checksum, status và timestamp (RFC3339 UTC).
type HistoryEntry struct {
	ID        string `json:"id"`
	Slug      string `json:"slug"`
	Checksum  string `json:"checksum"`
	Status    string `json:"status"`
	AppliedAt string `json:"appliedAt"`
}

// PartialState ghi nhận một migration có thể đã thực thi một phần: adapter
// persisted pre-state, history không đổi, và marker này chặn mọi retry tự động.
type PartialState struct {
	MigrationID       string `json:"migrationId"`
	Slug              string `json:"slug"`
	MigrationChecksum string `json:"migrationChecksum"`
	ExecutedOps       int    `json:"executedOps"`
	FailedOpIndex     int    `json:"failedOpIndex"`
}

// Database là seam duy nhất giữa engine và hệ lưu trữ thật; adapter fake
// file-based cài seam này để chạy toàn bộ workflow offline.
type Database interface {
	History(ctx context.Context) ([]HistoryEntry, error)
	AppendHistory(ctx context.Context, e HistoryEntry) error
	Partial(ctx context.Context) (*PartialState, error)
	RecordPartial(ctx context.Context, p PartialState) error
	ClearPartial(ctx context.Context) error
	Exec(ctx context.Context, op Op) error
	SaveState(ctx context.Context, s schema.Schema) error
	Capabilities() Capabilities
	SchemaState(ctx context.Context) (schema.Schema, bool, error)
}

// TxDatabase mở rộng Database cho adapter có transactional DDL: fn chạy trên
// một Database giao dịch; lỗi thì rollback toàn bộ, không partial nào tồn tại.
type TxDatabase interface {
	Database
	InTx(ctx context.Context, fn func(Database) error) error
}

type fileState struct {
	SchemaState *schema.Schema `json:"schemaState,omitempty"`
	History     []HistoryEntry `json:"history"`
	Partial     *PartialState  `json:"partial,omitempty"`
}

// FileDB là fake adapter deterministic: toàn bộ state nằm trong một JSON file,
// ghi atomically qua temp+rename. Exec chỉ tác động lên working copy trong
// nhớ; snapshot chỉ được persist khi SaveState thành công sau migration hoàn
// chỉnh; RecordPartial luôn persist pre-state kèm marker.
type FileDB struct {
	path string
	st   fileState
	work *schema.Schema
}

// OpenFileDB nạp state từ đĩa; file chưa tồn tại coi như database sạch.
func OpenFileDB(path string) (*FileDB, error) {
	db := &FileDB{path: path}
	raw, err := osRead(path)
	if err != nil {
		return nil, err
	}
	if raw == nil {
		return db, nil
	}
	if err := schema.DecodeStrict(raw, &db.st, true); err != nil {
		return nil, fmt.Errorf("read database state %s: %w", path, err)
	}
	if err := db.resetWork(); err != nil {
		return nil, err
	}
	return db, nil
}

func (d *FileDB) resetWork() error {
	if d.st.SchemaState == nil {
		d.work = nil
		return nil
	}
	raw, err := schema.Canonical(*d.st.SchemaState)
	if err != nil {
		return fmt.Errorf("canonicalize stored schema state: %w", err)
	}
	s, err := schema.Parse(raw)
	if err != nil {
		return fmt.Errorf("database state schema: %w", err)
	}
	d.work = &s
	return nil
}

// History trả về lịch sử đã persist.
func (d *FileDB) History(_ context.Context) ([]HistoryEntry, error) {
	return append([]HistoryEntry(nil), d.st.History...), nil
}

// AppendHistory thêm entry vào state trong nhớ; persist xảy ra ở SaveState.
func (d *FileDB) AppendHistory(_ context.Context, e HistoryEntry) error {
	d.st.History = append(d.st.History, e)
	return nil
}

// Partial trả về marker partial nếu có.
func (d *FileDB) Partial(_ context.Context) (*PartialState, error) {
	return d.st.Partial, nil
}

// RecordPartial persist pre-state kèm marker partial, bỏ qua working copy.
func (d *FileDB) RecordPartial(_ context.Context, p PartialState) error {
	d.st.Partial = &p
	if err := d.resetWork(); err != nil {
		return err
	}
	return d.persist()
}

// ClearPartial gỡ marker partial (chỉ sau khi operator acknowledge).
func (d *FileDB) ClearPartial(_ context.Context) error {
	d.st.Partial = nil
	return d.persist()
}

// Exec áp op lên working copy trong nhớ; lỗi khi target không tồn tại hoặc
// đụng trùng tên.
func (d *FileDB) Exec(_ context.Context, op Op) error {
	if d.work == nil {
		empty := schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{}}
		d.work = &empty
	}
	return applyOp(d.work, op)
}

// SaveState persist snapshot schema (và history đã append) atomically; snapshot
// được clone sâu qua canonical round-trip để working copy không bao giờ alias
// vào state đã persist (mọi Exec sau đó chỉ tác động lên working copy riêng).
func (d *FileDB) SaveState(_ context.Context, s schema.Schema) error {
	raw, err := schema.Canonical(s)
	if err != nil {
		return fmt.Errorf("canonicalize schema state: %w", err)
	}
	saved, err := schema.Parse(raw)
	if err != nil {
		return fmt.Errorf("persist schema state: %w", err)
	}
	d.st.SchemaState = &saved
	if err := d.persist(); err != nil {
		return err
	}
	return d.resetWork()
}

// Capabilities báo cáo fake này không hỗ trợ transactional DDL.
func (d *FileDB) Capabilities() Capabilities {
	return Capabilities{TransactionalDDL: false}
}

// SchemaState trả về working copy hiện hành và cờ tồn tại của state.
func (d *FileDB) SchemaState(_ context.Context) (schema.Schema, bool, error) {
	if d.work == nil {
		return schema.Schema{}, false, nil
	}
	return *d.work, true, nil
}

func (d *FileDB) persist() error {
	data, err := jsonMarshal(d.st)
	if err != nil {
		return fmt.Errorf("serialize database state: %w", err)
	}
	if err := atomicWrite(d.path, data); err != nil {
		return fmt.Errorf("write database state: %w", err)
	}
	return nil
}
