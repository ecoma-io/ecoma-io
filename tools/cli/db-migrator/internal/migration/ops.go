package migration

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

func osRead(path string) ([]byte, error) {
	// #nosec G304 -- Why: đường dẫn state file là cấu hình caller (flag --db
	// hoặc temp dir trong test), đọc theo đúng path đó là chức năng; Safety:
	// đường dẫn không đến từ nội dung file dữ liệu, chỉ từ CLI/test; Scope:
	// đúng một lời gọi ReadFile.
	raw, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil, nil
		}
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	return raw, nil
}

func jsonMarshal(v any) ([]byte, error) {
	b, err := json.Marshal(v)
	if err != nil {
		return nil, fmt.Errorf("serialize state: %w", err)
	}
	return b, nil
}

func atomicWrite(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
		return fmt.Errorf("create state dir: %w", err)
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("write temp state: %w", err)
	}
	if err := os.Rename(tmp, path); err != nil {
		_ = os.Remove(tmp)
		return fmt.Errorf("replace state: %w", err)
	}
	return nil
}

func findTable(s *schema.Schema, name string) *schema.Table {
	for i := range s.Tables {
		if s.Tables[i].Name == name {
			return &s.Tables[i]
		}
	}
	return nil
}

func findColumn(t *schema.Table, name string) *schema.Column {
	for i := range t.Columns {
		if t.Columns[i].Name == name {
			return &t.Columns[i]
		}
	}
	return nil
}

func tableExists(s *schema.Schema, name string) bool {
	return findTable(s, name) != nil || findTable(s, schema.ShadowName(name)) != nil
}

func isTableOp(k OpKind) bool {
	return k == OpCreateTable || k == OpShadowMarkTable || k == OpShadowRestoreTable || k == OpDropTable
}

func isColumnOp(k OpKind) bool {
	return k == OpAddColumn || k == OpShadowMarkColumn || k == OpShadowRestoreColumn || k == OpDropColumn
}

func applyOp(s *schema.Schema, op Op) error {
	if isTableOp(op.Kind) {
		return applyTableOp(s, op)
	}
	if isColumnOp(op.Kind) {
		return applyColumnOp(s, op)
	}
	return fmt.Errorf("unknown op kind %q", op.Kind)
}

func applyTableOp(s *schema.Schema, op Op) error {
	if op.Kind == OpCreateTable {
		if tableExists(s, op.Table) {
			return fmt.Errorf("create table %s: table or its shadow already exists", op.Table)
		}
		s.Tables = append(s.Tables, schema.Table{Name: op.Table, Columns: op.Columns})
		return nil
	}
	if op.Kind == OpShadowMarkTable || op.Kind == OpShadowRestoreTable {
		t := findTable(s, op.Table)
		if t == nil {
			return fmt.Errorf("%s table %s: table does not exist", op.Kind, op.Table)
		}
		t.Name = op.To
		return nil
	}
	idx := -1
	for i := range s.Tables {
		if s.Tables[i].Name == op.Table {
			idx = i
			break
		}
	}
	if idx < 0 {
		return fmt.Errorf("drop table %s: table does not exist", op.Table)
	}
	s.Tables = append(s.Tables[:idx], s.Tables[idx+1:]...)
	return nil
}

func applyColumnOp(s *schema.Schema, op Op) error {
	t := findTable(s, op.Table)
	if t == nil {
		return fmt.Errorf("%s column in table %s: table does not exist", op.Kind, op.Table)
	}
	if op.Kind == OpAddColumn {
		if op.Def == nil {
			return fmt.Errorf("add column to %s: missing column definition", op.Table)
		}
		if findColumn(t, op.Def.Name) != nil || findColumn(t, schema.ShadowName(op.Def.Name)) != nil {
			return fmt.Errorf("add column %s to %s: column or its shadow already exists", op.Def.Name, op.Table)
		}
		t.Columns = append(t.Columns, *op.Def)
		return nil
	}
	if op.Kind == OpShadowMarkColumn || op.Kind == OpShadowRestoreColumn {
		c := findColumn(t, op.Column)
		if c == nil {
			return fmt.Errorf("%s column %s in %s: column does not exist", op.Kind, op.Column, op.Table)
		}
		c.Name = op.To
		return nil
	}
	idx := -1
	for i := range t.Columns {
		if t.Columns[i].Name == op.Column {
			idx = i
			break
		}
	}
	if idx < 0 {
		return fmt.Errorf("drop column %s from %s: column does not exist", op.Column, op.Table)
	}
	t.Columns = append(t.Columns[:idx], t.Columns[idx+1:]...)
	return nil
}
