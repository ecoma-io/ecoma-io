// Package tests chứa integration test của dbmigrate: adapter GitHub REST,
// adapter gh CLI và E2E qua binary CLI thật.
package tests

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	"ecoma.io/tools/cli/db-migrator/internal/release"
	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

type releaseDTO struct {
	TagName    string     `json:"tag_name"`
	Draft      bool       `json:"draft"`
	Prerelease bool       `json:"prerelease"`
	Assets     []assetDTO `json:"assets"`
}

type assetDTO struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

type fakeGH struct {
	pages     map[int][]releaseDTO
	status    map[string]int
	rawBody   map[string]string
	downloads map[string][]byte
	redirect  string
	wantToken string
	gotAuth   []string
	server    *httptest.Server
}

func newFakeGH(t *testing.T) *fakeGH {
	t.Helper()
	f := &fakeGH{
		pages:     map[int][]releaseDTO{},
		status:    map[string]int{},
		rawBody:   map[string]string{},
		downloads: map[string][]byte{},
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		f.gotAuth = append(f.gotAuth, r.Header.Get("Authorization"))
		if f.wantToken != "" && r.Header.Get("Authorization") != "Bearer "+f.wantToken {
			http.Error(w, "missing or wrong token", http.StatusUnauthorized)
			return
		}
		for path, code := range f.status {
			if strings.HasPrefix(r.URL.Path, path) {
				http.Error(w, "forced", code)
				return
			}
		}
		if body, ok := f.rawBody[r.URL.Path]; ok {
			_, _ = w.Write([]byte(body))
			return
		}
		if strings.HasPrefix(r.URL.Path, "/download/") {
			if f.redirect != "" {
				target := f.redirect
				f.redirect = ""
				http.Redirect(w, r, target, http.StatusFound)
				return
			}
			body, ok := f.downloads[r.URL.Path]
			if !ok {
				http.NotFound(w, r)
				return
			}
			_, _ = w.Write(body)
			return
		}
		if body, ok := f.downloads[r.URL.Path]; ok {
			_, _ = w.Write(body)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/repos/o/r/releases") {
			page, _ := strconv.Atoi(r.URL.Query().Get("page"))
			releases, ok := f.pages[page]
			if !ok {
				_, _ = w.Write([]byte("[]"))
				return
			}
			_ = json.NewEncoder(w).Encode(releases)
			return
		}
		http.NotFound(w, r)
	})
	f.server = httptest.NewServer(mux)
	t.Cleanup(f.server.Close)
	return f
}

func (f *fakeGH) assetURL(tag, name string) string {
	return f.server.URL + "/download/" + tag + "/" + name
}

func (f *fakeGH) addRelease(tag string, draft, prerelease bool, assets ...assetDTO) {
	f.pages[1] = append(f.pages[1], releaseDTO{
		TagName: tag, Draft: draft, Prerelease: prerelease, Assets: assets,
	})
}

func (f *fakeGH) addArtifactRelease(t *testing.T, tag string, draft, prerelease bool, s schema.Schema) {
	t.Helper()
	artifact, sum := artifactPair(t, s)
	f.addRelease(tag, draft, prerelease,
		assetDTO{Name: schema.ArtifactName, BrowserDownloadURL: f.assetURL(tag, schema.ArtifactName)},
		assetDTO{Name: schema.ChecksumFileName, BrowserDownloadURL: f.assetURL(tag, schema.ChecksumFileName)},
	)
	f.downloads["/download/"+tag+"/"+schema.ArtifactName] = artifact
	f.downloads["/download/"+tag+"/"+schema.ChecksumFileName] = sum
}

func artifactPair(t *testing.T, s schema.Schema) ([]byte, []byte) {
	t.Helper()
	b, err := schema.Canonical(s)
	if err != nil {
		t.Fatal(err)
	}
	artifact := append([]byte(nil), b...)
	artifact = append(artifact, '\n')
	sum := schema.ChecksumBytes(artifact)
	line := sum + "  " + schema.ArtifactName + "\n"
	return artifact, []byte(line)
}

func fetch(t *testing.T, f *fakeGH, opts release.ResolveOptions) (schema.Schema, string, error) {
	t.Helper()
	store := release.NewRESTStore(f.server.URL+"/", "o/r", "", nil)
	s, tag, err := release.FetchBaselineSystem(context.Background(), store, opts)
	if err != nil {
		return schema.Schema{}, "", fmt.Errorf("fetch baseline: %w", err)
	}
	return s, tag, nil
}

func usersSchema() schema.Schema {
	return schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{{
		Name: "users",
		Columns: []schema.Column{
			{Name: "id", Type: "uuid", PrimaryKey: true},
			{Name: "email", Type: "text"},
		},
	}}}
}

func emptySchema() schema.Schema {
	return schema.Schema{FormatVersion: schema.FormatVersion, Tables: []schema.Table{}}
}

func TestRESTSelectsGreatestStableBelowCandidateAcrossPages(t *testing.T) {
	f := newFakeGH(t)
	f.pages[1] = []releaseDTO{{TagName: "v1.0.0", Assets: nil}, {TagName: "v1.1.0"}}
	f.pages[2] = []releaseDTO{{TagName: "v0.9.0"}}
	f.pages[3] = nil
	f.addArtifactRelease(t, "v1.1.0", false, false, usersSchema())
	f.addArtifactRelease(t, "v1.0.0", false, false, emptySchema())
	f.addArtifactRelease(t, "v0.9.0", false, false, emptySchema())

	_, tag, err := fetch(t, f, release.ResolveOptions{CandidateVersion: "v1.2.3"})
	if err != nil {
		t.Fatalf("fetch: %v", err)
	}
	if tag != "v1.1.0" {
		t.Fatalf("baseline tag = %s, want v1.1.0", tag)
	}
}

func TestRESTExplicitTagAllowsPrereleaseRejectsDraft(t *testing.T) {
	f := newFakeGH(t)
	f.addArtifactRelease(t, "v2.0.0-rc.1", false, true, usersSchema())

	_, tag, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v2.0.0-rc.1"})
	if err != nil || tag != "v2.0.0-rc.1" {
		t.Fatalf("explicit prerelease: %s %v", tag, err)
	}

	f.pages = map[int][]releaseDTO{}
	f.addRelease("v3.0.0", true, false)
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v3.0.0"}); err == nil || !strings.Contains(err.Error(), "draft") {
		t.Fatalf("draft must be rejected: %v", err)
	}
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v9.9.9"}); err == nil || !strings.Contains(err.Error(), "not found") {
		t.Fatalf("missing tag must be reported: %v", err)
	}
}

func TestRESTAutoSelectionSkipsDraftsPrereleasesAndNonSemVer(t *testing.T) {
	f := newFakeGH(t)
	f.addArtifactRelease(t, "v1.0.0", false, false, usersSchema())
	f.addArtifactRelease(t, "v9.0.0", true, false, emptySchema())
	f.addRelease("v8.0.0", false, true)
	f.addRelease("release-2024", false, false)
	f.addRelease("1.2", false, false)

	_, tag, err := fetch(t, f, release.ResolveOptions{CandidateVersion: "v2.0.0"})
	if err != nil || tag != "v1.0.0" {
		t.Fatalf("auto selection: %s %v", tag, err)
	}
}

func TestRESTNoStableBelowCandidateErrors(t *testing.T) {
	f := newFakeGH(t)
	f.addArtifactRelease(t, "v1.0.0", false, false, usersSchema())
	if _, _, err := fetch(t, f, release.ResolveOptions{CandidateVersion: "v0.5.0"}); err == nil || !strings.Contains(err.Error(), "no stable release below candidate") {
		t.Fatalf("want missing baseline error: %v", err)
	}

	f.pages = map[int][]releaseDTO{}
	f.addRelease("not-a-version", false, false)
	if _, _, err := fetch(t, f, release.ResolveOptions{CandidateVersion: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), "no stable SemVer release") {
		t.Fatalf("want no-semver error: %v", err)
	}
}

func TestRESTHTTPErrorsSurface(t *testing.T) {
	codes := []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusTooManyRequests, http.StatusInternalServerError}
	for _, code := range codes {
		f := newFakeGH(t)
		f.status["/repos/o/r/releases"] = code
		if _, _, err := fetch(t, f, release.ResolveOptions{}); err == nil || !strings.Contains(err.Error(), strconv.Itoa(code)) {
			t.Fatalf("HTTP %d must surface: %v", code, err)
		}
	}
}

func TestRESTInvalidReleaseJSON(t *testing.T) {
	f := newFakeGH(t)
	f.rawBody["/repos/o/r/releases"] = "not json"
	if _, _, err := fetch(t, f, release.ResolveOptions{}); err == nil || !strings.Contains(err.Error(), "invalid JSON") {
		t.Fatalf("want invalid JSON error: %v", err)
	}
}

func TestRESTDownload404AndMalformedAssets(t *testing.T) {
	f := newFakeGH(t)
	f.addRelease("v1.0.0", false, false,
		assetDTO{Name: schema.ChecksumFileName, BrowserDownloadURL: f.assetURL("v1.0.0", schema.ChecksumFileName)})
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), "no "+schema.ArtifactName+" asset") {
		t.Fatalf("missing artifact asset: %v", err)
	}

	f.pages = map[int][]releaseDTO{}
	f.addRelease("v1.0.0", false, false,
		assetDTO{Name: schema.ArtifactName, BrowserDownloadURL: f.assetURL("v1.0.0", schema.ArtifactName)})
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), "no "+schema.ChecksumFileName+" asset") {
		t.Fatalf("missing checksum asset: %v", err)
	}

	f.pages = map[int][]releaseDTO{}
	f.addArtifactRelease(t, "v1.0.0", false, false, usersSchema())
	f.status["/download/v1.0.0/"+schema.ArtifactName] = http.StatusNotFound
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), "404") {
		t.Fatalf("download 404 must surface: %v", err)
	}
}

func TestRESTChecksumVerification(t *testing.T) {
	f := newFakeGH(t)
	artifact, sum := artifactPair(t, usersSchema())
	f.addRelease("v1.0.0", false, false,
		assetDTO{Name: schema.ArtifactName, BrowserDownloadURL: f.assetURL("v1.0.0", schema.ArtifactName)},
		assetDTO{Name: schema.ChecksumFileName, BrowserDownloadURL: f.assetURL("v1.0.0", schema.ChecksumFileName)},
	)
	f.downloads["/download/v1.0.0/"+schema.ArtifactName] = artifact
	f.downloads["/download/v1.0.0/"+schema.ChecksumFileName] = sum

	s, tag, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"})
	if err != nil || tag != "v1.0.0" || len(s.Tables) != 1 {
		t.Fatalf("valid pair must pass: %s %v", tag, err)
	}

	f.downloads["/download/v1.0.0/"+schema.ChecksumFileName] = otherChecksum(t)
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("tampered artifact must fail: %v", err)
	}

	f.downloads["/download/v1.0.0/"+schema.ChecksumFileName] = []byte("xyz  schema.json\n")
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil || !strings.Contains(err.Error(), schema.ChecksumFileName) {
		t.Fatalf("bad checksum grammar must fail: %v", err)
	}
}

func otherChecksum(t *testing.T) []byte {
	t.Helper()
	_, sum := artifactPair(t, emptySchema())
	return sum
}

func TestRESTFollows302Redirect(t *testing.T) {
	f := newFakeGH(t)
	f.addArtifactRelease(t, "v1.0.0", false, false, usersSchema())
	f.redirect = f.server.URL + "/missing"
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err == nil {
		t.Fatal("redirect to a missing asset must fail")
	}

	f.redirect = ""
	f.status = map[string]int{}
	artifact, _ := artifactPair(t, usersSchema())
	f.downloads["/final/"+schema.ArtifactName] = artifact
	f.redirect = f.server.URL + "/final/" + schema.ArtifactName
	if _, _, err := fetch(t, f, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err != nil {
		t.Fatalf("302 redirect must be followed: %v", err)
	}
}

func TestRESTTokenHeader(t *testing.T) {
	f := newFakeGH(t)
	f.wantToken = "t0ken"
	f.addArtifactRelease(t, "v1.0.0", false, false, usersSchema())
	store := release.NewRESTStore(f.server.URL+"/", "o/r", "t0ken", nil)
	if _, _, err := release.FetchBaselineSystem(context.Background(), store, release.ResolveOptions{ExplicitTag: "v1.0.0"}); err != nil {
		t.Fatalf("tokened fetch: %v", err)
	}
	if len(f.gotAuth) == 0 || f.gotAuth[0] != "Bearer t0ken" {
		t.Fatalf("Authorization header must carry the token: %v", f.gotAuth)
	}
}

func TestRESTRejectsReleaseWithoutTagName(t *testing.T) {
	f := newFakeGH(t)
	f.pages[1] = []releaseDTO{{Assets: nil}}
	store := release.NewRESTStore(f.server.URL+"/", "o/r", "", nil)
	if _, err := store.ListReleases(context.Background()); err == nil || !strings.Contains(err.Error(), "missing tag_name") {
		t.Fatalf("empty tag_name must be rejected: %v", err)
	}
}
