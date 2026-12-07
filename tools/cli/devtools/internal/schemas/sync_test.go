package schemas

import (
	"testing"

	"ecoma.io/tools/cli/devtools/internal/manifest"
)

func TestExtractSchemaRefsReadsJSONSchemaProperty(t *testing.T) {
	contents := `{
  "$schema": "https://json.schemastore.org/prettierrc",
  "x": 1
}
`
	got := ExtractSchemaRefs(contents, ".prettierrc.json")
	if len(got) != 1 || got[0] != "https://json.schemastore.org/prettierrc" {
		t.Fatalf("refs = %v, want the remote schema URL", got)
	}
}

func TestExtractSchemaRefsReadsYAMLCommentDirective(t *testing.T) {
	contents := "# yaml-language-server: $schema=https://example.com/a.json\nkey: value\n"
	got := ExtractSchemaRefs(contents, "x.yml")
	if len(got) != 1 || got[0] != "https://example.com/a.json" {
		t.Fatalf("refs = %v, want the directive URL", got)
	}
}

func TestExtractSchemaRefsReadsYAMLSchemaKey(t *testing.T) {
	contents := "$schema: https://example.com/b.json\nkey: value\n"
	got := ExtractSchemaRefs(contents, "x.yaml")
	if len(got) != 1 || got[0] != "https://example.com/b.json" {
		t.Fatalf("refs = %v, want the key URL", got)
	}
}

func TestExtractSchemaRefsReadsTOMLSchemaKey(t *testing.T) {
	contents := "$schema = 'https://example.com/c.json'\nkey = 1\n"
	got := ExtractSchemaRefs(contents, "x.toml")
	if len(got) != 1 || got[0] != "https://example.com/c.json" {
		t.Fatalf("refs = %v, want the key URL", got)
	}
}

func TestExtractSchemaRefsDropsNonRemoteRefs(t *testing.T) {
	contents := `{"$schema": "./local.json", "$schema2": "none"}`
	got := ExtractSchemaRefs(contents, "x.json")
	if len(got) != 0 {
		t.Fatalf("refs = %v, want none (relative path and sentinel)", got)
	}
}

func TestDeriveSchemaFileNameJoinsPathSegments(t *testing.T) {
	if _, err := DeriveSchemaFileName("https://example.com/~/~"); err == nil {
		t.Fatal("expected error for path with no safe characters")
	}
	got, err := DeriveSchemaFileName("https://json.schemastore.org/prettierrc.json")
	if err != nil {
		t.Fatalf("DeriveSchemaFileName: %v", err)
	}
	if got != "prettierrc.json" {
		t.Fatalf("name = %q, want prettierrc.json", got)
	}
}

func TestDeriveSchemaFileNameKeepsDistinctDraftsDistinct(t *testing.T) {
	draft04, err := DeriveSchemaFileName("https://example.com/draft-04/schema")
	if err != nil || draft04 != "draft-04-schema.json" {
		t.Fatalf("draft-04 name = %q, %v", draft04, err)
	}
	draft07, err := DeriveSchemaFileName("https://example.com/draft-07/schema")
	if err != nil || draft07 != "draft-07-schema.json" {
		t.Fatalf("draft-07 name = %q, %v", draft07, err)
	}
}

func TestDeriveSchemaFileNameStripsTraversalSegments(t *testing.T) {
	got, err := DeriveSchemaFileName("https://example.com/a/../../etc/passwd")
	if err != nil {
		t.Fatalf("DeriveSchemaFileName: %v", err)
	}
	if got != "a-etc-passwd.json" {
		t.Fatalf("name = %q, want a-etc-passwd.json", got)
	}
}

func TestExtractSchemaDependenciesResolvesRelativeRefsAgainstID(t *testing.T) {
	contents := `{
  "$id": "https://example.com/base/",
  "allOf": [{"$ref": "sub.json#"}],
  "x": {"$ref": "https://other.example.org/abs.json"}
}`
	got := ExtractSchemaDependencies(contents, "https://example.com/base/main.json")
	want := []string{"https://example.com/base/sub.json", "https://other.example.org/abs.json"}
	if len(got) != len(want) {
		t.Fatalf("deps = %v, want %v", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("deps[%d] = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestExtractSchemaDependenciesIgnoresLocalRefsAndBadJSON(t *testing.T) {
	if got := ExtractSchemaDependencies(`{"$ref": "#/definitions/x"}`, "https://example.com/a.json"); len(got) != 0 {
		t.Fatalf("deps = %v, want none for local ref", got)
	}
	if got := ExtractSchemaDependencies(`not json`, "https://example.com/a.json"); len(got) != 0 {
		t.Fatalf("deps = %v, want none for non-JSON content", got)
	}
}

func TestInterpolateVersionSubstitutesTemplate(t *testing.T) {
	got := InterpolateVersion("https://example.com/v{{version}}/schema.json", "1.2.3")
	if got != "https://example.com/v1.2.3/schema.json" {
		t.Fatalf("url = %q", got)
	}
}

func TestBuildSchemaSyncPlanDedupesDeclaredVariants(t *testing.T) {
	m := &manifest.Manifest{SchemaVersion: manifest.SchemaVersion, Tools: map[string]manifest.Tool{}}
	plan, err := BuildSchemaSyncPlan(m, []string{
		"http://json.schemastore.org/prettierrc.json",
		"https://json.schemastore.org/prettierrc.json#",
	})
	if err != nil {
		t.Fatalf("BuildSchemaSyncPlan: %v", err)
	}
	if len(plan.Downloads) != 1 || plan.Downloads[0].URL != "https://json.schemastore.org/prettierrc.json" {
		t.Fatalf("downloads = %+v, want one https variant", plan.Downloads)
	}
	if plan.Downloads[0].File != "prettierrc.json" {
		t.Fatalf("file = %q", plan.Downloads[0].File)
	}
	for _, ref := range []string{
		"http://json.schemastore.org/prettierrc.json",
		"https://json.schemastore.org/prettierrc.json",
		"https://json.schemastore.org/prettierrc.json#",
		"https://www.schemastore.org/prettierrc.json",
	} {
		if plan.Catalog[ref] != "prettierrc.json" {
			t.Fatalf("catalog[%q] = %q", ref, plan.Catalog[ref])
		}
	}
}

func TestBuildSchemaSyncPlanPinsInterpolatedURLs(t *testing.T) {
	m := &manifest.Manifest{
		SchemaVersion: manifest.SchemaVersion,
		Tools: map[string]manifest.Tool{
			"actionlint": {
				Version: "1.7.7",
				Schemas: []manifest.SchemaPin{{File: "actionlint.json", URL: "https://example.com/v{{version}}/schema.json"}},
			},
		},
	}
	plan, err := BuildSchemaSyncPlan(m, nil)
	if err != nil {
		t.Fatalf("BuildSchemaSyncPlan: %v", err)
	}
	if len(plan.Downloads) != 1 || plan.Downloads[0].URL != "https://example.com/v1.7.7/schema.json" || plan.Downloads[0].File != "actionlint.json" {
		t.Fatalf("downloads = %+v", plan.Downloads)
	}
}

func TestBuildSchemaSyncPlanRejectsDuplicatePinFile(t *testing.T) {
	m := &manifest.Manifest{
		SchemaVersion: manifest.SchemaVersion,
		Tools: map[string]manifest.Tool{
			"a": {Version: "1.0.0", Schemas: []manifest.SchemaPin{{File: "same.json", URL: "https://example.com/a.json"}}},
			"b": {Version: "1.0.0", Schemas: []manifest.SchemaPin{{File: "same.json", URL: "https://example.com/b.json"}}},
		},
	}
	if _, err := BuildSchemaSyncPlan(m, nil); err == nil {
		t.Fatal("BuildSchemaSyncPlan expected duplicate-pin error")
	}
}

func TestBuildSchemaSyncPlanRejectsPinDerivedNameCollision(t *testing.T) {
	m := &manifest.Manifest{
		SchemaVersion: manifest.SchemaVersion,
		Tools: map[string]manifest.Tool{
			"a": {Version: "1.0.0", Schemas: []manifest.SchemaPin{{File: "prettierrc.json", URL: "https://example.com/pin.json"}}},
		},
	}
	_, err := BuildSchemaSyncPlan(m, []string{"https://json.schemastore.org/prettierrc.json"})
	if err == nil {
		t.Fatal("BuildSchemaSyncPlan expected collision error")
	}
}
