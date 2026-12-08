package tests

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

var (
	binOnce   sync.Once
	binPath   string
	errBinary error
)

func buildBinary(t *testing.T) string {
	t.Helper()
	binOnce.Do(func() {
		dir, err := os.MkdirTemp("", "dbmigrate-bin")
		if err != nil {
			errBinary = err
			return
		}
		binPath = filepath.Join(dir, "dbmigrate")
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer cancel()
		// #nosec G204 -- Why: E2E cần build binary của chính module trước khi
		// chạy; Safety: lệnh cố định "go build", chỉ đường dẫn output là biến
		// trong temp dir; Scope: đúng một lời gọi CommandContext.
		cmd := exec.CommandContext(ctx, "go", "build", "-o", binPath, "..")
		if out, err := cmd.CombinedOutput(); err != nil {
			errBinary = fmt.Errorf("build dbmigrate: %w: %s", err, out)
		}
	})
	if errBinary != nil {
		t.Fatal(errBinary)
	}
	return binPath
}

func runCLI(t *testing.T, args ...string) (int, string, string) {
	t.Helper()
	bin := buildBinary(t)
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	var stdout, stderr bytes.Buffer
	// #nosec G204 -- Why: E2E phải chạy binary CLI đã build ở bước trước;
	// Safety: argv do test tự tạo, không có input ngoài test; Scope: đúng một
	// lời gọi CommandContext.
	cmd := exec.CommandContext(ctx, bin, args...)
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	code := 0
	if err := cmd.Run(); err != nil {
		var ee *exec.ExitError
		if !errors.As(err, &ee) {
			t.Fatalf("run %v: %v", args, err)
		}
		code = ee.ExitCode()
	}
	return code, stdout.String(), stderr.String()
}

func expectCode(t *testing.T, want int, what string, code int, stdout, stderr string) {
	t.Helper()
	if code != want {
		t.Fatalf("%s: exit %d (want %d)\nstdout: %s\nstderr: %s", what, code, want, stdout, stderr)
	}
}

func candidateFile(t *testing.T, dir, name, body string) string {
	t.Helper()
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

const usersBaseJSON = `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"uuid","primaryKey":true},{"name":"email","type":"text"}]}]}`

const usersWithPhoneJSON = `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"uuid","primaryKey":true},{"name":"email","type":"text"},{"name":"phone","type":"text"}]}]}`

const usersShadowStageJSON = `{"formatVersion":1,"tables":[{"name":"___users","columns":[{"name":"id","type":"uuid","primaryKey":true},{"name":"___email","type":"text"},{"name":"contact","type":"text"},{"name":"phone","type":"text"}]}]}`

const usersFinalJSON = `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"uuid","primaryKey":true},{"name":"contact","type":"text"},{"name":"phone","type":"text"}]}]}`

const usersWithoutPhoneJSON = `{"formatVersion":1,"tables":[{"name":"users","columns":[{"name":"id","type":"uuid","primaryKey":true},{"name":"contact","type":"text"}]}]}`

func TestE2EFullReleaseScenario(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}

	s0 := candidateFile(t, ws, "v1.0.0.json", usersBaseJSON)
	code, stdout, stderr := runCLI(t, "build", "--schema", s0, "--out", filepath.Join(ws, "releases", "v1.0.0"))
	expectCode(t, 0, "build v1.0.0", code, stdout, stderr)

	code, stdout, stderr = runCLI(t, "lint", "--schema", s0, "--base", filepath.Join(ws, "releases", "v1.0.0"))
	expectCode(t, 0, "lint identical baseline", code, stdout, stderr)

	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", s0, "--no-baseline"}, db...)...)
	expectCode(t, 0, "bootstrap plan", code, stdout, stderr)
	if !strings.Contains(stdout, "planned 0001_create-users") {
		t.Fatalf("bootstrap plan output: %s", stdout)
	}
	code, stdout, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "bootstrap migrate", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 0, "status after bootstrap", code, stdout, stderr)

	s1 := candidateFile(t, ws, "v1.1.0.json", usersWithPhoneJSON)
	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", s1, "--base", filepath.Join(ws, "releases", "v1.0.0")}, db...)...)
	expectCode(t, 0, "additive plan", code, stdout, stderr)
	if !strings.Contains(stdout, "planned 0002_add-phone") {
		t.Fatalf("additive plan output: %s", stdout)
	}
	code, stdout, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "additive migrate", code, stdout, stderr)
	code, _, _ = runCLI(t, "build", "--schema", s1, "--out", filepath.Join(ws, "releases", "v1.1.0"))
	expectCode(t, 0, "build v1.1.0", code, stdout, stderr)

	s2 := candidateFile(t, ws, "v1.2.0.json", usersShadowStageJSON)
	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", s2, "--base", filepath.Join(ws, "releases", "v1.1.0")}, db...)...)
	expectCode(t, 0, "shadow-stage plan", code, stdout, stderr)
	if !strings.Contains(stdout, "planned 0003_shadow-mark-users") {
		t.Fatalf("shadow plan output: %s", stdout)
	}
	code, stdout, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "shadow-stage migrate", code, stdout, stderr)
	code, _, _ = runCLI(t, "build", "--schema", s2, "--out", filepath.Join(ws, "releases", "v1.2.0"))
	expectCode(t, 0, "build v1.2.0", code, stdout, stderr)

	s3 := candidateFile(t, ws, "v2.0.0.json", usersFinalJSON)
	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", s3, "--base", filepath.Join(ws, "releases", "v1.2.0")}, db...)...)
	expectCode(t, 0, "real-delete plan", code, stdout, stderr)
	if !strings.Contains(stdout, "planned 0004_shadow-restore-users") {
		t.Fatalf("real-delete plan output: %s", stdout)
	}
	code, stdout, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "real-delete migrate", code, stdout, stderr)
	code, _, _ = runCLI(t, "build", "--schema", s3, "--out", filepath.Join(ws, "releases", "v2.0.0"))
	expectCode(t, 0, "build v2.0.0", code, stdout, stderr)

	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 0, "final status", code, stdout, stderr)
	for _, id := range []string{"0001", "0002", "0003", "0004"} {
		if !strings.Contains(stdout, id+"_") {
			t.Fatalf("final status must list %s: %s", id, stdout)
		}
	}
	code, stdout, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "idempotent final migrate", code, stdout, stderr)
	if !strings.Contains(stdout, "no pending migration") {
		t.Fatalf("idempotent migrate output: %s", stdout)
	}
}

func TestE2EBypassingShadowDeletionIsRefused(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}
	s0 := candidateFile(t, ws, "base.json", usersFinalJSON)
	code, _, _ := runCLI(t, "build", "--schema", s0, "--out", filepath.Join(ws, "releases", "v1.0.0"))
	expectCode(t, 0, "seed build", code, "", "")

	direct := candidateFile(t, ws, "direct.json", usersWithoutPhoneJSON)
	code, stdout, stderr := runCLI(t, "lint", "--schema", direct, "--base", filepath.Join(ws, "releases", "v1.0.0"))
	expectCode(t, 1, "lint raw delete", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", direct, "--base", filepath.Join(ws, "releases", "v1.0.0")}, db...)...)
	expectCode(t, 1, "plan raw delete", code, stdout, stderr)
	if !strings.Contains(stderr, "decomposition") {
		t.Fatalf("plan refusal must demand decomposition: %s", stderr)
	}
}

func TestE2ETamperedAppliedMigrationBlocksEverything(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}
	s0 := candidateFile(t, ws, "base.json", usersBaseJSON)
	code, _, _ := runCLI(t, append([]string{"plan", "--schema", s0, "--no-baseline"}, db...)...)
	expectCode(t, 0, "seed plan", code, "", "")
	code, _, _ = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "seed migrate", code, "", "")

	path := filepath.Join(ws, "migrations", "0001_create-users.json")
	// #nosec G304 -- Why: E2E ghi đè migration file trong workspace test để
	// mô phỏng can thiệp tay; Safety: thư mục t.TempDir(); Scope: đúng một
	// lời gọi ReadFile.
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	tampered := strings.Replace(string(raw), `"create_table"`, `"drop_table"`, 1)
	// #nosec G703 -- Why: path workspace test; Safety: vòng đời test; Scope:
	// đúng một lời gọi.
	if err := os.WriteFile(path, []byte(tampered), 0o600); err != nil {
		t.Fatal(err)
	}

	code, _, stderr := runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 1, "status tamper", code, "", stderr)
	code, _, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 1, "migrate tamper", code, "", stderr)
	if !strings.Contains(stderr, "modified after planning") {
		t.Fatalf("tamper must be reported at load: %s", stderr)
	}
}

func TestE2EPartialLifecycleRecovery(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}
	s0 := candidateFile(t, ws, "base.json", usersBaseJSON)
	code, _, _ := runCLI(t, append([]string{"plan", "--schema", s0, "--no-baseline"}, db...)...)
	expectCode(t, 0, "seed plan", code, "", "")

	code, stdout, stderr := runCLI(t, append([]string{"migrate", "--fail-on", "1:1"}, db...)...)
	expectCode(t, 1, "injected failure", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 1, "status partial", code, stdout, stderr)
	if !strings.Contains(stdout, "0001_create-users partial") {
		t.Fatalf("status must classify partial: %s", stdout)
	}
	code, _, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 1, "retry blocked", code, "", stderr)
	if !strings.Contains(stderr, "partial state") {
		t.Fatalf("retry must be blocked: %s", stderr)
	}
	code, _, stderr = runCLI(t, append([]string{"plan", "--schema", s0, "--no-baseline"}, db...)...)
	expectCode(t, 1, "plan blocked by partial", code, "", stderr)
	code, _, stderr = runCLI(t, append([]string{"migrate", "--acknowledge-partial", "7"}, db...)...)
	expectCode(t, 1, "wrong ack seq", code, "", stderr)
	code, stdout, stderr = runCLI(t, append([]string{"migrate", "--acknowledge-partial", "1"}, db...)...)
	expectCode(t, 0, "acknowledge", code, stdout, stderr)

	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", s0, "--no-baseline"}, db...)...)
	expectCode(t, 0, "replan same sequence", code, stdout, stderr)
	if !strings.Contains(stdout, "planned 0001_") {
		t.Fatalf("replan must reuse 0001: %s", stdout)
	}
	code, stdout, stderr = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "recovery migrate", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 0, "clean after recovery", code, stdout, stderr)
}

func TestE2EPartialAfterSuccessfulMigration(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}
	s0 := candidateFile(t, ws, "base.json", usersBaseJSON)
	code, _, _ := runCLI(t, append([]string{"plan", "--schema", s0, "--no-baseline"}, db...)...)
	expectCode(t, 0, "bootstrap plan", code, "", "")
	code, _, _ = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "bootstrap migrate", code, "", "")

	s1 := candidateFile(t, ws, "v1.1.0.json", usersWithPhoneJSON)
	rel := filepath.Join(ws, "releases", "v1.0.0")
	code, _, _ = runCLI(t, "build", "--schema", s0, "--out", rel)
	expectCode(t, 0, "baseline build", code, "", "")
	code, stdout, stderr := runCLI(t, append([]string{"plan", "--schema", s1, "--base", rel}, db...)...)
	expectCode(t, 0, "second plan", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"migrate", "--fail-on", "2:1"}, db...)...)
	expectCode(t, 1, "partial on 0002", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 1, "status shows both", code, stdout, stderr)
	if !strings.Contains(stdout, "0001_create-users applied-ok") || !strings.Contains(stdout, "0002_add-phone partial") {
		t.Fatalf("status must keep 0001 applied-ok and 0002 partial: %s", stdout)
	}
	code, _, stderr = runCLI(t, append([]string{"migrate", "--acknowledge-partial", "2"}, db...)...)
	expectCode(t, 0, "acknowledge 0002", code, stdout, stderr)
	code, stdout, stderr = runCLI(t, append([]string{"plan", "--schema", s1, "--base", rel}, db...)...)
	expectCode(t, 0, "replan 0002", code, stdout, stderr)
	if !strings.Contains(stdout, "planned 0002_add-phone") {
		t.Fatalf("replan must reuse 0002: %s", stdout)
	}
	code, _, _ = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "final migrate", code, "", "")
	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 0, "clean workspace", code, stdout, stderr)
}

func TestE2EUsageAndArtifactTampering(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}
	s0 := candidateFile(t, ws, "base.json", usersBaseJSON)

	code, _, stderr := runCLI(t, append([]string{"plan", "--schema", s0, "--base", ws, "--no-baseline"}, db...)...)
	expectCode(t, 2, "two baseline choices", code, "", stderr)
	code, _, _ = runCLI(t, "bogus")
	expectCode(t, 2, "unknown command", code, "", "")

	rel := filepath.Join(ws, "releases", "v1.0.0")
	code, _, _ = runCLI(t, "build", "--schema", s0, "--out", rel)
	expectCode(t, 0, "seed build", code, "", "")
	if err := os.WriteFile(filepath.Join(rel, "schema.json"), []byte(`{"formatVersion":1,"tables":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	code, _, stderr = runCLI(t, "lint", "--schema", s0, "--base", rel)
	expectCode(t, 1, "tampered artifact lint", code, "", stderr)
	if !strings.Contains(stderr, "checksum") {
		t.Fatalf("artifact tamper must surface checksum failure: %s", stderr)
	}
	code, _, stderr = runCLI(t, append([]string{"plan", "--schema", s0, "--base", rel}, db...)...)
	expectCode(t, 1, "tampered artifact plan", code, "", stderr)
}

func TestE2EAutomaticBaselineViaREST(t *testing.T) {
	ws := t.TempDir()
	db := []string{"--db", filepath.Join(ws, "state.json"), "--migrations", filepath.Join(ws, "migrations")}
	s0 := candidateFile(t, ws, "base.json", usersBaseJSON)
	rel := filepath.Join(ws, "releases", "v1.0.0")
	code, stdout, stderr := runCLI(t, "build", "--schema", s0, "--out", rel)
	expectCode(t, 0, "baseline build", code, stdout, stderr)

	// #nosec G304 -- Why: E2E đọc artifact do chính CLI build ra để phục vụ
	// qua fake GitHub; Safety: t.TempDir() và tên file hằng; Scope: hai lời
	// gọi ReadFile.
	artifact, err := os.ReadFile(filepath.Join(rel, "schema.json"))
	if err != nil {
		t.Fatal(err)
	}
	// #nosec G304 -- Why: E2E đọc checksum file do chính CLI build ra để phục
	// vụ qua fake GitHub; Safety: t.TempDir() và tên file hằng; Scope: đúng
	// một lời gọi ReadFile.
	sum, err := os.ReadFile(filepath.Join(rel, "schema.sha256"))
	if err != nil {
		t.Fatal(err)
	}

	var mu sync.Mutex
	var releasesHits, artifactHits, sumHits int
	mux := http.NewServeMux()
	mux.HandleFunc("/repos/", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if !strings.HasSuffix(r.URL.Path, "/releases") {
			http.NotFound(w, r)
			return
		}
		releasesHits++
		if p := r.URL.Query().Get("page"); p != "1" && p != "" {
			_, _ = w.Write([]byte("[]"))
			return
		}
		base := "http://" + r.Host
		releases := []map[string]any{{
			"tag_name": "v1.0.0",
			"draft":    false,
			"assets": []map[string]string{
				{"name": "schema.json", "browser_download_url": base + "/assets/v1.0.0/schema.json"},
				{"name": "schema.sha256", "browser_download_url": base + "/assets/v1.0.0/schema.sha256"},
			},
		}}
		_ = json.NewEncoder(w).Encode(releases)
	})
	mux.HandleFunc("/assets/v1.0.0/schema.json", func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		artifactHits++
		mu.Unlock()
		_, _ = w.Write(artifact)
	})
	mux.HandleFunc("/assets/v1.0.0/schema.sha256", func(w http.ResponseWriter, _ *http.Request) {
		mu.Lock()
		sumHits++
		mu.Unlock()
		_, _ = w.Write(sum)
	})
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)

	s1 := candidateFile(t, ws, "v1.1.0.json", usersWithPhoneJSON)
	args := append([]string{
		"plan", "--schema", s1, "--repo", "o/r", "--adapter", "rest",
		"--candidate-version", "v1.1.0",
		"--github-api-base", srv.URL,
	}, db...)
	code, stdout, stderr = runCLI(t, args...)
	expectCode(t, 0, "plan with automatic baseline", code, stdout, stderr)
	mu.Lock()
	hits := releasesHits > 0 && artifactHits > 0 && sumHits > 0
	mu.Unlock()
	if !hits {
		t.Fatalf("plan must fetch listing and both assets from the release system: releases=%d artifact=%d sum=%d", releasesHits, artifactHits, sumHits)
	}
	if !strings.Contains(stdout, "planned 0001_create-users") {
		t.Fatalf("empty database still bootstraps from the candidate: %s", stdout)
	}
	code, _, _ = runCLI(t, append([]string{"migrate"}, db...)...)
	expectCode(t, 0, "migrate with automatic baseline", code, "", "")
	code, stdout, stderr = runCLI(t, append([]string{"status"}, db...)...)
	expectCode(t, 0, "clean after auto baseline", code, stdout, stderr)
}
