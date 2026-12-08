// Package migration chứa migration representation, planner, executor, lịch
// sử áp dụng và seam Database (kèm fake file adapter) cho engine forward-only.
package migration

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// MigrationFormatVersion độc lập với schema.FormatVersion và với số sequence.
const MigrationFormatVersion = 1

// OpKind là loại operation mà planner sinh ra và database adapter thực thi.
type OpKind string

// Tám operation của PoC; rename chỉ tồn tại ở dạng shadow mark/restore.
const (
	OpCreateTable         OpKind = "create_table"
	OpAddColumn           OpKind = "add_column"
	OpShadowMarkTable     OpKind = "shadow_mark_table"
	OpShadowMarkColumn    OpKind = "shadow_mark_column"
	OpShadowRestoreTable  OpKind = "shadow_restore_table"
	OpShadowRestoreColumn OpKind = "shadow_restore_column"
	OpDropTable           OpKind = "drop_table"
	OpDropColumn          OpKind = "drop_column"
)

// Op là một operation với tên physical tại thời điểm chạy (ops trong một
// migration thực thi tuần tự, tên physical cập nhật theo từng op).
type Op struct {
	Kind    OpKind          `json:"kind"`
	Table   string          `json:"table,omitempty"`
	Column  string          `json:"column,omitempty"`
	To      string          `json:"to,omitempty"`
	Columns []schema.Column `json:"columns,omitempty"`
	Def     *schema.Column  `json:"def,omitempty"`
}

// Migration là một migration hoàn chỉnh; ops giữ nguyên thứ tự vì có ngữ nghĩa
// thực thi. ResultingSchema là snapshot canonical sau khi áp xong.
type Migration struct {
	FormatVersion   int           `json:"formatVersion"`
	ID              string        `json:"id"`
	Slug            string        `json:"slug"`
	Ops             []Op          `json:"ops"`
	ResultingSchema schema.Schema `json:"resultingSchema"`
}

// Canonical serialize migration ở dạng ổn định (ops không sắp xếp lại).
func (m Migration) Canonical() ([]byte, error) {
	c := m
	c.ResultingSchema = schema.Schema{FormatVersion: m.ResultingSchema.FormatVersion, Tables: append([]schema.Table(nil), m.ResultingSchema.Tables...)}
	for i, t := range c.ResultingSchema.Tables {
		ct := schema.Table{Name: t.Name, Columns: append([]schema.Column(nil), t.Columns...)}
		sort.Slice(ct.Columns, func(a, b int) bool { return ct.Columns[a].Name < ct.Columns[b].Name })
		c.ResultingSchema.Tables[i] = ct
	}
	sort.Slice(c.ResultingSchema.Tables, func(a, b int) bool { return c.ResultingSchema.Tables[a].Name < c.ResultingSchema.Tables[b].Name })
	b, err := json.Marshal(c)
	if err != nil {
		return nil, fmt.Errorf("serialize migration: %w", err)
	}
	return b, nil
}

// Checksum là SHA-256 trên canonical serialization của migration object —
// không bao giờ trên wrapper file chứa nó.
func (m Migration) Checksum() (string, error) {
	b, err := m.Canonical()
	if err != nil {
		return "", err
	}
	return schema.ChecksumBytes(b), nil
}

type migrationFile struct {
	Checksum  string    `json:"checksum"`
	Migration Migration `json:"migration"`
}

var fileNameRe = regexp.MustCompile(`^(\d{4})_([a-z0-9][a-z0-9-]*)\.json$`)

// FileName là tên file trên đĩa của migration.
func (m Migration) FileName() string {
	return m.ID + "_" + m.Slug + ".json"
}

// WriteMigration ghi file migration kèm checksum vào dir.
func WriteMigration(dir string, m Migration) error {
	if err := validateMigrationShape(m); err != nil {
		return err
	}
	sum, err := m.Checksum()
	if err != nil {
		return err
	}
	data, err := json.Marshal(migrationFile{Checksum: sum, Migration: m})
	if err != nil {
		return fmt.Errorf("serialize migration file: %w", err)
	}
	if err := atomicWrite(filepath.Join(dir, m.FileName()), append(data, '\n')); err != nil {
		return fmt.Errorf("write migration file: %w", err)
	}
	return nil
}

func validateMigrationShape(m Migration) error {
	if m.FormatVersion != MigrationFormatVersion {
		return fmt.Errorf("migration %s: unsupported formatVersion %d", m.ID, m.FormatVersion)
	}
	if len(m.ID) != 4 {
		return fmt.Errorf("migration id %q must be 4 digits", m.ID)
	}
	for _, d := range m.ID {
		if d < '0' || d > '9' {
			return fmt.Errorf("migration id %q must be 4 digits", m.ID)
		}
	}
	if !regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`).MatchString(m.Slug) {
		return fmt.Errorf("migration slug %q must match ^[a-z0-9][a-z0-9-]*$", m.Slug)
	}
	if err := schema.Validate(m.ResultingSchema); err != nil {
		return fmt.Errorf("migration %s: %w", m.ID, err)
	}
	return nil
}

// LoadMigrations đọc toàn bộ migration file trong dir: tên file phải khớp
// grammar, nội dung phải tự nhất quán về checksum; sắp xếp theo ID.
func LoadMigrations(dir string) ([]Migration, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("read migrations dir: %w", err)
	}
	var out []Migration
	seenID := map[string]bool{}
	for _, e := range entries {
		if e.IsDir() {
			return nil, fmt.Errorf("unexpected directory %q in migrations dir", e.Name())
		}
		m := fileNameRe.FindStringSubmatch(e.Name())
		if m == nil {
			return nil, fmt.Errorf("file %q does not match <4-digit-seq>_<slug>.json; migrations dir must contain only migration files", e.Name())
		}
		// #nosec G304 -- Why: tên file đến từ os.ReadDir trên migrations dir
		// do caller cấu hình và đã được kiểm tra chặt bằng fileNameRe trước
		// khi đọc; Safety: không có thành phần người dùng ghép vào path sau
		// validation, `"../"` bị regex chặn; Scope: đúng một lời gọi ReadFile.
		f, err := os.ReadFile(filepath.Join(dir, e.Name()))
		if err != nil {
			return nil, fmt.Errorf("read migration %s: %w", e.Name(), err)
		}
		mig, err := decodeMigrationFile(f)
		if err != nil {
			return nil, fmt.Errorf("migration file %s: %w", e.Name(), err)
		}
		if mig.ID != m[1] || mig.Slug != m[2] {
			return nil, fmt.Errorf("migration file %s: content id/slug %s_%s does not match filename", e.Name(), mig.ID, mig.Slug)
		}
		if seenID[mig.ID] {
			return nil, fmt.Errorf("duplicate migration id %s", mig.ID)
		}
		seenID[mig.ID] = true
		out = append(out, mig)
	}
	sort.Slice(out, func(a, b int) bool { return out[a].ID < out[b].ID })
	return out, nil
}

func decodeMigrationFile(data []byte) (Migration, error) {
	var mf migrationFile
	if err := schema.DecodeStrict(data, &mf, true); err != nil {
		return Migration{}, fmt.Errorf("invalid migration JSON: %w", err)
	}
	recomputed, err := mf.Migration.Checksum()
	if err != nil {
		return Migration{}, err
	}
	if recomputed != mf.Checksum {
		return Migration{}, fmt.Errorf("declared checksum %s does not match recomputed %s; the migration file is corrupted or was modified after planning", mf.Checksum, recomputed)
	}
	if err := validateMigrationShape(mf.Migration); err != nil {
		return Migration{}, err
	}
	return mf.Migration, nil
}
