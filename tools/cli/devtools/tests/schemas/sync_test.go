package schemas_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/schemas"
)

// minimalManifest là manifest rỗng tool (chỉ khai báo quét được trong repo
// tham gia plan).
func minimalManifest() *manifest.Manifest {
	return &manifest.Manifest{SchemaVersion: manifest.SchemaVersion, Tools: map[string]manifest.Tool{}}
}

// isolate trỏ cache + bin dir của toolchain vào temp trong repo fixture để
// Sync không đụng cache thật của máy.
func isolate(t *testing.T, root string) {
	t.Helper()
	t.Setenv("XDG_CACHE_HOME", filepath.Join(root, ".cache"))
	t.Setenv("DEVTOOLS_BIN_DIR", filepath.Join(root, ".toolchains"))
}

// schemaServer phục vụ body theo path với ETag "v1"; 304 khi If-None-Match
// khớp. hits đếm mọi request, lastValidator ghi validator của request cuối.
// Bodies set được sau khi tạo server (khi URL đã biết) qua setBodies.
type schemaServer struct {
	URL           string
	hits          atomic.Int64
	lastValidator atomic.Pointer[string]

	srv    *httptest.Server
	mu     sync.Mutex
	bodies map[string]string
}

func newSchemaServer(t *testing.T) *schemaServer {
	t.Helper()
	s := &schemaServer{bodies: map[string]string{}}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		body, ok := s.bodies[r.URL.Path]
		s.mu.Unlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		s.hits.Add(1)
		validator := r.Header.Get("If-None-Match")
		s.lastValidator.Store(&validator)
		if validator == `"v1"` {
			w.WriteHeader(http.StatusNotModified)
			return
		}
		w.Header().Set("ETag", `"v1"`)
		_, _ = w.Write([]byte(body))
	})
	s.srv = httptest.NewServer(mux)
	t.Cleanup(s.srv.Close)
	s.URL = s.srv.URL
	return s
}

func (s *schemaServer) setBodies(bodies map[string]string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.bodies = bodies
}

func (s *schemaServer) requestCount() int64 { return s.hits.Load() }

func (s *schemaServer) lastIfNoneMatch() string {
	if v := s.lastValidator.Load(); v != nil {
		return *v
	}
	return ""
}

func readSchemaFile(t *testing.T, root, name string) string {
	t.Helper()
	raw, err := os.ReadFile(filepath.Join(root, ".schemas", name)) // #nosec G304 -- Why: đường dẫn trong repo fixture t.TempDir. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("read .schemas/%s: %v", name, err)
	}
	return string(raw)
}

func TestSyncDownloadsDeclaredSchemaWritesFileAndCatalog(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	srv.setBodies(map[string]string{"/json/main.json": `{"type":"object"}`})
	repo.Write("config.yml", "# yaml-language-server: $schema="+srv.URL+"/json/main.json\nkey: v\n")
	repo.Commit("init")
	isolate(t, repo.Dir)

	result, err := schemas.Sync(context.Background(), minimalManifest(), repo.Dir, schemas.Options{})
	if err != nil {
		t.Fatalf("Sync: %v", err)
	}
	if len(result.Entries) != 1 || result.Entries[0].Status != schemas.Downloaded {
		t.Fatalf("entries = %+v, want one downloaded", result.Entries)
	}
	if got := readSchemaFile(t, repo.Dir, "json-main.json"); got != `{"type":"object"}` {
		t.Fatalf("schema file = %q", got)
	}
	catalog := readSchemaFile(t, repo.Dir, "catalog.json")
	if !contains(catalog, srv.URL+"/json/main.json") || !contains(catalog, "json-main.json") {
		t.Fatalf("catalog.json lacks the URL mapping: %s", catalog)
	}
}

func TestSyncSecondRunIsUnchangedViaETag(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	srv.setBodies(map[string]string{"/a.json": `{"type":"object"}`})
	repo.Write("a.json", `{"$schema": "`+srv.URL+`/a.json"}`)
	repo.Commit("init")
	isolate(t, repo.Dir)
	ctx := context.Background()

	if _, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{Revalidate: true}); err != nil {
		t.Fatalf("first Sync: %v", err)
	}
	result, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{Revalidate: true})
	if err != nil {
		t.Fatalf("second Sync: %v", err)
	}
	if len(result.Entries) != 1 || result.Entries[0].Status != schemas.Unchanged {
		t.Fatalf("entries = %+v, want unchanged", result.Entries)
	}
	if srv.requestCount() != 2 {
		t.Fatalf("requests = %d, want 2 (one per run)", srv.requestCount())
	}
	if got := srv.lastIfNoneMatch(); got != `"v1"` {
		t.Fatalf("second request If-None-Match = %q, want \"v1\"", got)
	}
}

func TestSyncDownloadsDiscoveredDependencyRefs(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	repo.Write("x.json", `{"$schema": "`+srv.URL+`/main.json"}`)
	repo.Commit("init")
	srv.setBodies(map[string]string{
		"/main.json":     `{"$id": "` + srv.URL + `/base/", "oneOf": [{"$ref": "sub.json"}]}`,
		"/base/sub.json": `{"type":"string"}`,
	})
	isolate(t, repo.Dir)

	result, err := schemas.Sync(context.Background(), minimalManifest(), repo.Dir, schemas.Options{})
	if err != nil {
		t.Fatalf("Sync: %v", err)
	}
	if len(result.Entries) != 2 {
		t.Fatalf("entries = %+v, want main + discovered dep", result.Entries)
	}
	if got := readSchemaFile(t, repo.Dir, "base-sub.json"); got != `{"type":"string"}` {
		t.Fatalf("dep file = %q", got)
	}
}

func TestSyncPrunesUnreferencedSchemas(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	repo.Write(".schemas/stale.json", `{"type":"old"}`)
	repo.Write(".schemas/catalog.json", `{"version":1,"schemas":{}}`)
	repo.Commit("init")
	isolate(t, repo.Dir)

	result, err := schemas.Sync(context.Background(), minimalManifest(), repo.Dir, schemas.Options{})
	if err != nil {
		t.Fatalf("Sync: %v", err)
	}
	if len(result.Pruned) != 1 || result.Pruned[0] != "stale.json" {
		t.Fatalf("pruned = %v, want [stale.json]", result.Pruned)
	}
	if _, err := os.Stat(filepath.Join(repo.Dir, ".schemas", "catalog.json")); err != nil {
		t.Fatalf("catalog.json must survive prune: %v", err)
	}
}

func TestSyncSurvivesNetworkOutageWithCache(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	srv.setBodies(map[string]string{"/k.json": `{"type":"object"}`})
	repo.Write("k.json", `{"$schema": "`+srv.URL+`/k.json"}`)
	repo.Commit("init")
	isolate(t, repo.Dir)
	ctx := context.Background()

	if _, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{Revalidate: true}); err != nil {
		t.Fatalf("first Sync: %v", err)
	}
	srv.srv.Close()

	result, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{Revalidate: true})
	if err != nil {
		t.Fatalf("stale sync must not fail: %v", err)
	}
	if len(result.Entries) != 1 || result.Entries[0].Status != schemas.Stale {
		t.Fatalf("entries = %+v, want stale", result.Entries)
	}
	if !result.PruneSkipped {
		t.Fatal("prune must be skipped when an entry could not be read")
	}
	if got := readSchemaFile(t, repo.Dir, "k.json"); got != `{"type":"object"}` {
		t.Fatalf("existing .schemas file was clobbered: %q", got)
	}
}

func TestSyncSkipsNetworkWhileFreshWithinTTL(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	srv.setBodies(map[string]string{"/a.json": `{"type":"object"}`})
	repo.Write("a.json", `{"$schema": "`+srv.URL+`/a.json"}`)
	repo.Commit("init")
	isolate(t, repo.Dir)
	ctx := context.Background()

	if _, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{}); err != nil {
		t.Fatalf("first Sync: %v", err)
	}
	schemaPath := filepath.Join(repo.Dir, ".schemas", "a.json")
	schemaBefore, err := os.Stat(schemaPath) // #nosec G304 -- Why: đường dẫn trong repo fixture t.TempDir. Safety: chỉ đọc metadata file. Scope: một dòng test.
	if err != nil {
		t.Fatalf("stat schema: %v", err)
	}
	catalogBefore, err := os.Stat(filepath.Join(repo.Dir, ".schemas", "catalog.json"))
	if err != nil {
		t.Fatalf("stat catalog: %v", err)
	}

	result, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{})
	if err != nil {
		t.Fatalf("second Sync: %v", err)
	}
	if srv.requestCount() != 1 {
		t.Fatalf("requests = %d, want 1 (fresh entry must skip the network)", srv.requestCount())
	}
	if len(result.Entries) != 1 || result.Entries[0].Status != schemas.Unchanged {
		t.Fatalf("entries = %+v, want unchanged", result.Entries)
	}
	schemaAfter, err := os.Stat(schemaPath)
	if err != nil {
		t.Fatalf("stat schema: %v", err)
	}
	if !schemaAfter.ModTime().Equal(schemaBefore.ModTime()) {
		t.Fatal("fresh sync must not rewrite the unchanged .schemas file")
	}
	catalogAfter, err := os.Stat(filepath.Join(repo.Dir, ".schemas", "catalog.json"))
	if err != nil {
		t.Fatalf("stat catalog: %v", err)
	}
	if !catalogAfter.ModTime().Equal(catalogBefore.ModTime()) {
		t.Fatal("fresh sync must not rewrite the unchanged catalog.json")
	}
}

func TestSyncFreshSkipKeepsDependencyInPruneKeepSet(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	repo.Write("x.json", `{"$schema": "`+srv.URL+`/main.json"}`)
	repo.Commit("init")
	srv.setBodies(map[string]string{
		"/main.json":     `{"$id": "` + srv.URL + `/base/", "oneOf": [{"$ref": "sub.json"}]}`,
		"/base/sub.json": `{"type":"string"}`,
	})
	isolate(t, repo.Dir)
	ctx := context.Background()

	if _, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{}); err != nil {
		t.Fatalf("first Sync: %v", err)
	}
	result, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{})
	if err != nil {
		t.Fatalf("second Sync: %v", err)
	}
	if srv.requestCount() != 2 {
		t.Fatalf("requests = %d, want 2 (both fresh entries skip the network)", srv.requestCount())
	}
	if len(result.Pruned) != 0 {
		t.Fatalf("pruned = %v, want none (dep must stay in the keep-set on fresh skip)", result.Pruned)
	}
	if got := readSchemaFile(t, repo.Dir, "base-sub.json"); got != `{"type":"string"}` {
		t.Fatalf("dep file = %q", got)
	}
}

func TestSyncStaleBeyondTTLRevalidatesConditionally(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	srv.setBodies(map[string]string{"/a.json": `{"type":"object"}`})
	repo.Write("a.json", `{"$schema": "`+srv.URL+`/a.json"}`)
	repo.Commit("init")
	isolate(t, repo.Dir)
	ctx := context.Background()

	if _, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{}); err != nil {
		t.Fatalf("first Sync: %v", err)
	}
	statePath := filepath.Join(repo.Dir, ".cache", "ecoma-io", "toolchain", "schemas", "state.json")
	raw, err := os.ReadFile(statePath) // #nosec G304 -- Why: đường dẫn cache fixture trong t.TempDir. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("read state: %v", err)
	}
	var state map[string]schemas.CacheState
	if err := json.Unmarshal(raw, &state); err != nil {
		t.Fatalf("parse state: %v", err)
	}
	if len(state) != 1 {
		t.Fatalf("state keys = %d, want 1", len(state))
	}
	for key, validator := range state {
		validator.SyncedAt = time.Now().UTC().Add(-25 * time.Hour)
		state[key] = validator
	}
	patched, err := json.Marshal(state)
	if err != nil {
		t.Fatalf("marshal state: %v", err)
	}
	if err := os.WriteFile(statePath, patched, 0o600); err != nil { // #nosec G306 -- Why: file state trong cache fixture của test. Safety: dữ liệu test, không có secret. Scope: một dòng test.
		t.Fatalf("write state: %v", err)
	}

	result, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{})
	if err != nil {
		t.Fatalf("second Sync: %v", err)
	}
	if srv.requestCount() != 2 {
		t.Fatalf("requests = %d, want 2 (expired entry must revalidate)", srv.requestCount())
	}
	if len(result.Entries) != 1 || result.Entries[0].Status != schemas.Unchanged {
		t.Fatalf("entries = %+v, want unchanged via 304", result.Entries)
	}
	if got := srv.lastIfNoneMatch(); got != `"v1"` {
		t.Fatalf("revalidation If-None-Match = %q, want \"v1\"", got)
	}
	raw, err = os.ReadFile(statePath) // #nosec G304 -- Why: đường dẫn cache fixture trong t.TempDir. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("reread state: %v", err)
	}
	var refreshed map[string]schemas.CacheState
	if err := json.Unmarshal(raw, &refreshed); err != nil {
		t.Fatalf("parse state: %v", err)
	}
	for _, validator := range refreshed {
		if time.Since(validator.SyncedAt) > time.Hour {
			t.Fatalf("syncedAt = %v, want refreshed by the 304", validator.SyncedAt)
		}
	}
}

func TestSyncRevalidateFlagAlwaysAsksServer(t *testing.T) {
	testutils.ScrubGitEnv()
	repo := testutils.NewGitRepo(t)
	srv := newSchemaServer(t)
	srv.setBodies(map[string]string{"/a.json": `{"type":"object"}`})
	repo.Write("a.json", `{"$schema": "`+srv.URL+`/a.json"}`)
	repo.Commit("init")
	isolate(t, repo.Dir)
	ctx := context.Background()

	if _, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{}); err != nil {
		t.Fatalf("first Sync: %v", err)
	}
	result, err := schemas.Sync(ctx, minimalManifest(), repo.Dir, schemas.Options{Revalidate: true})
	if err != nil {
		t.Fatalf("second Sync: %v", err)
	}
	if srv.requestCount() != 2 {
		t.Fatalf("requests = %d, want 2 (revalidate must bypass the fresh TTL)", srv.requestCount())
	}
	if len(result.Entries) != 1 || result.Entries[0].Status != schemas.Unchanged {
		t.Fatalf("entries = %+v, want unchanged via 304", result.Entries)
	}
	if got := srv.lastIfNoneMatch(); got != `"v1"` {
		t.Fatalf("revalidation If-None-Match = %q, want \"v1\"", got)
	}
}

func contains(s, sub string) bool {
	return strings.Contains(s, sub)
}
