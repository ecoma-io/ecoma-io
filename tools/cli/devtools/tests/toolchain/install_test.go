package toolchain_test

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/toolchain"
)

// scriptBinary là một "binary" chạy được trên host POSIX: script in ra dòng
// chứa version pin để version probe chấp nhận.
func scriptBinary(version string) []byte {
	return []byte("#!/bin/sh\necho \"mytool " + version + "\"\n")
}

func sha256Hex(content []byte) string {
	sum := sha256.Sum256(content)
	return hex.EncodeToString(sum[:])
}

func tarGz(t *testing.T, member string, content []byte) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	if err := tw.WriteHeader(&tar.Header{Name: member, Mode: 0o755, Size: int64(len(content))}); err != nil {
		t.Fatal(err)
	}
	if _, err := tw.Write(content); err != nil {
		t.Fatal(err)
	}
	if err := tw.Close(); err != nil {
		t.Fatal(err)
	}
	if err := gz.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

type fixture struct {
	dirs      toolchain.Dirs
	root      string
	server    *httptest.Server
	artifact  []byte
	downloads int
}

func newFixture(t *testing.T, artifact []byte) *fixture {
	t.Helper()
	f := &fixture{
		root:     t.TempDir(),
		artifact: artifact,
	}
	f.dirs = toolchain.Dirs{
		BinDir:    filepath.Join(f.root, ".toolchains"),
		CacheRoot: filepath.Join(f.root, "cache"),
	}
	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		f.downloads++
		_, _ = w.Write(f.artifact)
	}))
	t.Cleanup(f.server.Close)
	return f
}

func (f *fixture) manifest(archive, executable, version string) *manifest.Manifest {
	asset := manifest.Asset{Archive: archive, SHA256: sha256Hex(f.artifact), URL: f.server.URL}
	if executable != "" {
		asset.Executable = executable
	}
	return &manifest.Manifest{
		SchemaVersion: manifest.SchemaVersion,
		Tools: map[string]manifest.Tool{
			"mytool": {
				Version:    version,
				Repository: "https://example.com/mytool",
				Assets:     map[string]manifest.Asset{"linux/x64": asset},
			},
		},
	}
}

// cachedMetadataPath suy đường dẫn metadata trong cache của tool "mytool"
// version 1.2.3 — metadata nằm cạnh binary, không phải cạnh symlink.
func cachedMetadataPath(f *fixture) string {
	hostKey := strings.ReplaceAll(toolchain.HostKey(), "/", "-")
	return filepath.Join(f.dirs.CacheRoot, "mytool", "1.2.3", hostKey, "mytool.json")
}

func TestInstallRawBinaryLinksAndCaches(t *testing.T) {
	artifact := scriptBinary("1.2.3")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")
	ctx := context.Background()

	result, err := toolchain.Install(ctx, m, f.dirs, "mytool")
	if err != nil {
		t.Fatalf("Install: %v", err)
	}
	if result != toolchain.Downloaded {
		t.Fatalf("first Install result %q, want downloaded", result)
	}

	linkPath := filepath.Join(f.dirs.BinDir, "mytool")
	info, err := os.Lstat(linkPath)
	if err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("symlink at %s: %v", linkPath, err)
	}
	metadataRaw, err := os.ReadFile(cachedMetadataPath(f)) // #nosec G304 -- Why: đường dẫn trong t.TempDir do fixture tạo. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("read metadata: %v", err)
	}
	var metadata toolchain.InstallMetadata
	if err := json.Unmarshal(metadataRaw, &metadata); err != nil {
		t.Fatalf("parse metadata: %v", err)
	}
	if metadata.Version != "1.2.3" || metadata.ArtifactSha256 != sha256Hex(artifact) {
		t.Fatalf("metadata %+v", metadata)
	}
	if metadata.BinarySha256 != sha256Hex(artifact) {
		t.Fatalf("binary checksum %q, want artifact checksum (raw binary)", metadata.BinarySha256)
	}
	if metadata.BinarySize != int64(len(artifact)) {
		t.Fatalf("binary size %d, want %d", metadata.BinarySize, len(artifact))
	}

	result, err = toolchain.Install(ctx, m, f.dirs, "mytool")
	if err != nil {
		t.Fatalf("second Install: %v", err)
	}
	if result != toolchain.Cached {
		t.Fatalf("second Install result %q, want cached", result)
	}
	if f.downloads != 1 {
		t.Fatalf("downloads=%d, want 1 (cache hit must not re-download)", f.downloads)
	}
}

func TestInstallCacheHitValidatesBySizeWithoutHashing(t *testing.T) {
	artifact := scriptBinary("1.2.3")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")
	ctx := context.Background()

	if _, err := toolchain.Install(ctx, m, f.dirs, "mytool"); err != nil {
		t.Fatalf("first Install: %v", err)
	}
	metadataPath := cachedMetadataPath(f)
	raw, err := os.ReadFile(metadataPath) // #nosec G304 -- Why: đường dẫn metadata trong cache fixture t.TempDir. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("read metadata: %v", err)
	}
	var metadata toolchain.InstallMetadata
	if err := json.Unmarshal(raw, &metadata); err != nil {
		t.Fatalf("parse metadata: %v", err)
	}
	// BinarySha256 sai nhưng BinarySize đúng: fast-path size phải nhận cache
	// mà không đọc lại binary để hash; nếu vẫn hash, checksum lệch sẽ đá
	// cache miss và tải lại.
	metadata.BinarySha256 = "deadbeef"
	patched, err := json.Marshal(metadata)
	if err != nil {
		t.Fatalf("marshal metadata: %v", err)
	}
	if err := os.WriteFile(metadataPath, patched, 0o600); err != nil { // #nosec G306 -- Why: metadata fixture trong cache của test. Safety: dữ liệu test, không có secret. Scope: một dòng test.
		t.Fatalf("write metadata: %v", err)
	}

	result, err := toolchain.Install(ctx, m, f.dirs, "mytool")
	if err != nil {
		t.Fatalf("second Install: %v", err)
	}
	if result != toolchain.Cached {
		t.Fatalf("second Install result %q, want cached", result)
	}
	if f.downloads != 1 {
		t.Fatalf("downloads=%d, want 1 (size-valid entry must stay cached)", f.downloads)
	}
}

func TestInstallRedownloadsWhenBinarySizeChanges(t *testing.T) {
	artifact := scriptBinary("1.2.3")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")
	ctx := context.Background()

	if _, err := toolchain.Install(ctx, m, f.dirs, "mytool"); err != nil {
		t.Fatalf("first Install: %v", err)
	}
	binaryPath := filepath.Join(f.dirs.CacheRoot, "mytool", "1.2.3", strings.ReplaceAll(toolchain.HostKey(), "/", "-"), "mytool")
	if err := os.Truncate(binaryPath, 5); err != nil { // #nosec G304 -- Why: đường dẫn binary trong cache fixture t.TempDir. Safety: test tự dựng và sở hữu file. Scope: một dòng test.
		t.Fatalf("truncate binary: %v", err)
	}

	result, err := toolchain.Install(ctx, m, f.dirs, "mytool")
	if err != nil {
		t.Fatalf("second Install: %v", err)
	}
	if result != toolchain.Downloaded {
		t.Fatalf("second Install result %q, want downloaded (size mismatch must invalidate)", result)
	}
	if f.downloads != 2 {
		t.Fatalf("downloads=%d, want 2", f.downloads)
	}
}

func TestInstallLegacyMetadataWithoutSizeStillHashes(t *testing.T) {
	artifact := scriptBinary("1.2.3")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")
	ctx := context.Background()

	if _, err := toolchain.Install(ctx, m, f.dirs, "mytool"); err != nil {
		t.Fatalf("first Install: %v", err)
	}
	metadataPath := cachedMetadataPath(f)
	var metadata toolchain.InstallMetadata
	metadata.ArtifactSha256 = sha256Hex(artifact)
	metadata.BinarySha256 = sha256Hex(artifact)
	metadata.Version = "1.2.3"
	patched, err := json.Marshal(metadata)
	if err != nil {
		t.Fatalf("marshal metadata: %v", err)
	}
	if err := os.WriteFile(metadataPath, patched, 0o600); err != nil { // #nosec G306 -- Why: metadata fixture trong cache của test. Safety: dữ liệu test, không có secret. Scope: một dòng test.
		t.Fatalf("write legacy metadata: %v", err)
	}
	// Binary cùng size nhưng nội dung đổi: legacy verify là checksum nên phải
	// từ chối entry dù size khớp.
	binaryPath := filepath.Join(f.dirs.CacheRoot, "mytool", "1.2.3", strings.ReplaceAll(toolchain.HostKey(), "/", "-"), "mytool")
	if err := os.WriteFile(binaryPath, []byte("#!/bin/sh\necho \"notool 1.2.3\"\n"), 0o600); err != nil { // #nosec G304 -- Why: đường dẫn binary trong cache fixture t.TempDir. Safety: test tự dựng và sở hữu file. Scope: một dòng test.
		t.Fatalf("corrupt binary: %v", err)
	}

	result, err := toolchain.Install(ctx, m, f.dirs, "mytool")
	if err != nil {
		t.Fatalf("second Install: %v", err)
	}
	if result != toolchain.Downloaded {
		t.Fatalf("second Install result %q, want downloaded (legacy verify is checksum)", result)
	}
	if f.downloads != 2 {
		t.Fatalf("downloads=%d, want 2", f.downloads)
	}
	raw, err := os.ReadFile(metadataPath) // #nosec G304 -- Why: đường dẫn metadata trong cache fixture t.TempDir. Safety: đọc-only test data tự dựng. Scope: một dòng test.
	if err != nil {
		t.Fatalf("reread metadata: %v", err)
	}
	var upgraded toolchain.InstallMetadata
	if err := json.Unmarshal(raw, &upgraded); err != nil {
		t.Fatalf("parse metadata: %v", err)
	}
	if upgraded.BinarySize != int64(len(artifact)) {
		t.Fatalf("binary size %d, want %d (legacy entry must be upgraded with size)", upgraded.BinarySize, len(artifact))
	}
	if _, err := toolchain.Install(ctx, m, f.dirs, "mytool"); err != nil {
		t.Fatalf("third Install: %v", err)
	}
	if f.downloads != 2 {
		t.Fatalf("downloads=%d, want 2 (upgraded entry must be cached)", f.downloads)
	}
}

func TestInstallRejectsChecksumMismatchWithoutWriting(t *testing.T) {
	artifact := scriptBinary("1.2.3")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")
	tool := m.Tools["mytool"]
	asset := tool.Assets["linux/x64"]
	asset.SHA256 = sha256Hex([]byte("different bytes"))
	tool.Assets["linux/x64"] = asset
	m.Tools["mytool"] = tool

	_, err := toolchain.Install(context.Background(), m, f.dirs, "mytool")
	if err == nil {
		t.Fatal("Install expected checksum mismatch error")
	}
	if !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("error %v lacks checksum mismatch context", err)
	}
	if _, statErr := os.Stat(filepath.Join(f.dirs.BinDir, "mytool")); !os.IsNotExist(statErr) {
		t.Fatalf("symlink must not exist after failed install: %v", statErr)
	}
}

func TestInstallExtractsTarGzMember(t *testing.T) {
	artifact := tarGz(t, "pkg-1.0/mytool", scriptBinary("2.0.0"))
	f := newFixture(t, artifact)
	m := f.manifest("tar.gz", "pkg-1.0/mytool", "2.0.0")

	if _, err := toolchain.Install(context.Background(), m, f.dirs, "mytool"); err != nil {
		t.Fatalf("Install: %v", err)
	}

	linkPath := filepath.Join(f.dirs.BinDir, "mytool")
	target, err := os.Readlink(linkPath)
	if err != nil {
		t.Fatalf("readlink: %v", err)
	}
	if filepath.Base(target) != "mytool" {
		t.Fatalf("symlink target %q", target)
	}
	if _, err := toolchain.Install(context.Background(), m, f.dirs, "mytool"); err != nil {
		t.Fatalf("second Install: %v", err)
	}
	if f.downloads != 1 {
		t.Fatalf("downloads=%d, want 1", f.downloads)
	}
}

func TestInstallFailsWhenVersionProbeMismatches(t *testing.T) {
	artifact := scriptBinary("9.9.9")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")

	_, err := toolchain.Install(context.Background(), m, f.dirs, "mytool")
	if err == nil {
		t.Fatal("Install expected version mismatch error")
	}
	if !containsAll(err.Error(), "version mismatch", "1.2.3") {
		t.Fatalf("error %v lacks version mismatch context", err)
	}
	if _, statErr := os.Stat(cachedMetadataPath(f)); !os.IsNotExist(statErr) {
		t.Fatalf("metadata must not exist for failed probe: %v", statErr)
	}
}

func TestInstallMissingHostAssetIsAnError(t *testing.T) {
	artifact := scriptBinary("1.2.3")
	f := newFixture(t, artifact)
	m := f.manifest("raw", "", "1.2.3")
	tool := m.Tools["mytool"]
	delete(tool.Assets, "linux/x64")
	m.Tools["mytool"] = tool

	if _, err := toolchain.Install(context.Background(), m, f.dirs, "mytool"); err == nil {
		t.Fatal("Install expected missing-asset error")
	}
}

func TestSelectToolsRejectsUnknownOrNonInstallableName(t *testing.T) {
	m := &manifest.Manifest{
		SchemaVersion: manifest.SchemaVersion,
		Tools: map[string]manifest.Tool{
			"installed": {Version: "1.0.0", Repository: "https://example.com"},
			"local":     {Path: "node_modules/.bin/prettier"},
		},
	}
	if _, err := toolchain.SelectTools(m, []string{"nope"}); err == nil {
		t.Fatal("SelectTools expected unknown-name error")
	}
	if _, err := toolchain.SelectTools(m, []string{"local"}); err == nil {
		t.Fatal("SelectTools expected non-installable error")
	}
	all, err := toolchain.SelectTools(m, nil)
	if err != nil || len(all) != 1 || all[0] != "installed" {
		t.Fatalf("SelectTools all = %v, %v", all, err)
	}
}

func containsAll(s string, subs ...string) bool {
	for _, sub := range subs {
		if !strings.Contains(s, sub) {
			return false
		}
	}
	return true
}
