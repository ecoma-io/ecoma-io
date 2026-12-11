// Package toolchain cài pinned binary vào cache nội bộ với symlink
// `.toolchains/<name>` và kiểm tra trạng thái cài.
//
// Ranh giới tin cậy: SHA-256 pin trong manifest là ranh giới duy nhất. Nội dung
// tải về được so checksum trước khi bất kỳ byte nào được thực thi hoặc cài vào
// cache. Cơ chế này KHÔNG chống lại một tiến trình ác ý có quyền ghi cả binary
// lẫn metadata trong cache, vì scope chỉ là bảo vệ artifact hỏng/thay thế giữa
// đường truyền và cache state inconsistency.
package toolchain

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"ecoma.io/tools/cli/devtools/internal/download"
	"ecoma.io/tools/cli/devtools/internal/lock"
	"ecoma.io/tools/cli/devtools/internal/manifest"
)

// probeBudget là ngân sách chạy một version probe; venvBudget là ngân sách
// một bước cài venv (python3 -m venv, pip install).
const (
	probeBudget = 30 * time.Second
	venvBudget  = 10 * time.Minute
)

// InstallResult là kết quả một lần cài: 'cached' khi cache còn healthy,
// 'downloaded' khi vừa cài mới.
type InstallResult string

// Hai kết cục có thể in ra của installTool.
const (
	Cached     InstallResult = "cached"
	Downloaded InstallResult = "downloaded"
)

// Dirs là hai thư mục cài đặt: binDir (symlink trong workspace) và cacheRoot
// (binary thật, dùng chung mọi working tree).
type Dirs struct {
	BinDir    string
	CacheRoot string
}

// InstallMetadata là metadata lưu cạnh binary trong cache để cache hit phải
// verify được. BinarySize là kích thước binary lúc cài: cache hit cục bộ so
// size thay vì đọc và hash lại cả binary; BinarySha256 vẫn được ghi làm bản
// ghi gốc để verify sâu khi cần (thuật toán verify là metadata, không phải
// runtime path).
type InstallMetadata struct {
	ArtifactSha256 string `json:"artifactSha256"`
	BinarySha256   string `json:"binarySha256"`
	BinarySize     int64  `json:"binarySize,omitempty"`
	Version        string `json:"version"`
}

// HostKey trả khóa nền tảng hiện hành theo quy ước asset key của manifest
// (`<os>/<arch>`; arch node-style: amd64 → x64).
func HostKey() string {
	arch := runtime.GOARCH
	if arch == "amd64" {
		arch = "x64"
	}
	return runtime.GOOS + "/" + arch
}

// ResolveDirs dựng Dirs: cache root tôn trọng XDG_CACHE_HOME, bin dir mặc định
// là `.toolchains` trong workspace (nằm ngoài node_modules vì pnpm sở hữu và
// tạo lại .bin sau mỗi lần install), override bằng DEVTOOLS_BIN_DIR.
func ResolveDirs(workspaceRoot string) Dirs {
	cacheRoot := os.Getenv("XDG_CACHE_HOME")
	if cacheRoot == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			home = "."
		}
		cacheRoot = filepath.Join(home, ".cache")
	}
	binDir := os.Getenv("DEVTOOLS_BIN_DIR")
	if binDir == "" {
		binDir = filepath.Join(workspaceRoot, ".toolchains")
	}
	return Dirs{BinDir: binDir, CacheRoot: filepath.Join(cacheRoot, "ecoma-io", "toolchain")}
}

// SelectTools trả danh sách tool installable theo tên chọn (rỗng = tất cả),
// theo thứ tự trong manifest đã sort; tên không tồn tại là lỗi.
func SelectTools(m *manifest.Manifest, names []string) ([]string, error) {
	var all []string
	for name, tool := range m.Tools {
		if tool.Installable() {
			all = append(all, name)
		}
	}
	slices.Sort(all)
	if len(names) == 0 {
		return all, nil
	}
	known := make(map[string]bool, len(all))
	for _, name := range all {
		known[name] = true
	}
	for _, name := range names {
		if !known[name] {
			return nil, fmt.Errorf("unknown or non-installable tool %q in manifest; installable tools: %s", name, strings.Join(all, ", "))
		}
	}
	return names, nil
}

// InstallAll cài song song mọi tool chọn; trả map name → kết quả. Lỗi của một
// tool không chặn tool khác; caller tổng hợp lỗi. Progress nil hợp lệ; không
// nil thì được gọi một lần cho mỗi tool sau khi tool đó xong.
func InstallAll(ctx context.Context, m *manifest.Manifest, dirs Dirs, names []string, progress func(name string, result InstallResult, err error)) (map[string]InstallResult, []error) {
	selected, err := SelectTools(m, names)
	if err != nil {
		return nil, []error{err}
	}
	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		results = make(map[string]InstallResult, len(selected))
		errs    []error
	)
	for _, name := range selected {
		wg.Add(1)
		go func(name string) {
			defer wg.Done()
			result, installErr := Install(ctx, m, dirs, name)
			if progress != nil {
				progress(name, result, installErr)
			}
			mu.Lock()
			defer mu.Unlock()
			if installErr != nil {
				errs = append(errs, fmt.Errorf("%s: %w", name, installErr))
				return
			}
			results[name] = result
		}(name)
	}
	wg.Wait()
	return results, errs
}

// Install cài một tool: idempotent, verify checksum + version trước khi nhận
// cache entry và tạo symlink.
func Install(ctx context.Context, m *manifest.Manifest, dirs Dirs, name string) (InstallResult, error) {
	tool, ok := m.Tools[name]
	if !ok || !tool.Installable() {
		return "", fmt.Errorf("tool %q is not installable", name)
	}
	if tool.IsVenv() {
		return installVenv(ctx, name, tool, dirs)
	}
	return installBinary(ctx, name, tool, dirs)
}

// installVenv cài app PyPI: python3 -m venv, pip install package==version,
// probe version rồi mới ghi metadata — venv lỗi không được nhận là cache entry.
func installVenv(ctx context.Context, name string, tool manifest.Tool, dirs Dirs) (InstallResult, error) {
	hostDir := filepath.Join(dirs.CacheRoot, name, tool.Version, hostDirKey())
	venvDir := filepath.Join(hostDir, "venv")
	binaryPath := filepath.Join(venvDir, "bin", name)
	linkPath := filepath.Join(dirs.BinDir, name)
	metadataPath := binaryPath + ".json"
	packageSpec := tool.Package + "==" + tool.Version

	result, err := lock.With(hostDir+".lock", func() (InstallResult, error) {
		if healthyVenv(binaryPath, metadataPath, tool) {
			if err := linkBinary(binaryPath, linkPath); err != nil {
				return "", err
			}
			return Cached, nil
		}
		if err := resetDir(hostDir); err != nil {
			return "", err
		}

		steps := [][]string{
			{"python3", "-m", "venv", venvDir},
			{filepath.Join(venvDir, "bin", "python3"), "-m", "pip", "install", "--disable-pip-version-check", packageSpec},
		}
		for _, argv := range steps {
			if out, stepErr := runStep(ctx, argv, venvBudget); stepErr != nil {
				return "", fmt.Errorf("failed to install %s: %s: %w", name, strings.TrimSpace(out), stepErr)
			}
		}
		if err := verifyVersion(binaryPath, tool); err != nil {
			return "", err
		}
		if err := writeJSON(metadataPath, InstallMetadata{Version: tool.Version}); err != nil {
			return "", err
		}
		if err := linkBinary(binaryPath, linkPath); err != nil {
			return "", err
		}
		return Downloaded, nil
	})
	if err != nil {
		return "", fmt.Errorf("install %s: %w", name, err)
	}
	return result, nil
}

// installBinary cài release binary: tải (chunk song song, retry), so checksum
// trước khi ghi đĩa, trích tar.gz nếu cần, probe version rồi ghi metadata.
func installBinary(ctx context.Context, name string, tool manifest.Tool, dirs Dirs) (InstallResult, error) {
	hostKey := HostKey()
	asset, ok := tool.Assets[hostKey]
	if !ok {
		return "", fmt.Errorf("no asset for host %s; supported hosts: %s", hostKey, strings.Join(sortedKeys(tool.Assets), ", "))
	}
	hostDir := filepath.Join(dirs.CacheRoot, name, tool.Version, hostDirKey())
	binaryPath := filepath.Join(hostDir, name)
	linkPath := filepath.Join(dirs.BinDir, name)
	metadataPath := binaryPath + ".json"

	result, err := lock.With(hostDir+".lock", func() (InstallResult, error) {
		metadata, valid := validCacheEntry(binaryPath, metadataPath, tool, asset)
		if valid {
			// Legacy entry không có BinarySize: sau khi SHA-256 đã xác nhận
			// binary, nâng metadata lên bản ghi có size để lần warm kế theo
			// fast-path stat.
			if metadata.BinarySize == 0 {
				info, statErr := os.Stat(binaryPath)
				if statErr != nil {
					return "", fmt.Errorf("stat %s: %w", binaryPath, statErr)
				}
				metadata.BinarySize = info.Size()
				if err := writeJSON(metadataPath, metadata); err != nil {
					return "", err
				}
			}
			if err := linkBinary(binaryPath, linkPath); err != nil {
				return "", err
			}
			return Cached, nil
		}
		if err := resetDir(hostDir); err != nil {
			return "", err
		}
		if err := placeBinary(ctx, name, tool, asset, binaryPath); err != nil {
			return "", err
		}

		// Probe version TRƯỚC khi ghi metadata: một binary không chạy được
		// (thư viện thiếu, file sai) không được phép trở thành cache entry.
		if err := verifyVersion(binaryPath, tool); err != nil {
			return "", err
		}
		binarySha, binarySize := hashFile(binaryPath)
		if err := writeJSON(metadataPath, InstallMetadata{
			ArtifactSha256: asset.SHA256,
			BinarySha256:   binarySha,
			BinarySize:     binarySize,
			Version:        tool.Version,
		}); err != nil {
			return "", err
		}
		if err := linkBinary(binaryPath, linkPath); err != nil {
			return "", err
		}
		return Downloaded, nil
	})
	if err != nil {
		return "", fmt.Errorf("install %s: %w", name, err)
	}
	return result, nil
}

// placeBinary tải artifact (chunk song song, retry), so checksum — ranh giới
// tin cậy: không byte nào của artifact được ghi ra đĩa trước khi checksum
// khớp — rồi ghi raw hoặc trích member từ tar.gz.
func placeBinary(ctx context.Context, name string, tool manifest.Tool, asset manifest.Asset, binaryPath string) error {
	contents, err := new(download.Client).Get(ctx, asset.URL)
	if err != nil {
		return fmt.Errorf("download failed for %s %s: %w", name, tool.Version, err)
	}
	if actual := sha256Hex(contents); actual != asset.SHA256 {
		return fmt.Errorf("checksum mismatch for %s: expected sha256 %s, got %s", asset.URL, asset.SHA256, actual)
	}
	switch asset.Archive {
	case "raw":
		// O_EXCL thay vì WriteFile: không đi theo symlink đã cài sẵn và
		// không cắt cụt đích của nó.
		if err := writeFileExclusive(binaryPath, contents, 0o755); err != nil {
			return fmt.Errorf("write binary: %w", err)
		}
		return nil
	case "tar.gz":
		if asset.Executable == "" {
			return errors.New("tar.gz archive requires 'executable' path")
		}
		if err := extractMember(contents, asset.Executable, binaryPath); err != nil {
			return fmt.Errorf("tar extraction failed: %w", err)
		}
		return nil
	default:
		return fmt.Errorf("asset archive %q must be \"raw\" or \"tar.gz\"", asset.Archive)
	}
}

// resetDir dọn và tạo lại một thư mục cache: mọi nội dung cũ là hỏng (cache
// entry invalid hoặc install trước thất bại giữa chừng).
func resetDir(dir string) error {
	if err := os.RemoveAll(dir); err != nil {
		return fmt.Errorf("clean %s: %w", dir, err)
	}
	if err := os.MkdirAll(dir, 0o750); err != nil {
		return fmt.Errorf("create %s: %w", dir, err)
	}
	return nil
}

// extractMember trích đúng một member từ archive tar.gz ra destPath (mode
// 0755). Chỉ nhận member khớp chính xác tên khai báo; guard traversal ở cả
// tên member lẫn dest.
func extractMember(archive []byte, member, destPath string) error {
	if filepath.IsAbs(member) || containsDotDot(member) {
		return fmt.Errorf("unsafe executable path in archive: '%s' (absolute or contains '..')", member)
	}
	gz, err := gzip.NewReader(bytes.NewReader(archive))
	if err != nil {
		return fmt.Errorf("open gzip: %w", err)
	}
	defer func() { _ = gz.Close() }()
	tr := tar.NewReader(gz)
	for {
		header, err := tr.Next()
		if errors.Is(err, io.EOF) {
			return fmt.Errorf("member %q not found in archive", member)
		}
		if err != nil {
			return fmt.Errorf("read archive: %w", err)
		}
		name := strings.TrimPrefix(header.Name, "./")
		if name != filepath.ToSlash(member) {
			continue
		}
		if header.Typeflag != tar.TypeReg {
			return fmt.Errorf("member %q is not a regular file", member)
		}
		if err := copyExclusive(tr, destPath, 0o755); err != nil {
			return fmt.Errorf("extract %s: %w", member, err)
		}
		return nil
	}
}

// containsDotDot nhận biết path có segment `..` (cả dấu phân cách `\` và `/`).
func containsDotDot(path string) bool {
	return slices.Contains(strings.FieldsFunc(path, func(r rune) bool { return r == '/' || r == '\\' }), "..")
}

// validCacheEntry: cache hit chỉ khi binary + metadata cùng khớp — metadata
// version bằng manifest version, checksum artifact trong metadata bằng
// checksum hiện tại của manifest, và binary hiện tại khớp bản ghi: so size
// (kiểm cắt cụt/corruption ở mức stat, rẻ) khi metadata có BinarySize; legacy
// metadata không có size thì fallback so SHA-256 toàn binary để entry cũ của
// máy không phải tải lại. Trả metadata đọc được để caller nâng cấp legacy.
func validCacheEntry(binaryPath, metadataPath string, tool manifest.Tool, asset manifest.Asset) (InstallMetadata, bool) {
	info, err := os.Lstat(binaryPath)
	if err != nil || !info.Mode().IsRegular() {
		return InstallMetadata{}, false
	}
	metadata, ok := readMetadata(metadataPath)
	if !ok {
		return InstallMetadata{}, false
	}
	if metadata.Version != tool.Version || metadata.ArtifactSha256 != asset.SHA256 {
		return InstallMetadata{}, false
	}
	if metadata.BinarySize != 0 {
		return metadata, metadata.BinarySize == info.Size()
	}
	sha, _ := hashFile(binaryPath)
	return metadata, sha == metadata.BinarySha256
}

// healthyVenv: binary entry point tồn tại, metadata version khớp manifest và
// probe version còn chạy được. Không so checksum nào — nội dung venv thay đổi
// hợp lệ theo cây dependency của pip.
func healthyVenv(binaryPath, metadataPath string, tool manifest.Tool) bool {
	info, err := os.Lstat(binaryPath)
	if err != nil || !info.Mode().IsRegular() {
		return false
	}
	metadata, ok := readMetadata(metadataPath)
	if !ok {
		return false
	}
	if metadata.Version != tool.Version {
		return false
	}
	return verifyVersion(binaryPath, tool) == nil
}

// readMetadata đọc metadata cạnh binary; mọi lỗi đọc/parse chỉ làm mất tình
// trạng cache hit, không phải lỗi cài.
func readMetadata(metadataPath string) (InstallMetadata, bool) {
	// #nosec G304 -- Why: đường dẫn metadata ghép từ cache root do devtools
	// ResolveDirs chọn + tên tool pin trong manifest, không phải input người
	// dùng. Safety: đọc-only; nội dung parse lỗi chỉ làm mất cache hit.
	// Scope: helper duy nhất của mọi lần đọc metadata trong package.
	raw, err := os.ReadFile(metadataPath)
	if err != nil {
		return InstallMetadata{}, false
	}
	var metadata InstallMetadata
	if err := json.Unmarshal(raw, &metadata); err != nil {
		return InstallMetadata{}, false
	}
	return metadata, true
}

// verifyVersion chạy binary với args probe; stdout phải chứa version pin.
// Probe chỉ tin stdout khi binary thoát sạch.
func verifyVersion(binaryPath string, tool manifest.Tool) error {
	out, err := runStep(context.Background(), append([]string{binaryPath}, tool.ProbeArgs()...), probeBudget)
	if err != nil {
		return fmt.Errorf("failed to execute %s: %w", binaryPath, err)
	}
	if !strings.Contains(out, tool.Version) {
		trimmed := out
		if len(trimmed) > 200 {
			trimmed = trimmed[:200]
		}
		return fmt.Errorf("version mismatch for %s: expected '%s' in output, got: %q", binaryPath, tool.Version, strings.TrimSpace(trimmed))
	}
	return nil
}

// runStep chạy argv với ngân sách thời gian, trả stdout gộp stderr (để message
// lỗi có ngữ cảnh) và lỗi khi exit khác 0 hoặc spawn hỏng.
func runStep(ctx context.Context, argv []string, budget time.Duration) (string, error) {
	if len(argv) == 0 {
		return "", errors.New("empty argv")
	}
	sctx, cancel := context.WithTimeout(ctx, budget)
	defer cancel()
	// #nosec G204 -- Why: argv đến từ toolchain.yaml sở hữu workspace, không
	// phải input người dùng; không có cách resolve tĩnh cho argv cấu hình.
	// Safety: exec trực tiếp không qua shell, ngân sách thời gian giới hạn
	// process treo. Scope: một helper chạy step cài đặt duy nhất của package.
	cmd := exec.CommandContext(sctx, argv[0], argv[1:]...)
	cmd.Env = os.Environ()
	var buf strings.Builder
	cmd.Stdout = &buf
	cmd.Stderr = &buf
	err := cmd.Run()
	if err != nil {
		return buf.String(), fmt.Errorf("run %s: %w", argv[0], err)
	}
	return buf.String(), nil
}

// linkBinary đặt symlink linkPath → binaryPath, idempotent; đổi symlink bằng
// rename thay vì remove-then-symlink: rename thay thế nguyên khối trong một
// bước, nên một devtools spawn giữa lúc relink không bao giờ thấy cửa sổ link
// vắng mặt (ENOENT).
func linkBinary(binaryPath, linkPath string) error {
	if info, err := os.Lstat(linkPath); err == nil && info.Mode()&os.ModeSymlink != 0 {
		if target, err := os.Readlink(linkPath); err == nil && target == binaryPath {
			return nil
		}
	}
	if err := os.MkdirAll(filepath.Dir(linkPath), 0o750); err != nil {
		return fmt.Errorf("create %s: %w", filepath.Dir(linkPath), err)
	}
	tempLink := fmt.Sprintf("%s.%d.%d.link", linkPath, os.Getpid(), time.Now().UnixNano())
	if err := os.Symlink(binaryPath, tempLink); err != nil {
		return fmt.Errorf("symlink %s: %w", tempLink, err)
	}
	if err := os.Rename(tempLink, linkPath); err != nil {
		return fmt.Errorf("rename %s: %w", tempLink, err)
	}
	return nil
}

func writeFileExclusive(path string, contents []byte, mode os.FileMode) error {
	// #nosec G304 -- Why: đường dẫn ghép từ cache root + tên tool pin trong
	// manifest, không phải input người dùng. Safety: O_EXCL|O_WRONLY không đi
	// theo symlink và không cắt cụt file có sẵn. Scope: helper ghi binary
	// duy nhất của package.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return fmt.Errorf("open %s: %w", path, err)
	}
	_, werr := file.Write(contents)
	cerr := file.Close()
	if werr != nil {
		return fmt.Errorf("write %s: %w", path, werr)
	}
	if cerr != nil {
		return fmt.Errorf("close %s: %w", path, cerr)
	}
	return nil
}

func copyExclusive(r io.Reader, path string, mode os.FileMode) error {
	// #nosec G304 -- Why: đường dẫn ghép từ cache root + tên tool pin trong
	// manifest, không phải input người dùng. Safety: O_EXCL|O_WRONLY không đi
	// theo symlink và không cắt cụt file có sẵn. Scope: helper trích archive
	// duy nhất của package.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, mode)
	if err != nil {
		return fmt.Errorf("open %s: %w", path, err)
	}
	_, werr := io.Copy(file, r)
	cerr := file.Close()
	if werr != nil {
		return fmt.Errorf("copy %s: %w", path, werr)
	}
	if cerr != nil {
		return fmt.Errorf("close %s: %w", path, cerr)
	}
	return nil
}

func writeJSON(path string, value any) error {
	raw, err := json.Marshal(value)
	if err != nil {
		return fmt.Errorf("marshal metadata: %w", err)
	}
	if err := os.WriteFile(path, raw, 0o600); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	return nil
}

func sha256Hex(contents []byte) string {
	sum := sha256.Sum256(contents)
	return hex.EncodeToString(sum[:])
}

// hashFile đọc một lần, trả checksum SHA-256 và kích thước nội dung; lỗi đọc
// trả checksum rỗng — caller chỉ dùng kết quả để so với metadata nên mất hit
// thay vì hỏng cài.
func hashFile(path string) (string, int64) {
	// #nosec G304 -- Why: đường dẫn ghép từ cache root + tên tool pin trong
	// manifest, không phải input người dùng. Safety: đọc-only, checksum chỉ
	// dùng để so với metadata. Scope: helper đọc checksum duy nhất của package.
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", 0
	}
	return sha256Hex(raw), int64(len(raw))
}

// hostDirKey là thư mục con theo nền tảng trong cache; dùng HostKey với `/`
// thay bằng `-` để giữ phẳng cây thư mục.
func hostDirKey() string {
	return strings.ReplaceAll(HostKey(), "/", "-")
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}
