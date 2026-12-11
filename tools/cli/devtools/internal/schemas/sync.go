// Package schemas đồng bộ các JSON Schema tham chiếu bởi `$schema`
// (JSON/JSONC/TOML) và comment `yaml-language-server: $schema=` (YAML) về
// `.schemas/` ở gốc repo.
//
// Mô hình lưu trữ hai tầng:
//   - Cache chung của toolchain (`<cacheRoot>/schemas/`): nguồn sự thật cục
//     bộ, chia sẻ giữa mọi working tree: nội dung schema + state ETag
//     (conditional GET: 304 không phải tải lại nội dung, một lần mạng duy nhất
//     cho cả máy).
//   - `.schemas/` trong từng working tree: bản sao copy từ cache cho ESLint
//     resolver đọc offline; gitignored vì sinh ra được từ cache.
//
// Lỗi mạng không xóa dữ liệu cũ (stale-while-error): nếu cache chung có bản
// cũ thì copy bản đó về, nếu `.schemas/` đã có file thì giữ nguyên; sync báo
// entry stale để caller quyết định exit code.
package schemas

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"time"

	"ecoma.io/tools/cli/devtools/internal/download"
	"ecoma.io/tools/cli/devtools/internal/gitrun"
	"ecoma.io/tools/cli/devtools/internal/lock"
	"ecoma.io/tools/cli/devtools/internal/manifest"
	"ecoma.io/tools/cli/devtools/internal/toolchain"
)

// Status của một entry sync: downloaded (200 mới), unchanged (304), stale
// (lỗi mạng hoặc cache trống).
type Status string

// Ba trạng thái có thể có của một entry.
const (
	Downloaded Status = "downloaded"
	Unchanged  Status = "unchanged"
	Stale      Status = "stale"
)

// Plan là kế hoạch đồng bộ: download nào cần chạy và catalog URL → file cuối.
type Plan struct {
	// Catalog: declared URL (kể cả alias biến thể) → tên file.
	Catalog map[string]string
	// Downloads cần thực hiện, đã dedupe theo URL đích.
	Downloads []Download
}

// Download là một cặp URL đích → tên file trong .schemas.
type Download struct {
	URL  string
	File string
}

// Entry là kết quả sync một schema.
type Entry struct {
	URL    string `json:"url"`
	File   string `json:"file"`
	Status Status `json:"status"`
}

// Result là toàn bộ kết quả sync, xuất ra qua --json.
type Result struct {
	CatalogPath  string   `json:"catalogPath"`
	Entries      []Entry  `json:"entries"`
	Pruned       []string `json:"pruned"`
	PruneSkipped bool     `json:"pruneSkipped"`
}

// CacheState là validator HTTP lưu trong state.json của cache chung.
type CacheState struct {
	ETag         string    `json:"etag,omitempty"`
	LastModified string    `json:"lastModified,omitempty"`
	SyncedAt     time.Time `json:"syncedAt,omitzero"`
}

// Options điều hành một lần Sync: Revalidate tắt fresh-TTL và luôn hỏi server
// (CI); cục bộ để false để chạy warm không đụng mạng.
type Options struct {
	Revalidate bool
}

// freshTTL là tuổi tối đa của cache entry được coi là tươi: trong TTL, sync
// cục bộ bỏ qua mạng và copy từ cache chung. Sau TTL, conditional GET chạy
// lại như thường.
const freshTTL = 24 * time.Hour

// InterpolateVersion thay `{{version}}` trong template URL pin bằng version
// của tool.
func InterpolateVersion(template, version string) string {
	return strings.ReplaceAll(template, "{{version}}", version)
}

// Các pattern trích `$schema` remote, khớp đúng các dạng mà
// eslint-plugin-json-schema-validator nhận (lib findSchemaPathFrom*):
// JSON/JSONC/JSON5: property `$schema` (key quote tùy chọn, JSON5 unquoted);
// YAML: comment directive trong header hoặc key `$schema` root; TOML: key
// `$schema` root. Plugin không hỗ trợ `# jetbrains:`; quét của devtools rộng
// hơn plugin ở chỗ quét cả sau header và cả key lồng nên chỉ dư download,
// không bỏ sót. Go regexp không có lookbehind nên pattern JSON bắt thêm ký
// tự đứng trước vào group 1, URL nằm ở group 2.
var (
	jsonSchemaRe  = regexp.MustCompile(`(?s)(^|[{[,\s])["']?\$schema["']?\s*:\s*["']([^"']+)["']`)
	yamlCommentRe = regexp.MustCompile(`(?im)^\s*#\s*(?:yaml-language-server\s*:\s*)?\$schema\s*[:=]\s*(\S+)`)
	yamlKeyRe     = regexp.MustCompile(`(?m)^\s*["']?\$schema["']?\s*:\s*["']?([^"'\s]+)`)
	tomlSchemaRe  = regexp.MustCompile(`(?m)^\s*["']?\$schema["']?\s*=\s*["']([^"']+)["']`)
	httpPrefix    = regexp.MustCompile(`^https?://`)
)

// ExtractSchemaRefs trích các URL schema remote từ nội dung một file theo đuôi
// file; chỉ nhận http(s): path relative (schema nội bộ như project.json) và
// `none` sentinel (tắt validation) không thuộc quản lý của sync.
func ExtractSchemaRefs(contents, fileName string) []string {
	var refs []string
	switch {
	case regexp.MustCompile(`(?i)\.(json5?|jsonc)$`).MatchString(fileName):
		for _, m := range jsonSchemaRe.FindAllStringSubmatch(contents, -1) {
			refs = append(refs, m[2])
		}
	case regexp.MustCompile(`(?i)\.ya?ml$`).MatchString(fileName):
		for _, m := range yamlCommentRe.FindAllStringSubmatch(contents, -1) {
			refs = append(refs, m[1])
		}
		for _, m := range yamlKeyRe.FindAllStringSubmatch(contents, -1) {
			refs = append(refs, m[1])
		}
	case regexp.MustCompile(`(?i)\.toml$`).MatchString(fileName):
		for _, m := range tomlSchemaRe.FindAllStringSubmatch(contents, -1) {
			refs = append(refs, m[1])
		}
	}
	var out []string
	for _, ref := range refs {
		if httpPrefix.MatchString(ref) {
			out = append(out, ref)
		}
	}
	return out
}

// DeriveSchemaFileName suy tên file an toàn trong `.schemas/` từ URL: toàn bộ
// path segments nối bằng `-` (không phải basename vì draft-04/schema và
// draft-07/schema cùng basename `schema` sẽ ghi đè lẫn nhau), sanitize ký tự
// lạ, bắt buộc kết thúc `.json`. Thuần theo từng URL nên ổn định cho relative
// refs.
func DeriveSchemaFileName(rawURL string) (string, error) {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return "", fmt.Errorf("cannot derive a safe schema file name from URL %s: %w", rawURL, err)
	}
	var segments []string
	for segment := range strings.SplitSeq(parsed.EscapedPath(), "/") {
		if segment != "" && segment != "." && segment != ".." {
			segments = append(segments, segment)
		}
	}
	name := unsafeChars.ReplaceAllString(strings.Join(segments, "-"), "-")
	if name == "" {
		name = unsafeChars.ReplaceAllString(parsed.Host, "-")
	}
	name = strings.TrimLeft(name, ".")
	if !safeName.MatchString(name) {
		return "", fmt.Errorf("cannot derive a safe schema file name from URL: %s; pin it in a tool's 'schemas' in toolchain.yaml", rawURL)
	}
	if !strings.HasSuffix(name, ".json") {
		name += ".json"
	}
	return name, nil
}

var (
	unsafeChars = regexp.MustCompile(`[^A-Za-z0-9._-]`)
	safeName    = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]*$`)
)

// BuildSchemaSyncPlan dựng kế hoạch sync từ manifest + các URL khai báo quét
// được trong repo. Pin gắn tool tải URL riêng (`{{version}}` interpolate) với
// tên file tường minh, nên không vào catalog vì file repo khai báo relative
// path trỏ thẳng `.schemas/<file>`. URL khai báo remote được nhóm theo
// host+path (bỏ qua scheme và `#` cuối vì cùng tài nguyên): tải một lần, tên
// file suy ra từ URL, catalog map mọi biến thể khai báo về file chung cho
// resolver.
func BuildSchemaSyncPlan(m *manifest.Manifest, declaredRefs []string) (Plan, error) {
	pinned, pinnedFiles, err := pinnedDownloads(m)
	if err != nil {
		return Plan{}, err
	}
	groups, groupOrder, err := groupDeclared(declaredRefs)
	if err != nil {
		return Plan{}, err
	}
	catalog, fileByKey, err := assignGroupFiles(groups, groupOrder, pinnedFiles)
	if err != nil {
		return Plan{}, err
	}

	downloads := append([]Download(nil), pinned...)
	for _, key := range groupOrder {
		downloads = append(downloads, Download{URL: groups[key].url, File: fileByKey[key]})
	}
	return Plan{Catalog: catalog, Downloads: downloads}, nil
}

// pinnedDownloads gom download của schema pin gắn tool, kèm tập tên file đã
// chiếm; hai tool pin cùng file là lỗi cấu hình.
func pinnedDownloads(m *manifest.Manifest) ([]Download, map[string]bool, error) {
	pinnedFiles := make(map[string]bool)
	var pinned []Download
	for _, name := range slices.Sorted(maps.Keys(m.Tools)) {
		tool := m.Tools[name]
		for _, schema := range tool.Schemas {
			if pinnedFiles[schema.File] {
				return nil, nil, fmt.Errorf("duplicate schema pin for file %s (tools.%s)", schema.File, name)
			}
			pinnedFiles[schema.File] = true
			pinned = append(pinned, Download{File: schema.File, URL: InterpolateVersion(schema.URL, tool.Version)})
		}
	}
	return pinned, pinnedFiles, nil
}

// declaredGroup là nhóm các biến thể khai báo của cùng tài nguyên
// (host+path): url là biến thể được chọn để tải (https thắng http), refs là
// mọi biến thể (kể cả có `#`) cho catalog.
type declaredGroup struct {
	url  string
	refs []string
}

// groupDeclared nhóm declared refs theo host+path, bỏ qua scheme và `#`.
func groupDeclared(declaredRefs []string) (map[string]*declaredGroup, []string, error) {
	groups := make(map[string]*declaredGroup)
	var groupOrder []string
	for _, ref := range declaredRefs {
		stripped := strings.TrimSuffix(ref, "#")
		parsed, err := url.Parse(stripped)
		if err != nil {
			return nil, nil, fmt.Errorf("declared schema ref %q: %w", ref, err)
		}
		key := parsed.Host + parsed.EscapedPath()
		g, ok := groups[key]
		if !ok {
			g = &declaredGroup{url: stripped}
			groups[key] = g
			groupOrder = append(groupOrder, key)
		}
		// Biến thể https thắng URL tải: đa số server http chỉ redirect về https.
		if strings.HasPrefix(stripped, "https://") {
			g.url = stripped
		}
		g.refs = append(g.refs, ref)
		if stripped != ref {
			g.refs = append(g.refs, stripped)
		}
	}
	return groups, groupOrder, nil
}

// assignGroupFiles suy tên file cho mỗi nhóm và dựng catalog: hai host khác
// nhau cùng path thì thêm host vào trước tên để phân biệt (trường hợp hiếm,
// ví dụ mirror); trùng tên với pin là lỗi cấu hình.
func assignGroupFiles(groups map[string]*declaredGroup, groupOrder []string, pinnedFiles map[string]bool) (map[string]string, map[string]string, error) {
	nameOwners := make(map[string][]string)
	for _, key := range groupOrder {
		name, err := DeriveSchemaFileName(groups[key].url)
		if err != nil {
			return nil, nil, err
		}
		nameOwners[name] = append(nameOwners[name], key)
	}

	catalog := make(map[string]string)
	fileByKey := make(map[string]string)
	for name, owners := range nameOwners {
		collided := len(owners) > 1
		for _, key := range owners {
			g := groups[key]
			file := name
			if collided {
				file = unsafeChars.ReplaceAllString(groupHost(g.url), "-") + "-" + name
			}
			if pinnedFiles[file] {
				return nil, nil, fmt.Errorf("derived file name collision in .schemas/: '%s' is both a pin and the derived name of %s; rename the pin's 'file'", file, g.url)
			}
			fileByKey[key] = file
			// Alias: mọi biến thể khai báo map về cùng file để resolver match.
			for _, ref := range g.refs {
				catalog[ref] = file
			}
			addSchemastoreAliases(catalog, g.refs, file)
		}
	}
	return catalog, fileByKey, nil
}

// addSchemastoreAliases thêm alias URL đã rewrite của plugin
// eslint-plugin-json-schema-validator (normalizeSchemaUrl đổi
// json.schemastore.org → www.schemastore.org) để catalog khớp request thực
// của plugin.
func addSchemastoreAliases(catalog map[string]string, refs []string, file string) {
	for _, prefix := range []string{"https://json.schemastore.org/", "http://json.schemastore.org/"} {
		for _, ref := range refs {
			if rest, found := strings.CutPrefix(ref, prefix); found {
				catalog["https://www.schemastore.org/"+rest] = file
			}
		}
	}
}

func groupHost(rawURL string) string {
	parsed, err := url.Parse(rawURL)
	if err != nil {
		return rawURL
	}
	return parsed.Host
}

// DiscoverDeclaredSchemaUrls quét các file khai báo `$schema` remote trong
// repo qua `git ls-files` (chỉ file đã track để khớp phạm vi mà eslint lint).
// Git lỗi phải ném tiếp: im lặng trả rỗng là fail-open khiến sync báo xanh
// với catalog thiếu schema.
func DiscoverDeclaredSchemaUrls(ctx context.Context, root string) ([]string, error) {
	out, err := gitrun.Run(ctx, root, "ls-files", "-z", "--", "*.json", "*.jsonc", "*.json5", "*.yml", "*.yaml", "*.toml")
	if err != nil {
		return nil, fmt.Errorf("list tracked config files: %w", err)
	}
	urls := make(map[string]bool)
	for entry := range strings.SplitSeq(out, "\x00") {
		if entry == "" {
			continue
		}
		// #nosec G304 -- Why: đường dẫn đến từ git index của workspace
		// (ls-files), không phải input người dùng. Safety: đọc-only, nội dung
		// chỉ dùng để trích URL. Scope: một call site của vòng quét.
		contents, err := os.ReadFile(filepath.Join(root, entry))
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				// File trong git index nhưng đã xóa khỏi disk (staged
				// deletion), bỏ qua.
				continue
			}
			return nil, fmt.Errorf("read %s: %w", entry, err)
		}
		for _, ref := range ExtractSchemaRefs(string(contents), entry) {
			urls[ref] = true
		}
	}
	return slices.Sorted(maps.Keys(urls)), nil
}

// schemaDep gom các `$ref` HTTP bên ngoài của một schema JSON. Ajv resolve
// các ref này khi compile, và plugin eslint nạp chúng qua resolver, nên thiếu
// trong catalog là crash khi lint. Ref cục bộ (`#...`) và parse lỗi (nội dung
// không phải JSON) bỏ qua.
type schemaDep struct {
	deps map[string]bool
}

// visit duyệt cây JSON; `$id` chỉ có phạm vi từ vựng (lexical): base truyền
// xuống cây con qua tham số, không đột biến biến dùng chung để `$id` của node
// này không được rò rỉ sang node anh em.
func (c *schemaDep) visit(node any, base *url.URL) {
	switch value := node.(type) {
	case []any:
		for _, item := range value {
			c.visit(item, base)
		}
	case map[string]any:
		if id, ok := value["$id"].(string); ok && id != "" {
			if parsed, err := url.Parse(id); err == nil {
				base = base.ResolveReference(parsed)
			}
		}
		if ref, ok := value["$ref"].(string); ok && !strings.HasPrefix(ref, "#") {
			c.addRef(ref, base)
		}
		for _, key := range slices.Sorted(maps.Keys(value)) {
			c.visit(value[key], base)
		}
	}
}

// addRef resolve một `$ref` theo base `$id` hiện hành; chỉ nhận http(s).
func (c *schemaDep) addRef(ref string, base *url.URL) {
	parsed, err := url.Parse(ref)
	if err != nil {
		return
	}
	resolved := base.ResolveReference(parsed)
	resolved.Fragment = ""
	if resolved.Scheme == "http" || resolved.Scheme == "https" {
		c.deps[resolved.String()] = true
	}
}

// ExtractSchemaDependencies trích các `$ref` HTTP bên ngoài của một schema
// (JSON), ví dụ meta-schema 2020-12 của json-schema.org tham chiếu
// `meta/core`... bằng ref relative giải theo `$id`.
func ExtractSchemaDependencies(contents, downloadURL string) []string {
	var root any
	if err := json.Unmarshal([]byte(contents), &root); err != nil {
		return nil
	}
	base, err := url.Parse(downloadURL)
	if err != nil {
		return nil
	}
	collector := &schemaDep{deps: make(map[string]bool)}
	collector.visit(root, base)
	return slices.Sorted(maps.Keys(collector.deps))
}

// Sync đồng bộ: tải schema vào cache chung (conditional GET, lock per-URL để
// nhiều working tree sync song song an toàn, download song song + retry),
// copy bản mới nhất vào `.schemas/`, ghi catalog.json, prune file không còn
// tham chiếu. Khi opts.Revalidate tắt và entry còn tươi trong freshTTL, mạng
// bị bỏ qua hẳn: nội dung copy từ cache chung như nhánh 304.
func Sync(ctx context.Context, m *manifest.Manifest, root string, opts Options) (Result, error) {
	dirs := toolchain.ResolveDirs(root)
	cacheDir := filepath.Join(dirs.CacheRoot, "schemas")
	schemasDir := filepath.Join(root, ".schemas")

	declaredRefs, err := DiscoverDeclaredSchemaUrls(ctx, root)
	if err != nil {
		return Result{}, err
	}
	plan, err := BuildSchemaSyncPlan(m, declaredRefs)
	if err != nil {
		return Result{}, err
	}
	if err := os.MkdirAll(cacheDir, 0o750); err != nil {
		return Result{}, fmt.Errorf("create cache dir: %w", err)
	}
	if err := os.MkdirAll(schemasDir, 0o750); err != nil {
		return Result{}, fmt.Errorf("create .schemas dir: %w", err)
	}

	state := readCacheState(cacheDir)
	entries, catalog, queue, err := drainQueue(ctx, cacheDir, schemasDir, plan, state, opts.Revalidate)
	if err != nil {
		return Result{}, err
	}

	if err := writeJSONIndent(filepath.Join(cacheDir, "state.json"), state); err != nil {
		return Result{}, err
	}

	pruneSkipped, pruned, err := pruneStaleEntries(schemasDir, entries, queue)
	if err != nil {
		return Result{}, err
	}

	catalogPath := filepath.Join(schemasDir, "catalog.json")
	if err := writeCatalog(catalogPath, catalog); err != nil {
		return Result{}, err
	}

	slices.SortFunc(entries, func(a, b Entry) int {
		if c := strings.Compare(a.File, b.File); c != 0 {
			return c
		}
		return strings.Compare(a.URL, b.URL)
	})
	return Result{CatalogPath: catalogPath, Entries: entries, Pruned: pruned, PruneSkipped: pruneSkipped}, nil
}

// drainQueue chạy download pool cho plan.Downloads, khai thác `$ref` từ nội
// dung tải được (đẩy dep mới vào cuối hàng đợi); trả entries, catalog đầy đủ
// (kèm alias dep), hàng đợi cuối cùng (plan + deps, cho keep-set của prune)
// và lỗi fatal đầu tiên.
func drainQueue(ctx context.Context, cacheDir, schemasDir string, plan Plan, state map[string]CacheState, revalidate bool) ([]Entry, map[string]string, []Download, error) {
	var (
		mu      sync.Mutex
		fileURL = make(map[string]string)
		urlFile = make(map[string]string)
		queue   = append([]Download(nil), plan.Downloads...)
		cursor  = 0
		entries []Entry
		catalog = make(map[string]string, len(plan.Catalog))
		stateMu sync.Mutex
		fatal   error
	)
	maps.Copy(catalog, plan.Catalog)
	for _, d := range plan.Downloads {
		fileURL[d.URL] = d.File
		urlFile[d.File] = d.URL
	}

	client := new(download.Client)
	var wg sync.WaitGroup
	worker := func() {
		defer wg.Done()
		for {
			mu.Lock()
			if fatal != nil || cursor >= len(queue) {
				mu.Unlock()
				return
			}
			item := queue[cursor]
			cursor++
			mu.Unlock()

			entry, content, syncErr := syncOne(ctx, client, cacheDir, schemasDir, item, state, &stateMu, revalidate)
			mu.Lock()
			entries = append(entries, entry)
			if syncErr != nil {
				if fatal == nil {
					fatal = syncErr
				}
				mu.Unlock()
				continue
			}
			if content != nil {
				// $ref HTTP bên ngoài (companion metaschema...) cũng phải nằm
				// offline trong .schemas vì plugin nạp chúng qua resolver khi
				// compile; phát hiện lúc tải được đẩy vào cuối hàng đợi.
				for _, dep := range ExtractSchemaDependencies(string(content), item.URL) {
					if depErr := enqueueDep(&queue, fileURL, urlFile, catalog, dep); depErr != nil && fatal == nil {
						fatal = depErr
					}
				}
			}
			mu.Unlock()
		}
	}
	for range 8 {
		wg.Add(1)
		go worker()
	}
	wg.Wait()
	return entries, catalog, queue, fatal
}

// enqueueDep đăng ký một dep mới phát hiện: suy tên file, chặn collision và
// đưa vào hàng đợi download.
func enqueueDep(queue *[]Download, fileURL, urlFile map[string]string, catalog map[string]string, dep string) error {
	if _, seen := fileURL[dep]; seen {
		return nil
	}
	depFile, err := DeriveSchemaFileName(dep)
	if err != nil {
		return err
	}
	if owner, exists := urlFile[depFile]; exists && owner != dep {
		return fmt.Errorf("derived file name collision in .schemas/: '%s' is needed by both %s and %s", depFile, owner, dep)
	}
	fileURL[dep] = depFile
	urlFile[depFile] = dep
	catalog[dep] = depFile
	*queue = append(*queue, Download{URL: dep, File: depFile})
	return nil
}

// pruneStaleEntries quyết định prune theo trạng thái stale. Prune chỉ bị chặn
// khi có entry KHÔNG đọc được nội dung nào (mạng lỗi + cache trống/rỗng):
// khi đó keep-set thiếu dep của entry đó nên prune có thể xóa file .schemas
// đang chạy tốt. Entry stale nhưng cache còn nội dung thì dep discovery vẫn
// đầy đủ nên prune chạy — không để một entry stale vĩnh viễn (server chết
// vĩnh viễn) khiến .schemas chất rác không bao giờ dọn.
func pruneStaleEntries(schemasDir string, entries []Entry, queue []Download) (bool, []string, error) {
	pruneSkipped := slices.ContainsFunc(entries, func(entry Entry) bool { return entry.Status == Stale })
	if pruneSkipped {
		return true, nil, nil
	}
	keep := make(map[string]bool, len(queue))
	for _, d := range queue {
		keep[d.File] = true
	}
	pruned, err := pruneUnreferenced(schemasDir, keep)
	return false, pruned, err
}

// syncOne tải một URL vào cache chung với conditional GET rồi copy vào
// `.schemas/`; trả nội dung (nếu đọc được) để caller khai thác $ref — kể cả
// nhánh fresh-skip, để keep-set của prune không mất dep. Lỗi mạng không phải
// fatal: trả entry stale và nil content (stale-while-error); lỗi đọc/ghi đĩa
// là fatal.
func syncOne(ctx context.Context, client *download.Client, cacheDir, schemasDir string, item Download, state map[string]CacheState, stateMu *sync.Mutex, revalidate bool) (Entry, []byte, error) {
	key := cacheKeyFor(item.URL)
	cachedPath := filepath.Join(cacheDir, key+".json")

	// Lock per-URL trong cache chung: hai working tree sync cùng lúc thì một
	// người tải, người kia chờ rồi copy nên không đụng mạng lặp lại.
	result, err := lock.With(filepath.Join(cacheDir, key+".lock"), func() (syncOneResult, error) {
		stateMu.Lock()
		validator := state[key]
		stateMu.Unlock()

		cached, cachedErr := readCacheEntry(cachedPath)
		if cachedErr != nil || len(cached) == 0 {
			// Nội dung cache mất (xóa tay) hoặc rỗng (artifact bị cắt cụt —
			// schema thật không bao giờ rỗng) mà state còn → validator cũ sai
			// (server sẽ trả 304 cho nội dung ta không còn) nên tải lại từ đầu.
			validator = CacheState{}
		}

		if !revalidate && !validator.SyncedAt.IsZero() && time.Since(validator.SyncedAt) < freshTTL {
			if err := writeFileIfChanged(filepath.Join(schemasDir, item.File), cached); err != nil {
				return syncOneResult{entry: Entry{URL: item.URL, File: item.File}}, err
			}
			return syncOneResult{entry: Entry{URL: item.URL, File: item.File, Status: Unchanged}, content: cached}, nil
		}

		newValidator, content, notModified, fetchErr := fetchToCache(ctx, client, item.URL, cacheDir, validator)
		if fetchErr != nil {
			// Lỗi mạng: giữ nguyên file cũ trong .schemas (nếu có) để không
			// bao giờ tự phá bản đang dùng; caller xử lý keep-set cho prune.
			return syncOneResult{entry: Entry{URL: item.URL, File: item.File, Status: Stale}}, nil
		}
		if newValidator != nil {
			stateMu.Lock()
			state[key] = *newValidator
			stateMu.Unlock()
		}

		status := Downloaded
		if notModified {
			fresh, err := readCacheEntry(cachedPath)
			if err != nil || len(fresh) == 0 {
				// 304 mà cache trống là state mồ côi; coi như stale để lần
				// sync sau tải lại từ đầu.
				return syncOneResult{entry: Entry{URL: item.URL, File: item.File, Status: Stale}}, nil
			}
			content = fresh
			status = Unchanged
			// 304 là một lần revalidate thành công: làm mới SyncedAt giữ
			// nguyên validator để fresh-TTL tính lại từ bây giờ.
			stateMu.Lock()
			refreshed := state[key]
			refreshed.SyncedAt = time.Now().UTC()
			state[key] = refreshed
			stateMu.Unlock()
		}
		if err := writeFileIfChanged(filepath.Join(schemasDir, item.File), content); err != nil {
			return syncOneResult{entry: Entry{URL: item.URL, File: item.File}}, err
		}
		return syncOneResult{entry: Entry{URL: item.URL, File: item.File, Status: status}, content: content}, nil
	})
	if err != nil {
		return result.entry, result.content, fmt.Errorf("sync %s: %w", item.URL, err)
	}
	return result.entry, result.content, nil
}

// readCacheEntry đọc một cache entry theo key hash của URL.
func readCacheEntry(cachedPath string) ([]byte, error) {
	// #nosec G304 -- Why: đường dẫn ghép từ cache root + key hash SHA-256 của
	// URL schema, không phải input người dùng. Safety: đọc-only; lỗi đọc chỉ
	// làm mất validator/tình trạng có bản stale. Scope: helper đọc cache
	// duy nhất của package.
	raw, err := os.ReadFile(cachedPath)
	if err != nil {
		return nil, fmt.Errorf("read cache entry: %w", err)
	}
	return raw, nil
}

// syncOneResult gói hai giá trị trả về của closure trong lock.With, vốn chỉ
// nhận một kiểu kết quả.
type syncOneResult struct {
	entry   Entry
	content []byte
}

// fetchToCache tải một schema vào cache chung với conditional GET. 304 trả
// notModified=true và nội dung nil (caller copy bản cache cũ); lỗi mạng trả
// error; chỉ status 200 mới trả nội dung mới. Trả validator HTTP mới (nil khi
// server không trả header validator) kèm nội dung.
func fetchToCache(ctx context.Context, client *download.Client, url, cacheDir string, validator CacheState) (*CacheState, []byte, bool, error) {
	headers := make(map[string]string)
	if validator.ETag != "" {
		headers["If-None-Match"] = validator.ETag
	} else if validator.LastModified != "" {
		headers["If-Modified-Since"] = validator.LastModified
	}

	status, body, header, err := client.Fetch(ctx, url, headers)
	if err != nil {
		return nil, nil, false, fmt.Errorf("fetch %s: %w", url, err)
	}
	switch {
	case status == http.StatusNotModified:
		return nil, nil, true, nil
	case status != http.StatusOK:
		return nil, nil, false, fmt.Errorf("http %d: %s", status, url)
	}
	// Nội dung ghi trước, state cập nhật sau: nếu CLI chết giữa chừng, lần
	// sync sau chỉ tải lại (state cũ), không bao giờ bỏ sót nội dung mới.
	if err := writeFileIfChanged(filepath.Join(cacheDir, cacheKeyFor(url)+".json"), body); err != nil {
		return nil, nil, false, err
	}
	return &CacheState{ETag: header.Get("Etag"), LastModified: header.Get("Last-Modified"), SyncedAt: time.Now().UTC()}, body, false, nil
}

// cacheKeyFor: hash ngắn của URL để tên file ổn định giữa các lần chạy,
// không phụ thuộc basename (định dạng URL dài, query...).
func cacheKeyFor(url string) string {
	sum := sha256.Sum256([]byte(url))
	return hex.EncodeToString(sum[:])[:16]
}

// readCacheState đọc validator HTTP của cache chung; thiếu hoặc hỏng coi như
// chưa từng sync (tải lại từ đầu) — không phải lỗi sync.
func readCacheState(cacheDir string) map[string]CacheState {
	raw, err := readCacheEntry(filepath.Join(cacheDir, "state.json"))
	if err != nil {
		return map[string]CacheState{}
	}
	var state map[string]CacheState
	if err := json.Unmarshal(raw, &state); err != nil {
		return map[string]CacheState{}
	}
	return state
}

// pruneUnreferenced xóa file .json trong .schemas không còn được catalog tham
// chiếu (schema của tool đã bỏ pin, URL đã đổi tên file). catalog.json không
// bao giờ bị prune.
func pruneUnreferenced(schemasDir string, keep map[string]bool) ([]string, error) {
	names, err := os.ReadDir(schemasDir)
	if err != nil {
		// .schemas chưa tồn tại nên không có gì để prune.
		return nil, nil
	}
	var pruned []string
	for _, name := range names {
		file := name.Name()
		if file == "catalog.json" || !strings.HasSuffix(file, ".json") || keep[file] {
			continue
		}
		if err := os.Remove(filepath.Join(schemasDir, file)); err != nil {
			return nil, fmt.Errorf("remove stale schema %s: %w", file, err)
		}
		pruned = append(pruned, file)
	}
	slices.Sort(pruned)
	return pruned, nil
}

// writeCatalog ghi catalog.json; encoding/json tự sort map keys khi marshal
// nên nội dung ổn định giữa các lần chạy.
func writeCatalog(path string, catalog map[string]string) error {
	raw, err := json.MarshalIndent(struct {
		Version int               `json:"version"`
		Schemas map[string]string `json:"schemas"`
	}{Version: 1, Schemas: catalog}, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal catalog: %w", err)
	}
	return writeFileIfChanged(path, append(raw, '\n'))
}

func writeJSONIndent(path string, value any) error {
	raw, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal %s: %w", path, err)
	}
	return writeFileIfChanged(path, append(raw, '\n'))
}

// writeFileIfChanged ghi contents vào path chỉ khi nội dung đang có khác;
// lần sync warm không đụng mtime của file không đổi.
func writeFileIfChanged(path string, contents []byte) error {
	// #nosec G304 -- Why: path ghép từ cache root/schema dir cố định + tên file
	// pin trong manifest hoặc suy từ URL, không phải input người dùng. Safety:
	// đọc-only để so nội dung; nội dung khác mới ghi đè bằng temp + rename.
	// Scope: helper so-no-op duy nhất của mọi lần ghi trong package.
	if existing, err := os.ReadFile(path); err == nil && string(existing) == string(contents) {
		return nil
	}
	return writeFileAtomic(path, contents)
}

func writeFileAtomic(path string, contents []byte) error {
	temp := fmt.Sprintf("%s.%d.tmp", path, os.Getpid())
	if err := os.WriteFile(temp, contents, 0o600); err != nil {
		return fmt.Errorf("write %s: %w", temp, err)
	}
	if err := os.Rename(temp, path); err != nil {
		return fmt.Errorf("rename %s: %w", path, err)
	}
	return nil
}
