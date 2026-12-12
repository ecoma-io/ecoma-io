// Suite quét know/artifacts của hook bản đồ chiến lược: fixture dựng cây thư
// mục YAML thật để kiểm tra thu thập artifact, lọc kind/relation và thứ tự
// output tất định.
package strategicmap_test

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/strategic-map/internal/strategicmap"
)

// writeArtifact viết một artifact YAML vào know/artifacts/<dir>/<name>.
func writeArtifact(t *testing.T, root, dir, name, content string) {
	t.Helper()
	absolute := filepath.Join(root, "know", "artifacts", dir, name)
	if err := os.MkdirAll(filepath.Dir(absolute), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func subdomainYAML(id, title, tier string) string {
	return `id: ` + id + `
kind: subdomain
title: ` + title + `
context: ecoma
status: approved
classification:
  tier: ` + tier + `
`
}

func contextYAML(id, title, context string, implements []string) string {
	var relations strings.Builder
	for _, target := range implements {
		relations.WriteString("  - type: implements\n    target: " + target + "\n")
	}
	return `id: ` + id + `
kind: bounded-context
title: ` + title + `
context: ` + context + `
status: approved
relations:
` + relations.String()
}

func otherKindYAML(id, kind string) string {
	return `id: ` + id + `
kind: ` + kind + `
title: Other
context: ledger
status: approved
relations:
  - type: implements
    target: ledger:invariant:conservation
`
}

func TestScanCollectsSubdomainsContextsAndImplementsEdges(t *testing.T) {
	root := t.TempDir()
	writeArtifact(t, root, "ecoma", "subdomain.yaml", subdomainYAML("ecoma:subdomain:marketplace", "marketplace", "core"))
	writeArtifact(t, root, "compute-listing", "bc.yaml", contextYAML("compute-listing:bounded-context:compute-listing", "Compute Listing", "compute-listing",
		[]string{"ecoma:subdomain:marketplace"}))
	writeArtifact(t, root, "pricing", "bc.yaml", contextYAML("pricing:bounded-context:pricing", "Pricing", "pricing",
		[]string{"ecoma:subdomain:marketplace"}))
	writeArtifact(t, root, "ledger", "bc.yaml", contextYAML("ledger:bounded-context:ledger", "Ledger", "ledger",
		[]string{"ecoma:subdomain:financial"}))
	writeArtifact(t, root, "ledger", "service.yaml", otherKindYAML("ledger:domain-service:transfer", "domain-service"))

	model, err := strategicmap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}

	if len(model.Subdomains) != 1 {
		t.Fatalf("subdomains = %+v, want only marketplace", model.Subdomains)
	}
	subdomain := model.Subdomains["ecoma:subdomain:marketplace"]
	if subdomain.Title != "marketplace" || subdomain.Tier != "core" {
		t.Fatalf("subdomain = %+v, want title marketplace tier core", subdomain)
	}
	if len(model.Contexts) != 3 {
		t.Fatalf("contexts = %+v, want 3 (other kinds ignored)", model.Contexts)
	}
	edge := model.Edges["ecoma:subdomain:marketplace"]
	if !reflect.DeepEqual(edge, []string{"compute-listing", "pricing"}) {
		t.Fatalf("marketplace edge = %q, want compute-listing and pricing", edge)
	}
	if _, ok := model.Edges["ledger:invariant:conservation"]; ok {
		t.Fatal("edge to a non-subdomain target must be ignored")
	}
}

func TestScanWalksContextDirectoriesRecursively(t *testing.T) {
	root := t.TempDir()
	writeArtifact(t, root, "ecoma", "subdomain.yaml", subdomainYAML("ecoma:subdomain:iam", "iam", "generic"))
	writeArtifact(t, root, filepath.Join("identity", "nested"), "bc.yaml", contextYAML("identity:bounded-context:identity", "Identity", "identity",
		[]string{"ecoma:subdomain:iam"}))

	model, err := strategicmap.Scan(root)
	if err != nil {
		t.Fatal(err)
	}

	if len(model.Contexts) != 1 || model.Contexts[0].Slug != "identity" {
		t.Fatalf("contexts = %+v, want identity", model.Contexts)
	}
}

func TestScanErrorsOnMalformedYAMLNamingThePath(t *testing.T) {
	root := t.TempDir()
	writeArtifact(t, root, "broken", "artifact.yaml", "not: [valid")

	if _, err := strategicmap.Scan(root); err == nil {
		t.Fatal("err = nil, want parse error naming the artifact path")
	} else if !strings.Contains(err.Error(), filepath.Join("know", "artifacts", "broken")) {
		t.Fatalf("err = %v, want it to name the artifact path", err)
	}
}

func TestScanErrorsOnArtifactMissingIDOrKind(t *testing.T) {
	root := t.TempDir()
	writeArtifact(t, root, "incomplete", "artifact.yaml", "title: No identity\ncontext: ecoma\n")

	if _, err := strategicmap.Scan(root); err == nil {
		t.Fatal("err = nil, want missing id or kind error")
	} else if !strings.Contains(err.Error(), "missing id or kind") {
		t.Fatalf("err = %v, want it to name the missing fields", err)
	}
}

func TestScanErrorsWhenKnowArtifactsMissing(t *testing.T) {
	root := t.TempDir()

	if _, err := strategicmap.Scan(root); err == nil {
		t.Fatal("err = nil, want missing know/artifacts error")
	}
}

func TestRenderLinesOrdersTiersFixedThenAlphabetical(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:zeta":  {ID: "ecoma:subdomain:zeta", Title: "zeta", Tier: "core"},
			"ecoma:subdomain:alpha": {ID: "ecoma:subdomain:alpha", Title: "alpha", Tier: "generic"},
			"ecoma:subdomain:micro": {ID: "ecoma:subdomain:micro", Title: "micro", Tier: "supporting"},
		},
		Contexts: []strategicmap.Context{
			{ID: "zulu:bounded-context:zulu", Slug: "zulu", Status: "approved"},
			{ID: "aaa:bounded-context:aaa", Slug: "aaa", Status: "approved"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:zeta":  {"zulu", "aaa"},
			"ecoma:subdomain:alpha": {"aaa"},
			"ecoma:subdomain:micro": {"zulu"},
		},
	}

	want := []string{
		"strategic-map (know/): 3 subdomains, 2 bounded contexts",
		"core: zeta: aaa, zulu",
		"supporting: micro: zulu",
		"generic: alpha: aaa",
	}
	if lines := strategicmap.RenderLines(model); !reflect.DeepEqual(lines, want) {
		t.Fatalf("lines = %q, want %q", lines, want)
	}
}

func TestRenderLinesPutsUnknownTiersAfterKnownOnes(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:beta": {ID: "ecoma:subdomain:beta", Title: "beta", Tier: "beta-tier"},
			"ecoma:subdomain:core": {ID: "ecoma:subdomain:core", Title: "core", Tier: "core"},
			"ecoma:subdomain:alfa": {ID: "ecoma:subdomain:alfa", Title: "alfa", Tier: "alpha-tier"},
		},
		Contexts: []strategicmap.Context{
			{ID: "c:bounded-context:c", Slug: "c", Status: "approved"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:beta": {"c"},
			"ecoma:subdomain:core": {"c"},
			"ecoma:subdomain:alfa": {"c"},
		},
	}

	lines := strategicmap.RenderLines(model)
	if lines[1] != "core: core: c" {
		t.Fatalf("lines[1] = %q, want the core tier first", lines[1])
	}
	if lines[2] != "alpha-tier: alfa: c" || lines[3] != "beta-tier: beta: c" {
		t.Fatalf("unknown tier lines = %q, want alphabetical after known tiers", lines[2:4])
	}
}

func TestRenderLinesListsUnclassifiedContextsOnlyWhenPresent(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:marketplace": {ID: "ecoma:subdomain:marketplace", Title: "marketplace", Tier: "core"},
		},
		Contexts: []strategicmap.Context{
			{ID: "pricing:bounded-context:pricing", Slug: "pricing", Status: "approved"},
			{ID: "ledger:bounded-context:ledger", Slug: "ledger", Status: "approved"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:marketplace": {"pricing"},
		},
	}

	want := []string{
		"strategic-map (know/): 1 subdomains, 2 bounded contexts",
		"core: marketplace: pricing",
		"unclassified contexts: ledger",
	}
	if lines := strategicmap.RenderLines(model); !reflect.DeepEqual(lines, want) {
		t.Fatalf("lines = %q, want %q", lines, want)
	}
}

func TestRenderLinesListsUnimplementedSubdomainsOnlyWhenPresent(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:marketplace": {ID: "ecoma:subdomain:marketplace", Title: "marketplace", Tier: "core"},
			"ecoma:subdomain:audit":       {ID: "ecoma:subdomain:audit", Title: "audit", Tier: "generic"},
		},
		Contexts: []strategicmap.Context{
			{ID: "pricing:bounded-context:pricing", Slug: "pricing", Status: "approved"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:marketplace": {"pricing"},
		},
	}

	want := []string{
		"strategic-map (know/): 2 subdomains, 1 bounded contexts",
		"core: marketplace: pricing",
		"unimplemented subdomains: audit",
	}
	if lines := strategicmap.RenderLines(model); !reflect.DeepEqual(lines, want) {
		t.Fatalf("lines = %q, want %q", lines, want)
	}
}

func TestRenderLinesCountsNotApprovedContextsInTheHeader(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:marketplace": {ID: "ecoma:subdomain:marketplace", Title: "marketplace", Tier: "core"},
		},
		Contexts: []strategicmap.Context{
			{ID: "pricing:bounded-context:pricing", Slug: "pricing", Status: "approved"},
			{ID: "ledger:bounded-context:ledger", Slug: "ledger", Status: "superseded"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:marketplace": {"pricing", "ledger"},
		},
	}

	header := strategicmap.RenderLines(model)[0]
	if header != "strategic-map (know/): 1 subdomains, 2 bounded contexts, 1 not approved" {
		t.Fatalf("header = %q, want the not-approved count", header)
	}
}

func TestRenderLinesOmitsDiagnosticLinesOnACleanMap(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:marketplace": {ID: "ecoma:subdomain:marketplace", Title: "marketplace", Tier: "core"},
		},
		Contexts: []strategicmap.Context{
			{ID: "pricing:bounded-context:pricing", Slug: "pricing", Status: "approved"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:marketplace": {"pricing"},
		},
	}

	want := []string{
		"strategic-map (know/): 1 subdomains, 1 bounded contexts",
		"core: marketplace: pricing",
	}
	if lines := strategicmap.RenderLines(model); !reflect.DeepEqual(lines, want) {
		t.Fatalf("lines = %q, want %q", lines, want)
	}
}

func TestRenderLinesFallsBackToIDWhenTitleEmpty(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{
			"ecoma:subdomain:marketplace": {ID: "ecoma:subdomain:marketplace", Tier: "core"},
		},
		Contexts: []strategicmap.Context{
			{ID: "pricing:bounded-context:pricing", Slug: "pricing", Status: "approved"},
		},
		Edges: map[string][]string{
			"ecoma:subdomain:marketplace": {"pricing"},
		},
	}

	if lines := strategicmap.RenderLines(model); lines[1] != "core: ecoma:subdomain:marketplace: pricing" {
		t.Fatalf("lines[1] = %q, want the id as display fallback", lines[1])
	}
}

func TestRenderLinesEmptyModelRendersHeaderOnly(t *testing.T) {
	model := strategicmap.Model{
		Subdomains: map[string]strategicmap.Subdomain{},
		Edges:      map[string][]string{},
	}

	want := []string{"strategic-map (know/): 0 subdomains, 0 bounded contexts"}
	if lines := strategicmap.RenderLines(model); !reflect.DeepEqual(lines, want) {
		t.Fatalf("lines = %q, want %q", lines, want)
	}
}
