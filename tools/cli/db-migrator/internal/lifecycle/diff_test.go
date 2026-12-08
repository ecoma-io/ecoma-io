package lifecycle

import (
	"testing"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

func col(name, typ string) schema.Column {
	return schema.Column{Name: name, Type: typ}
}

func pk(c schema.Column) schema.Column {
	c.PrimaryKey = true
	return c
}

func sch(tables ...schema.Table) schema.Schema {
	return schema.Schema{FormatVersion: schema.FormatVersion, Tables: tables}
}

func tbl(name string, cols ...schema.Column) schema.Table {
	return schema.Table{Name: name, Columns: cols}
}

func uniq(c schema.Column) schema.Column {
	c.Unique = true
	return c
}

func nullable(c schema.Column) schema.Column {
	c.Nullable = true
	return c
}

func assertKinds(t *testing.T, got []Change, want ...ChangeKind) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("want kinds %v, got %+v", want, got)
	}
	for i := range want {
		if got[i].Kind != want[i] {
			t.Fatalf("want kinds %v, got %+v", want, got)
		}
	}
}

func TestDiffFullTransitionMatrix(t *testing.T) {
	users := func(cols ...schema.Column) schema.Table {
		base := []schema.Column{pk(col("id", "uuid")), uniq(col("email", "text"))}
		return tbl("users", append(base, cols...)...)
	}
	legacy := tbl("legacy", pk(col("id", "uuid")))
	shadowLegacy := tbl("___legacy", pk(col("id", "uuid")))
	age := func() schema.Column { return nullable(col("age", "int")) }
	shadowAge := func() schema.Column { return nullable(col("___age", "int")) }

	cases := []struct {
		name string
		base schema.Schema
		cand schema.Schema
		want []ChangeKind
	}{
		{
			name: "unchanged name matches and shadow state persists",
			base: sch(users(age()), shadowLegacy),
			cand: sch(users(age()), shadowLegacy),
			want: []ChangeKind{ShadowPersisted},
		},
		{
			name: "additive table and column are valid",
			base: sch(users(age()), shadowLegacy),
			cand: sch(users(age(), col("phone", "text")), shadowLegacy, tbl("audit", col("at", "timestamptz"))),
			want: []ChangeKind{Added, ShadowPersisted, Added},
		},
		{
			name: "shadow mark of an existing table is valid",
			base: sch(users(), legacy),
			cand: sch(users(), shadowLegacy),
			want: []ChangeKind{ShadowMarked},
		},
		{
			name: "cancel shadow deletion restores the exact identifier",
			base: sch(users(), shadowLegacy),
			cand: sch(users(), legacy),
			want: []ChangeKind{ShadowRestored},
		},
		{
			name: "missing shadow-marked object is a valid real delete",
			base: sch(users(), shadowLegacy),
			cand: sch(users()),
			want: []ChangeKind{RealDeleted},
		},
		{
			name: "missing unmarked table is raw deletion",
			base: sch(users(), shadowLegacy),
			cand: sch(shadowLegacy),
			want: []ChangeKind{ShadowPersisted, RawDeleted},
		},
		{
			name: "unmarked column deletion is raw deletion",
			base: sch(users(age()), shadowLegacy),
			cand: sch(users(), shadowLegacy),
			want: []ChangeKind{ShadowPersisted, RawDeleted},
		},
		{
			name: "shadow mark of an existing column is valid",
			base: sch(users(age()), shadowLegacy),
			cand: sch(users(shadowAge()), shadowLegacy),
			want: []ChangeKind{ShadowPersisted, ShadowMarked},
		},
		{
			name: "real delete of a shadow-marked column is valid",
			base: sch(users(shadowAge()), shadowLegacy),
			cand: sch(users(), shadowLegacy),
			want: []ChangeKind{ShadowPersisted, RealDeleted},
		},
		{
			name: "cancel shadow deletion of a column",
			base: sch(users(shadowAge()), shadowLegacy),
			cand: sch(users(age()), shadowLegacy),
			want: []ChangeKind{ShadowPersisted, ShadowRestored},
		},
		{
			name: "column rename without retention is raw deletion and never inferred",
			base: sch(users(age()), shadowLegacy),
			cand: sch(users(uniq(col("email_address", "text"))), shadowLegacy),
			want: []ChangeKind{ShadowPersisted, RawDeleted, Added},
		},
		{
			name: "column addition alongside retained original is purely additive",
			base: sch(users(age()), shadowLegacy),
			cand: sch(users(age(), col("email_address", "text")), shadowLegacy),
			want: []ChangeKind{ShadowPersisted, Added},
		},
		{
			name: "shadow mark referencing unknown original is a violation",
			base: sch(users(), shadowLegacy),
			cand: sch(users(), shadowLegacy, tbl("___ghost", pk(col("id", "uuid")))),
			want: []ChangeKind{UnknownShadow, ShadowPersisted},
		},
		{
			name: "shadow rename composes into real delete plus unknown shadow violation",
			base: sch(users(), shadowLegacy),
			cand: sch(users(), tbl("___legacy_v2", pk(col("id", "uuid")))),
			want: []ChangeKind{RealDeleted, UnknownShadow},
		},
		{
			name: "whole-table rename is raw deletion plus addition",
			base: sch(users(), legacy),
			cand: sch(tbl("users_renamed", pk(col("id", "uuid"))), legacy),
			want: []ChangeKind{RawDeleted, Added},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			assertKinds(t, Diff(tc.base, tc.cand), tc.want...)
		})
	}
}

func TestDiffAttributeDriftIsBreakingInEveryMatchedRow(t *testing.T) {
	baseCol := func(name string) schema.Column { return nullable(col(name, "int")) }
	typeID := func(c schema.Column) string { return c.Type }
	cases := []struct {
		name     string
		baseName string
		candName string
		mutate   func(*schema.Column)
		field    string
	}{
		{name: "name match type change", baseName: "age", candName: "age", mutate: func(c *schema.Column) { c.Type = "bigint" }, field: "type"},
		{name: "name match nullable narrowing", baseName: "age", candName: "age", mutate: func(c *schema.Column) { c.Nullable = false }, field: "nullable"},
		{name: "name match primary key change", baseName: "age", candName: "age", mutate: func(c *schema.Column) { c.PrimaryKey = true }, field: "primaryKey"},
		{name: "name match unique change", baseName: "age", candName: "age", mutate: func(c *schema.Column) { c.Unique = true }, field: "unique"},
		{name: "shadow state persists with type drift", baseName: "___age", candName: "___age", mutate: func(c *schema.Column) { c.Type = "bigint" }, field: "type"},
		{name: "shadow mark with attribute drift", baseName: "age", candName: "___age", mutate: func(c *schema.Column) { c.Type = "bigint" }, field: "type"},
		{name: "restore with attribute drift", baseName: "___age", candName: "age", mutate: func(c *schema.Column) { c.Type = "bigint" }, field: "type"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			base := sch(tbl("users", pk(col("id", "uuid")), baseCol(tc.baseName)))
			cand := baseCol(tc.candName)
			tc.mutate(&cand)
			if typeID(cand) == "" {
				t.Fatal("setup error")
			}
			candidate := sch(tbl("users", pk(col("id", "uuid")), cand))
			changes := Diff(base, candidate)
			found := false
			for _, c := range changes {
				if c.Kind == AttrChanged && c.Field == tc.field {
					found = true
				}
			}
			if !found {
				t.Fatalf("want AttrChanged field %s, got %+v", tc.field, changes)
			}
			findings := Lint(base, candidate)
			if len(findings) == 0 || findings[0].Severity != SeverityBreaking {
				t.Fatalf("want breaking finding, got %+v", findings)
			}
		})
	}
}

func TestDiffColumnRecursionInsideShadowMarkedTable(t *testing.T) {
	base := sch(tbl("users", pk(col("id", "uuid")), col("email", "text")))

	assertKinds(t, Diff(base, sch(tbl("___users", pk(col("id", "uuid")), col("email", "text"), col("note", "text")))),
		ShadowMarked, Added)
	assertKinds(t, Diff(base, sch(tbl("___users", pk(col("id", "uuid"))))),
		ShadowMarked, RawDeleted)
	assertKinds(t, Diff(base, sch(tbl("___users", pk(col("id", "uuid")), col("___email", "text")))),
		ShadowMarked, ShadowMarked)
	assertKinds(t, Diff(base, sch(tbl("___users", pk(col("id", "uuid")), col("email", "text"), col("___ghost", "text")))),
		ShadowMarked, UnknownShadow)
	shadowBase := sch(tbl("___users", pk(col("id", "uuid")), col("email", "text")))
	assertKinds(t, Diff(shadowBase, sch()), RealDeleted)
	assertKinds(t, Diff(base, sch()), RawDeleted)
}

func TestDiffChangeDetails(t *testing.T) {
	base := sch(tbl("users", nullable(col("age", "int"))))
	cand := sch(tbl("users", nullable(col("age", "bigint"))))
	changes := Diff(base, cand)
	if len(changes) != 1 {
		t.Fatalf("want one change, got %+v", changes)
	}
	c := changes[0]
	if c.Field != "type" || c.From != "int" || c.To != "bigint" || c.Table != "users" || c.Column != "age" {
		t.Fatalf("unexpected change details: %+v", c)
	}
}

func TestLintFindingsIdentifyObjectsAndRules(t *testing.T) {
	base := sch(
		tbl("users", pk(col("id", "uuid")), col("email", "text")),
		tbl("legacy", col("data", "text")),
	)
	cand := sch(
		tbl("users", pk(col("id", "uuid")), col("email", "bigint")),
		tbl("___phantom", col("data", "text")),
	)
	findings := Lint(base, cand)
	rules := map[string]bool{}
	for _, f := range findings {
		rules[f.Rule] = true
		if f.Message == "" {
			t.Fatalf("finding must carry a message: %+v", f)
		}
	}
	for _, want := range []string{RuleAttributeChange, RuleUnknownShadow, RuleDeleteWithoutShadow} {
		if !rules[want] {
			t.Fatalf("missing rule %q in %+v", want, findings)
		}
	}
	var deleted bool
	for _, f := range findings {
		if f.Rule == RuleDeleteWithoutShadow && f.Object == "table legacy" {
			deleted = true
		}
	}
	if !deleted {
		t.Fatalf("delete finding must identify the object: %+v", findings)
	}
}

func TestLintCleanSchemaProducesNoFindings(t *testing.T) {
	base := sch(tbl("users", pk(col("id", "uuid"))))
	cand := sch(tbl("users", pk(col("id", "uuid"))), tbl("audit", col("at", "timestamptz")))
	if findings := Lint(base, cand); len(findings) != 0 {
		t.Fatalf("want no findings, got %+v", findings)
	}
}

func TestAllowBreakingDowngradesOnlyBreaking(t *testing.T) {
	findings := []Finding{
		{Severity: SeverityBreaking, Rule: RuleDeleteWithoutShadow},
		{Severity: SeverityViolation, Rule: RuleUnknownShadow},
	}
	blocking, warnings := AllowBreaking(findings)
	if len(blocking) != 1 || blocking[0].Rule != RuleUnknownShadow {
		t.Fatalf("violation must keep blocking: %+v", blocking)
	}
	if len(warnings) != 1 || warnings[0].Rule != RuleDeleteWithoutShadow {
		t.Fatalf("breaking must downgrade: %+v", warnings)
	}
}

func TestDiffEmptyBaselineAddsEverything(t *testing.T) {
	cand := sch(tbl("users", pk(col("id", "uuid"))))
	assertKinds(t, Diff(sch(), cand), Added)
	if findings := Lint(sch(), cand); len(findings) != 0 {
		t.Fatalf("bootstrap additions must lint clean: %+v", findings)
	}
}
