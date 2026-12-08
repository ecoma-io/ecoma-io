// Package lifecycle thực hiện diff giữa hai schema theo ma trận transition
// ba giai đoạn (expand / shadow delete / real delete) và sinh findings cho lint.
package lifecycle

import (
	"sort"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// ChangeKind là loại thay đổi ở mức object (bảng hoặc cột).
type ChangeKind string

// Các loại transition mà diff có thể sinh ra.
const (
	Added           ChangeKind = "added"
	ShadowMarked    ChangeKind = "shadow_marked"
	ShadowRestored  ChangeKind = "shadow_restored"
	ShadowPersisted ChangeKind = "shadow_persisted"
	RealDeleted     ChangeKind = "real_deleted"
	RawDeleted      ChangeKind = "raw_deleted"
	UnknownShadow   ChangeKind = "unknown_shadow"
	AttrChanged     ChangeKind = "attr_changed"
)

// Change mô tả một transition giữa baseline và candidate; Table và Column là
// logical id, From/To là giá trị cũ/mới (dùng cho AttrChanged).
type Change struct {
	Kind   ChangeKind `json:"kind"`
	Table  string     `json:"table"`
	Column string     `json:"column,omitempty"`
	Field  string     `json:"field,omitempty"`
	From   string     `json:"from,omitempty"`
	To     string     `json:"to,omitempty"`
}

// Diff so sánh baseline → candidate; bảng và cột cùng theo một ma trận, đệ quy
// vào các bảng còn tồn tại ở cả hai phía. Kết quả được sắp xếp ổn định.
func Diff(base, cand schema.Schema) []Change {
	baseTables := logicalTableIndex(base)
	candTables := logicalTableIndex(cand)
	var changes []Change
	for _, lid := range sortedTableIDs(candTables) {
		ct := candTables[lid]
		bt, ok := baseTables[lid]
		if !ok {
			if schema.IsShadow(ct.Name) {
				changes = append(changes, Change{Kind: UnknownShadow, Table: lid})
				continue
			}
			changes = append(changes, Change{Kind: Added, Table: lid})
			for _, cc := range ct.Columns {
				if schema.IsShadow(cc.Name) {
					changes = append(changes, Change{Kind: UnknownShadow, Table: lid, Column: schema.LogicalID(cc.Name)})
				}
			}
			continue
		}
		switch {
		case ct.Name != bt.Name && schema.IsShadow(ct.Name):
			changes = append(changes, Change{Kind: ShadowMarked, Table: lid})
		case ct.Name != bt.Name:
			changes = append(changes, Change{Kind: ShadowRestored, Table: lid})
		case schema.IsShadow(ct.Name):
			changes = append(changes, Change{Kind: ShadowPersisted, Table: lid})
		}
		changes = append(changes, diffColumns(lid, bt.Columns, ct.Columns)...)
	}
	for _, lid := range sortedTableIDs(baseTables) {
		if _, ok := candTables[lid]; ok {
			continue
		}
		if schema.IsShadow(baseTables[lid].Name) {
			changes = append(changes, Change{Kind: RealDeleted, Table: lid})
		} else {
			changes = append(changes, Change{Kind: RawDeleted, Table: lid})
		}
	}
	sortChanges(changes)
	return changes
}

func diffColumns(table string, base, cand []schema.Column) []Change {
	baseCols := logicalColumnIndex(base)
	candCols := logicalColumnIndex(cand)
	var changes []Change
	for _, lid := range sortedColumnIDs(candCols) {
		cc := candCols[lid]
		bc, ok := baseCols[lid]
		if !ok {
			if schema.IsShadow(cc.Name) {
				changes = append(changes, Change{Kind: UnknownShadow, Table: table, Column: lid})
				continue
			}
			changes = append(changes, Change{Kind: Added, Table: table, Column: lid})
			continue
		}
		switch {
		case cc.Name != bc.Name && schema.IsShadow(cc.Name):
			changes = append(changes, Change{Kind: ShadowMarked, Table: table, Column: lid})
		case cc.Name != bc.Name:
			changes = append(changes, Change{Kind: ShadowRestored, Table: table, Column: lid})
		case schema.IsShadow(cc.Name):
			changes = append(changes, Change{Kind: ShadowPersisted, Table: table, Column: lid})
		}
		changes = append(changes, attrChanges(table, lid, bc, cc)...)
	}
	for _, lid := range sortedColumnIDs(baseCols) {
		if _, ok := candCols[lid]; ok {
			continue
		}
		if schema.IsShadow(baseCols[lid].Name) {
			changes = append(changes, Change{Kind: RealDeleted, Table: table, Column: lid})
		} else {
			changes = append(changes, Change{Kind: RawDeleted, Table: table, Column: lid})
		}
	}
	return changes
}

func attrChanges(table, column string, base, cand schema.Column) []Change {
	var changes []Change
	boolStr := func(b bool) string {
		if b {
			return "true"
		}
		return "false"
	}
	if base.Type != cand.Type {
		changes = append(changes, Change{Kind: AttrChanged, Table: table, Column: column, Field: "type", From: base.Type, To: cand.Type})
	}
	if base.Nullable != cand.Nullable {
		changes = append(changes, Change{Kind: AttrChanged, Table: table, Column: column, Field: "nullable", From: boolStr(base.Nullable), To: boolStr(cand.Nullable)})
	}
	if base.PrimaryKey != cand.PrimaryKey {
		changes = append(changes, Change{Kind: AttrChanged, Table: table, Column: column, Field: "primaryKey", From: boolStr(base.PrimaryKey), To: boolStr(cand.PrimaryKey)})
	}
	if base.Unique != cand.Unique {
		changes = append(changes, Change{Kind: AttrChanged, Table: table, Column: column, Field: "unique", From: boolStr(base.Unique), To: boolStr(cand.Unique)})
	}
	return changes
}

type tableIndex map[string]schema.Table
type columnIndex map[string]schema.Column

func logicalTableIndex(s schema.Schema) tableIndex {
	idx := make(tableIndex, len(s.Tables))
	for _, t := range s.Tables {
		idx[schema.LogicalID(t.Name)] = t
	}
	return idx
}

func logicalColumnIndex(cols []schema.Column) columnIndex {
	idx := make(columnIndex, len(cols))
	for _, c := range cols {
		idx[schema.LogicalID(c.Name)] = c
	}
	return idx
}

func sortedTableIDs(idx tableIndex) []string {
	keys := make([]string, 0, len(idx))
	for k := range idx {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func sortedColumnIDs(idx columnIndex) []string {
	keys := make([]string, 0, len(idx))
	for k := range idx {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func sortChanges(changes []Change) {
	sort.SliceStable(changes, func(a, b int) bool {
		x, y := changes[a], changes[b]
		if x.Table != y.Table {
			return x.Table < y.Table
		}
		if x.Column != y.Column {
			return x.Column < y.Column
		}
		return x.Kind < y.Kind
	})
}
