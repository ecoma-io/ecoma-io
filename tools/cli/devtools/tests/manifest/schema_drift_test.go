package manifest_test

import (
	"context"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/manifest"

	"ecoma.io/libs/engineering/test-utils-go"
)

type schemaDoc struct {
	Properties map[string]json.RawMessage `json:"properties"`
	Defs       map[string]json.RawMessage `json:"$defs"`
}

type schemaShape struct {
	Properties  map[string]json.RawMessage `json:"properties"`
	Enum        []string                   `json:"enum"`
	PropertyNam *schemaShape               `json:"propertyNames"`
}

func loadSchema(t *testing.T) schemaDoc {
	t.Helper()
	raw, err := os.ReadFile("../../toolchain.schema.json")
	if err != nil {
		t.Fatalf("read schema: %v", err)
	}
	var doc schemaDoc
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("parse schema: %v", err)
	}
	return doc
}

// yamlKeys trả tên trường yaml của struct theo thứ tự khai báo.
func yamlKeys(v any) []string {
	typ := reflect.TypeOf(v)
	keys := make([]string, 0, typ.NumField())
	for field := range typ.Fields() {
		name, _, _ := strings.Cut(field.Tag.Get("yaml"), ",")
		if name != "" && name != "-" {
			keys = append(keys, name)
		}
	}
	return keys
}

func assertSameNames(t *testing.T, what string, got, want []string) {
	t.Helper()
	slices.Sort(got)
	slices.Sort(want)
	if !slices.Equal(got, want) {
		t.Fatalf("%s drifted from the Go struct: schema = %v, struct = %v", what, got, want)
	}
}

func defProperties(t *testing.T, doc schemaDoc, name string) []string {
	t.Helper()
	raw, ok := doc.Defs[name]
	if !ok {
		t.Fatalf("$defs.%s is missing from the schema", name)
	}
	var shape schemaShape
	if err := json.Unmarshal(raw, &shape); err != nil {
		t.Fatalf("parse $defs.%s: %v", name, err)
	}
	names := make([]string, 0, len(shape.Properties))
	for key := range shape.Properties {
		names = append(names, key)
	}
	return names
}

func TestSchemaHookEnumMatchesManifestAllowlist(t *testing.T) {
	doc := loadSchema(t)
	var githooks schemaShape
	if err := json.Unmarshal(doc.Properties["githooks"], &githooks); err != nil {
		t.Fatalf("parse githooks: %v", err)
	}
	if githooks.PropertyNam == nil {
		t.Fatal("githooks.propertyNames is missing")
	}
	enum := githooks.PropertyNam.Enum
	want := manifest.HookNames()
	slices.Sort(enum)
	slices.Sort(want)
	if !slices.Equal(enum, want) {
		t.Fatalf("githooks enum drifted: schema = %v, manifest = %v", enum, want)
	}
}

func TestSchemaRootPropertiesMatchManifestStruct(t *testing.T) {
	doc := loadSchema(t)
	names := make([]string, 0, len(doc.Properties))
	for key := range doc.Properties {
		names = append(names, key)
	}
	assertSameNames(t, "root properties", names, yamlKeys(manifest.Manifest{}))
}

func TestSchemaObjectShapesMatchStructs(t *testing.T) {
	doc := loadSchema(t)
	assertSameNames(t, "$defs.tool", defProperties(t, doc, "tool"), yamlKeys(manifest.Tool{}))
	assertSameNames(t, "$defs.asset", defProperties(t, doc, "asset"), yamlKeys(manifest.Asset{}))
	assertSameNames(t, "$defs.schemaPin", defProperties(t, doc, "schemaPin"), yamlKeys(manifest.SchemaPin{}))
	assertSameNames(t, "$defs.capability", defProperties(t, doc, "capability"), yamlKeys(manifest.Capability{}))
	assertSameNames(t, "$defs.scope", defProperties(t, doc, "scope"), yamlKeys(manifest.Scope{}))
	assertSameNames(t, "$defs.class", defProperties(t, doc, "class"), yamlKeys(manifest.Class{}))
	assertSameNames(t, "$defs.gitHook", defProperties(t, doc, "gitHook"), yamlKeys(manifest.GitHook{}))
	assertSameNames(t, "$defs.hookJob", defProperties(t, doc, "hookJob"), yamlKeys(manifest.HookJob{}))
}

func TestHookNamesGoldenAgainstInstalledGit(t *testing.T) {
	repo := testutils.NewGitRepo(t)
	version := gitVersion(t)

	hooksDir := filepath.Join(repo.Dir, ".git", "hooks")
	entries, err := os.ReadDir(hooksDir)
	if err != nil {
		t.Fatalf("read hooks dir: %v", err)
	}
	var samples []string
	for _, entry := range entries {
		if name, ok := strings.CutSuffix(entry.Name(), ".sample"); ok {
			samples = append(samples, name)
		}
	}
	if len(samples) == 0 {
		t.Fatalf("%s ships no hook samples; the golden check would be vacuous", version)
	}
	allow := manifest.HookNames()
	for _, sample := range samples {
		if !slices.Contains(allow, sample) {
			t.Fatalf("%s ships hook sample %q that the manifest allowlist rejects; add it to gitHookNames and toolchain.schema.json", version, sample)
		}
	}
}

func gitVersion(t *testing.T) string {
	t.Helper()
	out, err := exec.CommandContext(context.Background(), "git", "version").Output()
	if err != nil {
		t.Fatalf("git version: %v", err)
	}
	return strings.TrimSpace(string(out))
}
