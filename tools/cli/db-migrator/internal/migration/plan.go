package migration

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"ecoma.io/tools/cli/db-migrator/internal/lifecycle"
	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

// PlanInput mô tả một lần plan: candidate schema, baseline tương đối (nil chỉ
// hợp lệ khi bootstrap với history rỗng), slug tuỳ chọn và migrations dir.
type PlanInput struct {
	Dir       string
	Candidate schema.Schema
	Base      *schema.Schema
	Slug      string
}

// PlanResult là outcome của Plan: migration đã ghi hoặc lý do không ghi.
type PlanResult struct {
	Migration *Migration
	Created   bool
	Findings  []lifecycle.Finding
}

// Plan chạy đúng pipeline: kiểm tra partial, state-chain và pending files,
// gate theo baseline (mọi finding đều chặn, không có override), diff DB-state
// → candidate, compile ops và ghi file migration mới với sequence kế tiếp.
func Plan(ctx context.Context, db Database, in PlanInput) (PlanResult, error) {
	if p, err := db.Partial(ctx); err != nil {
		return PlanResult{}, fmt.Errorf("read partial marker: %w", err)
	} else if p != nil {
		return PlanResult{}, fmt.Errorf("cannot plan while migration %s is in partial state; acknowledge or repair first", p.MigrationID)
	}
	if err := ValidateConsistency(ctx, db, in.Dir); err != nil {
		return PlanResult{}, err
	}
	migs, err := LoadMigrations(in.Dir)
	if err != nil {
		return PlanResult{}, err
	}
	hist, err := db.History(ctx)
	if err != nil {
		return PlanResult{}, fmt.Errorf("read history: %w", err)
	}
	if len(migs) > len(hist) {
		return PlanResult{}, fmt.Errorf("refusing to plan while %d unapplied migration file(s) exist (next: %s); apply them with migrate first", len(migs)-len(hist), migs[len(hist)].ID)
	}
	if in.Base != nil {
		findings := lifecycle.Lint(*in.Base, in.Candidate)
		if len(findings) > 0 {
			return PlanResult{Findings: findings}, errors.New("candidate introduces lifecycle findings against the baseline; decomposition into lifecycle stages is required")
		}
	} else if len(hist) > 0 {
		return PlanResult{}, errors.New("planning without a baseline is only valid for bootstrap with an empty history")
	}
	state, found, err := db.SchemaState(ctx)
	if err != nil {
		return PlanResult{}, fmt.Errorf("read schema state: %w", err)
	}
	if !found {
		state = schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{}}
	}
	findings := lifecycle.Lint(state, in.Candidate)
	if len(findings) > 0 {
		return PlanResult{Findings: findings}, errors.New("candidate introduces lifecycle findings against the current database state")
	}
	ops, err := CompileOps(lifecycle.Diff(state, in.Candidate), state, in.Candidate)
	if err != nil {
		return PlanResult{}, err
	}
	if len(ops) == 0 {
		return PlanResult{}, nil
	}
	next := 1
	if len(migs) > 0 {
		next = seqNumber(migs[len(migs)-1].ID) + 1
	}
	slug := in.Slug
	if slug == "" {
		slug = deriveSlug(ops[0])
	}
	m := Migration{
		FormatVersion:   MigrationFormatVersion,
		ID:              fmt.Sprintf("%04d", next),
		Slug:            slug,
		Ops:             ops,
		ResultingSchema: in.Candidate,
	}
	if err := WriteMigration(in.Dir, m); err != nil {
		return PlanResult{}, err
	}
	return PlanResult{Migration: &m, Created: true}, nil
}

func seqNumber(id string) int {
	n := 0
	for _, d := range id {
		n = n*10 + int(d-'0')
	}
	return n
}

// CompileOps chuyển changes (state → candidate) thành ops với tên physical
// chính xác tại từng bước thực thi, kể cả khi bảng/cột bị mark/restore dọc
// đường. ShadowPersisted là transition đồng nhất (không sinh op);
// RawDeleted/UnknownShadow/AttrChanged không bao giờ được biên dịch.
func CompileOps(changes []lifecycle.Change, state, cand schema.Schema) ([]Op, error) {
	candTables := map[string]schema.Table{}
	for _, t := range cand.Tables {
		candTables[schema.LogicalID(t.Name)] = t
	}
	stateTables := map[string]schema.Table{}
	for _, t := range state.Tables {
		stateTables[schema.LogicalID(t.Name)] = t
	}
	curTable := map[string]string{}
	curColumn := map[string]string{}
	for lid, t := range stateTables {
		curTable[lid] = t.Name
		for _, c := range t.Columns {
			curColumn[colKey(lid, c.Name)] = c.Name
		}
	}
	var ops []Op
	for _, ch := range changes {
		if ch.Kind == lifecycle.ShadowPersisted {
			continue
		}
		if ch.Column == "" {
			op, err := compileTableOp(ch, candTables, curTable)
			if err != nil {
				return nil, err
			}
			ops = append(ops, op)
			continue
		}
		op, err := compileColumnOp(ch, candTables, curTable, curColumn)
		if err != nil {
			return nil, err
		}
		ops = append(ops, op)
	}
	return ops, nil
}

func compileTableOp(ch lifecycle.Change, candTables map[string]schema.Table, curTable map[string]string) (Op, error) {
	if ch.Kind == lifecycle.Added {
		ct := candTables[ch.Table]
		curTable[ch.Table] = ct.Name
		return Op{Kind: OpCreateTable, Table: ct.Name, Columns: ct.Columns}, nil
	}
	if ch.Kind == lifecycle.ShadowMarked {
		cur := curTable[ch.Table]
		curTable[ch.Table] = schema.ShadowName(ch.Table)
		return Op{Kind: OpShadowMarkTable, Table: cur, To: schema.ShadowName(ch.Table)}, nil
	}
	if ch.Kind == lifecycle.ShadowRestored {
		cur := curTable[ch.Table]
		curTable[ch.Table] = ch.Table
		return Op{Kind: OpShadowRestoreTable, Table: cur, To: ch.Table}, nil
	}
	if ch.Kind == lifecycle.RealDeleted {
		cur := curTable[ch.Table]
		delete(curTable, ch.Table)
		return Op{Kind: OpDropTable, Table: cur}, nil
	}
	return Op{}, fmt.Errorf("unexpected table change %q for %s", ch.Kind, ch.Table)
}

func compileColumnOp(ch lifecycle.Change, candTables map[string]schema.Table, curTable map[string]string, curColumn map[string]string) (Op, error) {
	tbl := curTable[ch.Table]
	key := colKey(ch.Table, ch.Column)
	candCol := colByName(candTables, ch.Table, ch.Column)
	if ch.Kind == lifecycle.Added {
		curColumn[key] = candCol.Name
		return Op{Kind: OpAddColumn, Table: tbl, Column: candCol.Name, Def: &candCol}, nil
	}
	if ch.Kind == lifecycle.ShadowMarked {
		cur := curColumn[key]
		curColumn[key] = schema.ShadowName(ch.Column)
		return Op{Kind: OpShadowMarkColumn, Table: tbl, Column: cur, To: schema.ShadowName(ch.Column)}, nil
	}
	if ch.Kind == lifecycle.ShadowRestored {
		cur := curColumn[key]
		curColumn[key] = ch.Column
		return Op{Kind: OpShadowRestoreColumn, Table: tbl, Column: cur, To: ch.Column}, nil
	}
	if ch.Kind == lifecycle.RealDeleted {
		cur := curColumn[key]
		delete(curColumn, key)
		return Op{Kind: OpDropColumn, Table: tbl, Column: cur}, nil
	}
	return Op{}, fmt.Errorf("unexpected column change %q for %s.%s", ch.Kind, ch.Table, ch.Column)
}

func colKey(table, column string) string {
	return table + "\x00" + schema.LogicalID(column)
}

func colByName(tables map[string]schema.Table, tableLid, colLid string) schema.Column {
	t := tables[tableLid]
	for _, c := range t.Columns {
		if schema.LogicalID(c.Name) == colLid {
			return c
		}
	}
	return schema.Column{Name: colLid}
}

func deriveSlug(op Op) string {
	var verb string
	switch op.Kind {
	case OpCreateTable:
		verb = "create"
	case OpAddColumn:
		verb = "add"
	case OpShadowMarkTable, OpShadowMarkColumn:
		verb = "shadow-mark"
	case OpShadowRestoreTable, OpShadowRestoreColumn:
		verb = "shadow-restore"
	case OpDropTable, OpDropColumn:
		verb = "drop"
	}
	object := op.Table
	if op.Column != "" {
		object = op.Column
	}
	if object == "" {
		object = string(op.Kind)
	}
	slug := verb + "-" + strings.ReplaceAll(schema.LogicalID(object), "_", "-")
	if len(slug) > 40 {
		slug = slug[:40]
	}
	return strings.Trim(slug, "-")
}
