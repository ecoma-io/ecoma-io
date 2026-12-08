package tests

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"ecoma.io/tools/cli/db-migrator/internal/release"
	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

func fakeGh(t *testing.T, script string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "gh")
	// #nosec G306 -- Why: fake gh executable phải có bit execute để được gọi
	// như một binary; Safety: script do test sinh, thư mục t.TempDir() chỉ tồn
	// tại trong vòng đời test; Scope: đúng một lời gọi WriteFile.
	if err := os.WriteFile(path, []byte("#!/bin/sh\n"+script), 0o700); err != nil {
		t.Fatal(err)
	}
	return path
}

func listScript(pages map[int]string) string {
	s := `if [ "$1" = release ] && [ "$2" = list ]; then
  case "$6" in
`
	var sSb32 strings.Builder
	for page, body := range pages {
		sSb32.WriteString("    " + strconv.Itoa(page) + ") printf '%s' '" + body + "' ;;\n")
	}
	s += sSb32.String()
	s += `    *) exit 0 ;;
  esac
  exit 0
fi
`
	return s
}

func fetchWithGh(t *testing.T, bin string, opts release.ResolveOptions) (schema.Schema, string, error) {
	t.Helper()
	store := release.NewGHStore(bin, 10*time.Second)
	s, tag, err := release.FetchBaselineSystem(context.Background(), store, opts)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("fetch baseline via gh: %w", err)
	}
	return s, tag, nil
}

func TestGHListPaginatesUntilEmptyPage(t *testing.T) {
	dir := t.TempDir()
	v1, s1 := artifactPair(t, emptySchema())
	v2, s2 := artifactPair(t, usersSchema())
	p := func(name string, data []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	a1, c1 := p("v1.json", v1), p("v1.sha", s1)
	a2, c2 := p("v2.json", v2), p("v2.sha", s2)
	script := listScript(map[int]string{
		1: `[{"tagName":"v1.0.0","isDraft":false,"isPrerelease":false}]`,
		2: `[{"tagName":"v1.0.5","isDraft":false,"isPrerelease":false}]`,
	}) + `
if [ "$1" = release ] && [ "$2" = download ]; then
  case "$3" in
    v1.0.0) if [ "$5" = ` + schema.ArtifactName + ` ]; then cat ` + a1 + ` ; else cat ` + c1 + ` ; fi ;;
    v1.0.5) if [ "$5" = ` + schema.ArtifactName + ` ]; then cat ` + a2 + ` ; else cat ` + c2 + ` ; fi ;;
  esac
  exit 0
fi`
	bin := fakeGh(t, script)

	s, tag, err := fetchWithGh(t, bin, release.ResolveOptions{CandidateVersion: "v1.1.0"})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if tag != "v1.0.5" {
		t.Fatalf("page 2 must be consumed: tag = %s", tag)
	}
	if len(s.Tables) != 1 {
		t.Fatalf("page-2 artifact must be downloaded and parsed: %+v", s.Tables)
	}
}

func TestGHDownloadStreamsArtifactToStdout(t *testing.T) {
	dir := t.TempDir()
	artifact, sum := artifactPair(t, usersSchema())
	artifactPath := filepath.Join(dir, "artifact.json")
	sumPath := filepath.Join(dir, "artifact.sha")
	if err := os.WriteFile(artifactPath, artifact, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(sumPath, sum, 0o600); err != nil {
		t.Fatal(err)
	}
	script := listScript(map[int]string{
		1: `[{"tagName":"v1.0.0","isDraft":false,"isPrerelease":false}]`,
	}) + `
if [ "$1" = release ] && [ "$2" = download ]; then
  if [ "$5" = ` + schema.ArtifactName + ` ]; then cat ` + artifactPath + ` ; else cat ` + sumPath + ` ; fi
  exit 0
fi`
	bin := fakeGh(t, script)

	s, tag, err := fetchWithGh(t, bin, release.ResolveOptions{ExplicitTag: "v1.0.0"})
	if err != nil || tag != "v1.0.0" || len(s.Tables) != 1 {
		t.Fatalf("gh download round-trip: %s %v", tag, err)
	}
}

func TestGHRejectsMalformedAndIncompleteOutput(t *testing.T) {
	bin := fakeGh(t, listScript(map[int]string{1: `not json`}))
	if _, _, err := fetchWithGh(t, bin, release.ResolveOptions{}); err == nil || !strings.Contains(err.Error(), "invalid JSON output") {
		t.Fatalf("malformed JSON: %v", err)
	}

	bin = fakeGh(t, listScript(map[int]string{1: `[{"isDraft":false}]`}))
	if _, _, err := fetchWithGh(t, bin, release.ResolveOptions{}); err == nil || !strings.Contains(err.Error(), "missing tagName") {
		t.Fatalf("missing tagName: %v", err)
	}

	bin = fakeGh(t, listScript(map[int]string{1: `[]`}))
	if _, _, err := fetchWithGh(t, bin, release.ResolveOptions{}); err == nil || !strings.Contains(err.Error(), "no stable SemVer release") {
		t.Fatalf("empty listing: %v", err)
	}
}

func TestGHSurfacesNonZeroExitAndStderr(t *testing.T) {
	script := `if [ "$1" = release ]; then echo "gh: auth failure" >&2; exit 4; fi`
	bin := fakeGh(t, script)
	_, _, err := fetchWithGh(t, bin, release.ResolveOptions{})
	if err == nil || !strings.Contains(err.Error(), "auth failure") || !strings.Contains(err.Error(), "exit status 4") {
		t.Fatalf("stderr and exit code must surface: %v", err)
	}
}

func TestGHTimeoutIsDetected(t *testing.T) {
	dir := t.TempDir()
	bin := filepath.Join(dir, "gh")
	// #nosec G306 -- Why: fake gh executable cần bit execute; Safety: script
	// test trong t.TempDir(); Scope: đúng một lời gọi WriteFile.
	if err := os.WriteFile(bin, []byte("#!/bin/sh\nsleep 5\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	store := release.NewGHStore(bin, 80*time.Millisecond)
	if _, err := store.ListReleases(context.Background()); err == nil || !strings.Contains(err.Error(), "timed out") {
		t.Fatalf("timeout must be reported: %v", err)
	}
}

func TestGHMissingBinaryFails(t *testing.T) {
	store := release.NewGHStore(filepath.Join(t.TempDir(), "no-such-gh"), time.Second)
	if _, err := store.ListReleases(context.Background()); err == nil {
		t.Fatal("missing gh binary must fail")
	}
}

func TestGHDownloadFailureSurfaces(t *testing.T) {
	script := listScript(map[int]string{
		1: `[{"tagName":"v1.0.0","isDraft":false,"isPrerelease":false}]`,
	}) + `
if [ "$1" = release ] && [ "$2" = download ]; then
  echo "gh: asset not found" >&2
  exit 1
fi`
	bin := fakeGh(t, script)
	if _, _, err := fetchWithGh(t, bin, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), "asset not found") {
		t.Fatalf("download failure must surface: %v", err)
	}
}

func TestGHHappyPathEndToEndThroughSelection(t *testing.T) {
	dir := t.TempDir()
	v1, sum1 := artifactPair(t, emptySchema())
	v2, sum2 := artifactPair(t, usersSchema())
	p := func(name string, data []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatal(err)
		}
		return path
	}
	a1, s1 := p("v1.json", v1), p("v1.sha", sum1)
	a2, s2 := p("v2.json", v2), p("v2.sha", sum2)
	script := listScript(map[int]string{
		1: `[{"tagName":"v1.0.0","isDraft":false,"isPrerelease":false},{"tagName":"v1.1.0","isDraft":false,"isPrerelease":false}]`,
	}) + `
if [ "$1" = release ] && [ "$2" = download ]; then
  case "$3" in
    v1.0.0) if [ "$5" = ` + schema.ArtifactName + ` ]; then cat ` + a1 + ` ; else cat ` + s1 + ` ; fi ;;
    v1.1.0) if [ "$5" = ` + schema.ArtifactName + ` ]; then cat ` + a2 + ` ; else cat ` + s2 + ` ; fi ;;
  esac
  exit 0
fi`
	bin := fakeGh(t, script)

	_, tag, err := fetchWithGh(t, bin, release.ResolveOptions{CandidateVersion: "v1.2.0"})
	if err != nil || tag != "v1.1.0" {
		t.Fatalf("selection through gh adapter: %s %v", tag, err)
	}
	_, tag, err = fetchWithGh(t, bin, release.ResolveOptions{CandidateVersion: "v1.0.2"})
	if err != nil || tag != "v1.0.0" {
		t.Fatalf("candidate between releases must pick the lower one: %s %v", tag, err)
	}
}
