// Suite trích path từ payload hook của agent (Claude Code / OpenCode).
package payload_test

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"ecoma.io/tools/agent-hooks/lint/internal/payload"
)

var twoFilePatch = joinLines(
	"diff --git a/src/a.ts b/src/a.ts",
	"index 111..222 100644",
	"--- a/src/a.ts",
	"+++ b/src/a.ts",
	"@@ -1,1 +1,1 @@",
	"-old",
	"+new",
	"diff --git a/src/b.ts b/src/b.ts",
	"index 333..444 100644",
	"--- a/src/b.ts",
	"+++ b/src/b.ts",
	"@@ -1,1 +1,1 @@",
	"-old",
	"+new",
)

func joinLines(lines ...string) string {
	return strings.Join(lines, "\n")
}

func TestRawPathsCollectsSinglePathFieldsFromAllKnownAliases(t *testing.T) {
	raw := payload.RawPathsFromToolInput(map[string]any{
		"path":      "a.ts",
		"filePath":  "b.ts",
		"file_path": "c.ts",
	})
	want := []string{"a.ts", "b.ts", "c.ts"}
	if !reflect.DeepEqual(raw, want) {
		t.Fatalf("raw = %q, want %q", raw, want)
	}
}

func TestRawPathsCollectsNotebookPathForNotebookEditPayloads(t *testing.T) {
	raw := payload.RawPathsFromToolInput(map[string]any{"notebook_path": "nb.ipynb"})
	if !reflect.DeepEqual(raw, []string{"nb.ipynb"}) {
		t.Fatalf("raw = %q, want [nb.ipynb]", raw)
	}
}

func TestRawPathsExtractsFilePathsFromUnifiedDiffHeaders(t *testing.T) {
	for _, field := range []string{"patch", "diff", "content"} {
		raw := payload.RawPathsFromToolInput(map[string]any{field: twoFilePatch})
		want := []string{"src/a.ts", "src/b.ts"}
		if !reflect.DeepEqual(raw, want) {
			t.Fatalf("field %q: raw = %q, want %q", field, raw, want)
		}
	}
}

func TestRawPathsSkipsContentDiffExtractionWhenExplicitPathFieldPresent(t *testing.T) {
	cases := []map[string]any{
		{"file_path": "doc.md", "content": twoFilePatch},
		{"path": "a.ts", "content": twoFilePatch},
		{"notebook_path": "n.ipynb", "content": twoFilePatch},
	}
	for _, toolInput := range cases {
		raw := payload.RawPathsFromToolInput(toolInput)
		if len(raw) != 1 {
			t.Fatalf("toolInput %v: raw = %q, want exactly the explicit path", toolInput, raw)
		}
	}
}

func TestRawPathsStillExtractsPatchFieldsAlongsideExplicitPathField(t *testing.T) {
	raw := payload.RawPathsFromToolInput(map[string]any{"file_path": "a.ts", "patch": twoFilePatch})
	want := []string{"a.ts", "src/a.ts", "src/b.ts"}
	if !reflect.DeepEqual(raw, want) {
		t.Fatalf("raw = %q, want %q", raw, want)
	}
}

func TestRawPathsExtractsPathsFromCombinedPatches(t *testing.T) {
	combined := joinLines(
		"diff --cc src/conflict.ts",
		"index 111,222..333",
		"--- a/src/conflict.ts",
		"+++ b/src/conflict.ts",
		"@@@ -1,2 -1,2 +1,3 @@@",
		" base",
		"++ resolved",
	)
	raw := payload.RawPathsFromToolInput(map[string]any{"patch": combined})
	if !reflect.DeepEqual(raw, []string{"src/conflict.ts"}) {
		t.Fatalf("raw = %q, want [src/conflict.ts]", raw)
	}
}

func TestRawPathsAcceptsCombinedHunksWithoutDiffHeader(t *testing.T) {
	hunksOnly := joinLines("--- a/x.ts", "+++ b/x.ts", "@@@ -1 +1 @@@", "+x")
	raw := payload.RawPathsFromToolInput(map[string]any{"patch": hunksOnly})
	if !reflect.DeepEqual(raw, []string{"x.ts"}) {
		t.Fatalf("raw = %q, want [x.ts]", raw)
	}
}

func TestRawPathsUnquotesAndUnescapesGitQuotedDiffTargets(t *testing.T) {
	quoted := joinLines(
		`diff --git "a/x y.ts" "b/x y.ts"`,
		`--- "a/x y.ts"`,
		`+++ "b/x y.ts"`,
		"@@ -1 +1 @@",
		"+x",
	)
	if raw := payload.RawPathsFromToolInput(map[string]any{"patch": quoted}); !reflect.DeepEqual(raw, []string{"x y.ts"}) {
		t.Fatalf("raw = %q, want [x y.ts]", raw)
	}

	for input, want := range map[string]string{
		"+++ \"b/we\\\"ird.ts\"\n@@ -1 +1 @@\n+x":     `we"ird.ts`,
		"+++ \"b/back\\\\slash.ts\"\n@@ -1 +1 @@\n+x": `back\slash.ts`,
	} {
		raw := payload.RawPathsFromToolInput(map[string]any{"patch": input})
		if !reflect.DeepEqual(raw, []string{want}) {
			t.Fatalf("input %q: raw = %q, want [%q]", input, raw, want)
		}
	}
}

func TestRawPathsIgnoresDevNullMarkersForDeletedFiles(t *testing.T) {
	deletedFilePatch := joinLines(
		"diff --git a/gone.ts b/gone.ts",
		"deleted file mode 100644",
		"index 111..000 100644",
		"--- a/gone.ts",
		"+++ /dev/null",
		"@@ -1 +0,0 @@",
		"-x",
	)
	raw := payload.RawPathsFromToolInput(map[string]any{"patch": deletedFilePatch})
	if len(raw) != 0 {
		t.Fatalf("raw = %q, want empty", raw)
	}
}

func TestRawPathsIgnoresStringFieldsThatAreNotUnifiedDiffs(t *testing.T) {
	if raw := payload.RawPathsFromToolInput(map[string]any{"content": "+++ b/src/a.ts\n-1\n+2\n"}); len(raw) != 0 {
		t.Fatalf("raw = %q, want empty", raw)
	}
	if raw := payload.RawPathsFromToolInput(map[string]any{"patch": "hello world"}); len(raw) != 0 {
		t.Fatalf("raw = %q, want empty", raw)
	}
}

func TestRawPathsCollectsStringsAndObjectsFromFilesAndEdits(t *testing.T) {
	raw := payload.RawPathsFromToolInput(map[string]any{
		"files": []any{"f1.ts", map[string]any{"path": "f2.ts"}, map[string]any{"filePath": "f3.ts"}, 42, nil},
		"edits": []any{map[string]any{"path": "e1.ts"}, "e2.ts"},
	})
	want := []string{"f1.ts", "f2.ts", "f3.ts", "e1.ts", "e2.ts"}
	if !reflect.DeepEqual(raw, want) {
		t.Fatalf("raw = %q, want %q", raw, want)
	}
}

func TestRawPathsIgnoresNonStringSingleFieldsAndNonListArrays(t *testing.T) {
	raw := payload.RawPathsFromToolInput(map[string]any{
		"path":  123,
		"files": "not-a-list",
		"edits": map[string]any{"path": "x"},
	})
	if len(raw) != 0 {
		t.Fatalf("raw = %q, want empty", raw)
	}
}

func TestRawPathsReturnsEmptyForNilToolInput(t *testing.T) {
	if raw := payload.RawPathsFromToolInput(nil); len(raw) != 0 {
		t.Fatalf("raw = %q, want empty", raw)
	}
}

func newRoot(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "src"), 0o750); err != nil {
		t.Fatal(err)
	}
	return root
}

func writeFile(t *testing.T, root, name string) string {
	t.Helper()
	absolute := filepath.Join(root, name)
	if err := os.MkdirAll(filepath.Dir(absolute), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(absolute, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	return absolute
}

func TestExtractHookFilesResolvesRelativePathsAgainstRootAndKeepsAbsolute(t *testing.T) {
	root := newRoot(t)
	kept := writeFile(t, root, filepath.Join("src", "a.ts"))
	absolute := writeFile(t, root, "b.ts")

	files := payload.Payload{ToolInput: map[string]any{"file_path": "src/a.ts"}}.ExtractHookFiles(root)
	if !reflect.DeepEqual(files, []string{kept}) {
		t.Fatalf("files = %q, want [%q]", files, kept)
	}

	files = payload.Payload{ToolInput: map[string]any{"file_path": absolute}}.ExtractHookFiles(root)
	if !reflect.DeepEqual(files, []string{absolute}) {
		t.Fatalf("files = %q, want [%q]", files, absolute)
	}
}

func TestExtractHookFilesSkipsFilesOutsideRootIncludingDotDotEscapes(t *testing.T) {
	root := newRoot(t)
	outside := filepath.Join(t.TempDir(), "outside.ts")
	if err := os.WriteFile(outside, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}

	files := payload.Payload{ToolInput: map[string]any{"file_path": outside}}.ExtractHookFiles(root)
	if len(files) != 0 {
		t.Fatalf("files = %q, want empty", files)
	}
	files = payload.Payload{ToolInput: map[string]any{"file_path": "../package.json"}}.ExtractHookFiles(root)
	if len(files) != 0 {
		t.Fatalf("dotdot escape: files = %q, want empty", files)
	}
}

func TestExtractHookFilesSkipsMissingFilesAndDirectories(t *testing.T) {
	root := newRoot(t)
	if files := (payload.Payload{ToolInput: map[string]any{"file_path": "nope.ts"}}).ExtractHookFiles(root); len(files) != 0 {
		t.Fatalf("files = %q, want empty", files)
	}
	if files := (payload.Payload{ToolInput: map[string]any{"file_path": "src"}}).ExtractHookFiles(root); len(files) != 0 {
		t.Fatalf("directory: files = %q, want empty", files)
	}
}

func TestExtractHookFilesDeduplicatesPreservingFirstSeenOrder(t *testing.T) {
	root := newRoot(t)
	a := writeFile(t, root, filepath.Join("src", "a.ts"))
	b := writeFile(t, root, filepath.Join("src", "b.ts"))

	files := (payload.Payload{ToolInput: map[string]any{
		"files": []any{"src/a.ts", "src/b.ts", "src/a.ts"},
	}}).ExtractHookFiles(root)
	if !reflect.DeepEqual(files, []string{a, b}) {
		t.Fatalf("files = %q, want [%q %q]", files, a, b)
	}
}

func TestExtractHookFilesTreatsRootItselfAsOutsideKeptSet(t *testing.T) {
	root := newRoot(t)
	files := (payload.Payload{ToolInput: map[string]any{"file_path": root}}).ExtractHookFiles(root)
	if len(files) != 0 {
		t.Fatalf("files = %q, want empty", files)
	}
}

func TestExtractHookFilesReturnsEmptyForPayloadWithoutToolInput(t *testing.T) {
	files := payload.Payload{}.ExtractHookFiles(t.TempDir())
	if len(files) != 0 {
		t.Fatalf("files = %q, want empty", files)
	}
}

func TestExtractHookFilesKeepsBothFilesNamedByTwoFilePatch(t *testing.T) {
	root := newRoot(t)
	a := writeFile(t, root, filepath.Join("src", "a.ts"))
	b := writeFile(t, root, filepath.Join("src", "b.ts"))

	files := (payload.Payload{ToolInput: map[string]any{"patch": twoFilePatch}}).ExtractHookFiles(root)
	if !reflect.DeepEqual(files, []string{a, b}) {
		t.Fatalf("files = %q, want [%q %q]", files, a, b)
	}
}

func TestExtractHookFilesKeepsOnlyExplicitFilePathWhenContentEmbedsDiffLikeText(t *testing.T) {
	root := newRoot(t)
	doc := writeFile(t, root, "doc.md")
	writeFile(t, root, filepath.Join("src", "a.ts"))
	writeFile(t, root, filepath.Join("src", "b.ts"))

	files := (payload.Payload{ToolInput: map[string]any{
		"file_path": "doc.md",
		"content":   twoFilePatch,
	}}).ExtractHookFiles(root)
	if !reflect.DeepEqual(files, []string{doc}) {
		t.Fatalf("files = %q, want [%q]", files, doc)
	}
}
