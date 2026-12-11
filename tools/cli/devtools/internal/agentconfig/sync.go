// Package agentconfig đồng bộ cấu hình agent: mirror `.agents/skills` sang
// `.claude/skills` và `.opencode/skills`, render `.agents/agents/*.md` sang
// `.claude/agents` và `.opencode/agents`.
package agentconfig

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"ecoma.io/tools/cli/devtools/internal/gitrun"
)

// Nguồn là source of truth; đích là output sinh. Nhãn chỉ dùng để in thông
// báo; đường dẫn thật ghép từ dir.
const (
	agentsSourceLabel = ".agents/agents"
	skillsSourceLabel = ".agents/skills"
)

// target là một đích sinh; format quyết định renderer cho agents.
type target struct {
	format string
	skills string
	agents string
}

var targets = []target{
	{format: "claude", skills: ".claude/skills", agents: ".claude/agents"},
	{format: "opencode", skills: ".opencode/skills", agents: ".opencode/agents"},
}

// logMu nối tiếp các dòng log từ goroutine song song.
var logMu sync.Mutex

func logf(format string, args ...any) {
	logMu.Lock()
	defer logMu.Unlock()
	fmt.Printf(format+"\n", args...)
}

// Sync đồng bộ cấu hình agent cho repository tại dir. Idempotent: chạy lại
// không sinh thêm thay đổi nào. Skills validate một lần cho mọi đích rồi sync
// theo từng đích tuần tự; agents theo từng đích tuần tự — một đích hỏng để
// đích còn lại nguyên vẹn và lần chạy kế tiếp tự hoà chính.
func Sync(dir string) error {
	repoRoot, err := gitRepoRoot(dir)
	if err != nil {
		return err
	}
	checker := newIgnoreChecker(repoRoot)
	if err := validateSkills(dir, checker); err != nil {
		return err
	}
	for _, t := range targets {
		if err := syncSkills(dir, checker, t.skills); err != nil {
			return err
		}
	}
	return syncAgents(dir, checker)
}

// ignoreChecker hỏi git check-ignore theo lô cho nhiều path và nhớ kết quả
// theo path tuyệt đối trong vòng đời một lần Sync: mỗi path được đúng một
// spawn git trong lần chạy, mọi lần hỏi lại (target thứ hai, validate) chỉ
// tra map.
type ignoreChecker struct {
	repoRoot string
	mu       sync.Mutex
	results  map[string]bool
}

func newIgnoreChecker(repoRoot string) *ignoreChecker {
	return &ignoreChecker{repoRoot: repoRoot, results: map[string]bool{}}
}

// ignored trả trạng thái ignore của các path tuyệt đối; các path chưa biết
// được gom vào đúng một spawn `git check-ignore -z` (exit 1 là không path nào
// bị ignore, kết quả hợp lệ). Kết quả trả map path → ignored, gồm cả path đã
// có trong cache.
func (c *ignoreChecker) ignored(paths []string) (map[string]bool, error) {
	result := make(map[string]bool, len(paths))
	var unknown []string
	c.mu.Lock()
	for _, path := range paths {
		if v, ok := c.results[path]; ok {
			result[path] = v
		} else {
			unknown = append(unknown, path)
		}
	}
	c.mu.Unlock()
	if len(unknown) == 0 {
		return result, nil
	}

	relByPath := make(map[string]string, len(unknown))
	var stdin strings.Builder
	for _, path := range unknown {
		rel, err := filepath.Rel(c.repoRoot, path)
		if err != nil {
			return nil, fmt.Errorf("relativize %s against %s: %w", path, c.repoRoot, err)
		}
		rel = filepath.ToSlash(rel)
		relByPath[rel] = path
		stdin.WriteString(rel)
		stdin.WriteByte(0)
	}
	out, code, runErr := gitrun.Exec(context.Background(), c.repoRoot, stdin.String(), "check-ignore", "--stdin", "-z")
	if runErr != nil && code != 1 {
		return nil, fmt.Errorf("git check-ignore failed: %w", runErr)
	}
	ignoredRels := make(map[string]bool)
	for rel := range strings.SplitSeq(out, "\x00") {
		if rel != "" {
			ignoredRels[rel] = true
		}
	}
	c.mu.Lock()
	for rel, path := range relByPath {
		v := ignoredRels[rel]
		c.results[path] = v
		result[path] = v
	}
	c.mu.Unlock()
	return result, nil
}

// gitRepoRoot trả gốc repository chứa dir; nhớ theo dir.
var (
	repoRootsMu sync.Mutex
	repoRoots   = map[string]string{}
)

func gitRepoRoot(dir string) (string, error) {
	repoRootsMu.Lock()
	cached, ok := repoRoots[dir]
	repoRootsMu.Unlock()
	if ok {
		return cached, nil
	}
	out, err := gitrun.Run(context.Background(), dir, "rev-parse", "--show-toplevel")
	// Git thiếu hay exit khác 0 đều cùng kết cục: root không resolve được.
	if err != nil {
		return "", fmt.Errorf("could not resolve the git repository root for %s: %w", dir, err)
	}
	root := strings.TrimSpace(out)
	if root == "" {
		return "", fmt.Errorf("could not resolve the git repository root for %s: git returned no path", dir)
	}
	repoRootsMu.Lock()
	repoRoots[dir] = root
	repoRootsMu.Unlock()
	return root, nil
}

// filterEffective quét một thư mục nguồn, bỏ entry gitignored và symlink
// (kèm thông báo); trạng thái ignore được hỏi theo lô qua checker.
func filterEffective(sourceDir string, checker *ignoreChecker, sourceLabel, base string, sourceEntries []os.DirEntry) ([]sourceEntry, error) {
	paths := make([]string, len(sourceEntries))
	for i, entry := range sourceEntries {
		paths[i] = filepath.Join(sourceDir, entry.Name())
	}
	ignored, err := checker.ignored(paths)
	if err != nil {
		return nil, err
	}
	var effective []sourceEntry
	for _, entry := range sourceEntries {
		sourcePath := filepath.Join(sourceDir, entry.Name())
		if ignored[sourcePath] {
			continue
		}
		rel := entry.Name()
		if base != "" {
			rel = base + "/" + entry.Name()
		}
		if entry.Type()&fs.ModeSymlink != 0 {
			logf("skipped symlink %s/%s", sourceLabel, rel)
			continue
		}
		effective = append(effective, sourceEntry{entry: entry, sourcePath: sourcePath, rel: rel})
	}
	return effective, nil
}

// parallelCall chạy các fn song song, trả lỗi đầu tiên; các fn còn lại vẫn chạy
// xong.
func parallelCall(fns ...func() error) error {
	var (
		wg   sync.WaitGroup
		once sync.Once
		err  error
	)
	for _, fn := range fns {
		wg.Add(1)
		go func(fn func() error) {
			defer wg.Done()
			if fnErr := fn(); fnErr != nil {
				once.Do(func() { err = fnErr })
			}
		}(fn)
	}
	wg.Wait()
	return err
}

// assertInside chắc chắn target nằm trong cây root trước khi xoá: chặn `..`,
// đường dẫn tuyệt đối và xoá nhầm chính gốc. So khớp segment `..` chính xác,
// không phải startsWith, để không từ chối nhầm entry tên `..data`.
func assertInside(root, target string) error {
	rel, err := filepath.Rel(root, target)
	if err != nil {
		return fmt.Errorf("refusing to remove %s: it is outside %s", target, root)
	}
	if rel == "" || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) || filepath.IsAbs(rel) {
		return fmt.Errorf("refusing to remove %s: it is outside %s", target, root)
	}
	return nil
}

// removeInside xoá một entry sau khi chắc chắn nó nằm trong cây đích.
func removeInside(root, target string) error {
	if err := assertInside(root, target); err != nil {
		return err
	}
	if err := os.RemoveAll(target); err != nil {
		return fmt.Errorf("remove %s: %w", target, err)
	}
	return nil
}

// assertNoSymlinkPath chặn đích đi qua symlink trước khi ghi hay xoá: khi
// `.claude` là symlink, mọi thao tác trên `.claude/skills` vẫn "trông như"
// nằm trong repository nhưng thực tế rơi vào nơi symlink trỏ tới. Trả đường
// dẫn đã kiểm; một thành phần là symlink thì lỗi.
func assertNoSymlinkPath(dir string, segments ...string) (string, error) {
	current := dir
	for _, segment := range segments {
		next := filepath.Join(current, segment)
		info, err := os.Lstat(next)
		if err != nil {
			// Phần còn lại chưa tồn tại: mkdir -p sẽ tạo thư mục thật.
			return filepath.Join(dir, filepath.Join(segments...)), nil
		}
		if info.Mode()&os.ModeSymlink != 0 {
			rel, relErr := filepath.Rel(dir, next)
			if relErr != nil {
				rel = next
			}
			return "", fmt.Errorf("refusing to sync agent configuration: %s is a symbolic link", rel)
		}
		current = next
	}
	return filepath.Join(dir, filepath.Join(segments...)), nil
}

// readDirOrEmpty trả entry của thư mục, rỗng khi ENOENT.
func readDirOrEmpty(dir string) ([]os.DirEntry, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, nil
		}
		return nil, fmt.Errorf("read dir %s: %w", dir, err)
	}
	return entries, nil
}

// lstatExists: Lstat trả nil khi path không tồn tại.
func lstatExists(path string) (os.FileInfo, bool, error) {
	info, err := os.Lstat(path)
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return nil, false, nil
		}
		return nil, false, fmt.Errorf("stat %s: %w", path, err)
	}
	return info, true, nil
}

// readFileLabel đọc một file trong cây nguồn/đích của sync, kèm nhãn cho lỗi.
func readFileLabel(path, label string) ([]byte, error) {
	// #nosec G304 -- Why: đường dẫn ghép từ workspace root + cây `.agents`/
	// `.claude`/`.opencode` cố định, không phải input người dùng. Safety:
	// đọc-only, nội dung chỉ copy hoặc so sánh. Scope: helper đọc file duy
	// nhất của package sync.
	contents, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", label, err)
	}
	return contents, nil
}

// writeFileLabel ghi contents vào destPath chỉ khi nội dung khác. Đích đọc bằng
// Lstat: symlink ở đích bị thay bằng file thật thay vì ghi xuyên qua.
func writeFileLabel(destPath, contents, destRoot, label string) error {
	info, exists, err := lstatExists(destPath)
	if err != nil {
		return err
	}
	if exists && info.Mode().IsRegular() {
		dest, err := readFileLabel(destPath, label)
		if err != nil {
			return err
		}
		if string(dest) == contents {
			return nil
		}
		if err := writeDestFile(destPath, contents, destRoot, label); err != nil {
			return err
		}
		logf("updated %s", label)
		return nil
	}
	if exists {
		if err := removeInside(destRoot, destPath); err != nil {
			return err
		}
		if err := writeDestFile(destPath, contents, destRoot, label); err != nil {
			return err
		}
		logf("updated %s", label)
		return nil
	}
	if err := writeDestFile(destPath, contents, destRoot, label); err != nil {
		return err
	}
	logf("copied %s", label)
	return nil
}

func writeDestFile(destPath, contents, _, label string) error {
	if err := os.WriteFile(destPath, []byte(contents), 0o600); err != nil {
		return fmt.Errorf("write %s: %w", label, err)
	}
	return nil
}

// copyIfChanged copy sourcePath sang destPath chỉ khi nội dung khác.
func copyIfChanged(sourcePath, destPath, destRoot, label string) error {
	info, exists, err := lstatExists(destPath)
	if err != nil {
		return err
	}
	if exists && info.Mode().IsRegular() {
		source, err := readFileLabel(sourcePath, label)
		if err != nil {
			return err
		}
		dest, err := readFileLabel(destPath, label)
		if err != nil {
			return err
		}
		if string(source) == string(dest) {
			return nil
		}
		if err := copyDestFile(sourcePath, destPath, destRoot, label); err != nil {
			return err
		}
		logf("updated %s", label)
		return nil
	}
	if exists {
		// Đích đang là thư mục hoặc symlink trong khi nguồn là file: dọn kiểu cũ
		// trước khi ghi.
		if err := removeInside(destRoot, destPath); err != nil {
			return err
		}
		if err := copyDestFile(sourcePath, destPath, destRoot, label); err != nil {
			return err
		}
		logf("updated %s", label)
		return nil
	}
	if err := copyDestFile(sourcePath, destPath, destRoot, label); err != nil {
		return err
	}
	logf("copied %s", label)
	return nil
}

func copyDestFile(sourcePath, destPath, _, label string) error {
	source, err := readFileLabel(sourcePath, label)
	if err != nil {
		return err
	}
	if err := os.WriteFile(destPath, source, 0o600); err != nil {
		return fmt.Errorf("write %s: %w", label, err)
	}
	return nil
}

// sourceEntry là một entry nguồn qua được lọc ignore/symlink.
type sourceEntry struct {
	entry      os.DirEntry
	sourcePath string
	rel        string
}

// removeStale xoá song song các entry đích không còn ở nguồn.
func removeStale(destDir, destRoot, labelRoot string, effectiveNames map[string]bool, destEntries []os.DirEntry) error {
	var staleFns []func() error
	for _, entry := range destEntries {
		if effectiveNames[entry.Name()] {
			continue
		}
		stalePath := filepath.Join(destDir, entry.Name())
		rel, relErr := filepath.Rel(labelRoot, stalePath)
		if relErr != nil {
			rel = stalePath
		}
		staleFns = append(staleFns, func() error {
			if err := removeInside(destRoot, stalePath); err != nil {
				return err
			}
			logf("removed %s", rel)
			return nil
		})
	}
	return parallelCall(staleFns...)
}

// syncEntry đồng bộ một entry nguồn sang đích: đệ quy cho thư mục, copy cho
// file thường.
func syncEntry(e sourceEntry, destDir, destRoot, labelRoot string, checker *ignoreChecker, sourceLabel string) error {
	destPath := filepath.Join(destDir, e.entry.Name())
	if e.entry.IsDir() {
		info, exists, statErr := lstatExists(destPath)
		if statErr != nil {
			return statErr
		}
		if exists && !info.IsDir() {
			if err := removeInside(destRoot, destPath); err != nil {
				return err
			}
		}
		if err := os.MkdirAll(destPath, 0o750); err != nil {
			return fmt.Errorf("create dir %s: %w", destPath, err)
		}
		return mirror(e.sourcePath, destPath, destRoot, labelRoot, checker, sourceLabel, e.rel)
	}
	if e.entry.Type().IsRegular() {
		rel, relErr := filepath.Rel(labelRoot, destPath)
		if relErr != nil {
			rel = destPath
		}
		return copyIfChanged(e.sourcePath, destPath, destRoot, rel)
	}
	return nil
}

// mirror đồng bộ đệ quy một thư mục nguồn sang đích: thêm file mới, cập nhật
// file đổi, xoá entry không còn ở nguồn. Nguồn tôn trọng .gitignore; đích thì
// không. Entry bị bỏ qua ở nguồn không tính là có mặt nên bản sao cũ của nó ở
// đích bị dọn.
func mirror(sourceDir, destDir, destRoot, labelRoot string, checker *ignoreChecker, sourceLabel, base string) error {
	sourceEntries, err := os.ReadDir(sourceDir)
	if err != nil {
		return fmt.Errorf("read dir %s: %w", sourceDir, err)
	}
	effective, err := filterEffective(sourceDir, checker, sourceLabel, base, sourceEntries)
	if err != nil {
		return err
	}

	effectiveNames := make(map[string]bool, len(effective))
	for _, e := range effective {
		effectiveNames[e.entry.Name()] = true
	}
	destEntries, err := readDirOrEmpty(destDir)
	if err != nil {
		return err
	}
	if err := removeStale(destDir, destRoot, labelRoot, effectiveNames, destEntries); err != nil {
		return err
	}

	var entryFns []func() error
	for _, e := range effective {
		entryFns = append(entryFns, func() error {
			return syncEntry(e, destDir, destRoot, labelRoot, checker, sourceLabel)
		})
	}
	return parallelCall(entryFns...)
}

// validateSkills kiểm contract tối thiểu của mọi skill directory đỉnh nguồn:
// SKILL.md tồn tại, là file thường, không gitignored, frontmatter hợp lệ và
// name khớp tên thư mục. Mirror copy nguyên văn nên một skill hỏng sẽ thành
// skill mà loader bỏ qua im lặng — lỗi phải huỷ cả lần đồng bộ, và hàm chạy
// một lần trước khi đích bị đụng tới. Nguồn vắng mặt hoặc không phải thư mục
// là việc của syncSkills (skip/error riêng), ở đây chỉ trả nil.
func validateSkills(dir string, checker *ignoreChecker) error {
	source, err := assertNoSymlinkPath(dir, ".agents", "skills")
	if err != nil {
		return err
	}
	sourceInfo, exists, err := lstatExists(source)
	if err != nil {
		return err
	}
	if !exists || !sourceInfo.IsDir() {
		return nil
	}
	entries, err := os.ReadDir(source)
	if err != nil {
		return fmt.Errorf("read dir %s: %w", source, err)
	}
	var paths []string
	var skillDirs []string
	for _, entry := range entries {
		// ReadDir dùng ngữ nghĩa Lstat: symlink trỏ vào thư mục có
		// IsDir() == false, nên điều kiện này lọc cả symlink — thứ mirror
		// cũng bỏ qua.
		if !entry.IsDir() {
			continue
		}
		skillDir := filepath.Join(source, entry.Name())
		skillDirs = append(skillDirs, skillDir)
		paths = append(paths, skillDir, filepath.Join(skillDir, "SKILL.md"))
	}
	ignored, err := checker.ignored(paths)
	if err != nil {
		return err
	}
	var fns []func() error
	for _, skillDir := range skillDirs {
		fns = append(fns, func() error {
			return validateSkillDir(skillDir, ignored[skillDir], ignored[filepath.Join(skillDir, "SKILL.md")])
		})
	}
	return parallelCall(fns...)
}

// validateSkillDir kiểm contract của một skill directory; trạng thái ignore
// được truyền vào từ lô của validateSkills.
func validateSkillDir(skillDir string, dirIgnored, skillMdIgnored bool) error {
	if dirIgnored {
		return nil
	}
	entryName := filepath.Base(skillDir)
	label := skillsSourceLabel + "/" + entryName
	skillMdLabel := label + "/SKILL.md"
	skillMdPath := filepath.Join(skillDir, "SKILL.md")
	info, exists, err := lstatExists(skillMdPath)
	if err != nil {
		return err
	}
	if !exists {
		return fmt.Errorf("%s is missing; every skill directory must provide SKILL.md", skillMdLabel)
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("%s must be a regular file, not a symbolic link", skillMdLabel)
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("%s must be a regular file", skillMdLabel)
	}
	if skillMdIgnored {
		return fmt.Errorf("%s is gitignored; the mirrored skill would be missing its SKILL.md", skillMdLabel)
	}
	contents, err := readFileLabel(skillMdPath, skillMdLabel)
	if err != nil {
		return err
	}
	skill, err := ParseSkillSource(string(contents), skillMdLabel)
	if err != nil {
		return err
	}
	if skill.Name != entryName {
		return fmt.Errorf("%s: \"name\" must match the directory name (%q), got %q", label, entryName, skill.Name)
	}
	return nil
}

// ensureDestDir bảo đảm dest là một thư mục thật (không qua symlink), tạo nếu
// thiếu.
func ensureDestDir(dir, destRel string, label string) (string, error) {
	destParent, destName, found := strings.Cut(destRel, "/")
	if !found {
		return "", fmt.Errorf("invalid destination label (expect `a/b`): %s", destRel)
	}
	dest, err := assertNoSymlinkPath(dir, destParent, destName)
	if err != nil {
		return "", err
	}
	destInfo, exists, err := lstatExists(dest)
	if err != nil {
		return "", err
	}
	if exists && !destInfo.IsDir() {
		return "", fmt.Errorf("%s exists but is not a directory: %s", label, dest)
	}
	if err := os.MkdirAll(dest, 0o750); err != nil {
		return "", fmt.Errorf("create dir %s: %w", dest, err)
	}
	return dest, nil
}

// syncSkills đồng bộ `.agents/skills` sang destLabel ("a/b"). Nguồn thiếu thì
// bỏ qua kèm thông báo và giữ nguyên đích; nguồn tồn tại (kể cả rỗng) thì đích
// được đồng bộ thành bản sao đúng sau khi mọi skill đã validate (validateSkills
// đã chạy chung cho mọi đích trong Sync).
func syncSkills(dir string, checker *ignoreChecker, destLabel string) error {
	source, err := assertNoSymlinkPath(dir, ".agents", "skills")
	if err != nil {
		return err
	}
	sourceInfo, exists, err := lstatExists(source)
	if err != nil {
		return err
	}
	if !exists {
		logf("Skipped skills sync to %s: %s does not exist", destLabel, skillsSourceLabel)
		return nil
	}
	if !sourceInfo.IsDir() {
		return fmt.Errorf("%s is not a directory: %s", skillsSourceLabel, source)
	}
	dest, err := ensureDestDir(dir, destLabel, destLabel)
	if err != nil {
		return err
	}
	return mirror(source, dest, dest, dir, checker, skillsSourceLabel, "")
}

// parsedAgent là một định nghĩa agent đã validate kèm tên.
type parsedAgent struct {
	name  string
	agent AgentSource
}

// readAgents đọc và validate mọi định nghĩa subagent trong `.agents/agents`.
// Trả nil khi thư mục nguồn vắng mặt — khác với rỗng: nguồn rỗng hợp lệ dọn
// sạch đích, nguồn vắng mặt giữ nguyên đích.
func readAgents(sourceDir string, checker *ignoreChecker) ([]parsedAgent, error) {
	sourceInfo, exists, err := lstatExists(sourceDir)
	if err != nil {
		return nil, err
	}
	if !exists {
		return nil, nil
	}
	if !sourceInfo.IsDir() {
		return nil, fmt.Errorf("%s is not a directory: %s", agentsSourceLabel, sourceDir)
	}
	entries, err := os.ReadDir(sourceDir)
	if err != nil {
		return nil, fmt.Errorf("read dir %s: %w", sourceDir, err)
	}
	paths := make([]string, len(entries))
	for i, entry := range entries {
		paths[i] = filepath.Join(sourceDir, entry.Name())
	}
	ignored, err := checker.ignored(paths)
	if err != nil {
		return nil, err
	}
	var (
		mu       sync.Mutex
		parsed   = []parsedAgent{}
		firstErr error
		once     sync.Once
		wg       sync.WaitGroup
	)
	for i, entry := range entries {
		wg.Add(1)
		go func(entry os.DirEntry, ignored bool) {
			defer wg.Done()
			agent, skip, err := parseAgentEntry(entry, sourceDir, ignored)
			if err != nil {
				once.Do(func() { firstErr = err })
				return
			}
			if skip {
				return
			}
			mu.Lock()
			parsed = append(parsed, agent)
			mu.Unlock()
		}(entry, ignored[paths[i]])
	}
	wg.Wait()
	if firstErr != nil {
		return nil, firstErr
	}
	return parsed, nil
}

// parseAgentEntry đọc và validate một entry nguồn `.agents/agents`. skip=true
// là bỏ qua hợp lệ (ignored, symlink, không phải .md); err khác nil là lỗi thật
// của lần đồng bộ.
func parseAgentEntry(entry os.DirEntry, sourceDir string, ignored bool) (parsed parsedAgent, skip bool, err error) {
	sourcePath := filepath.Join(sourceDir, entry.Name())
	if ignored {
		return parsedAgent{}, true, nil
	}
	if entry.Type()&fs.ModeSymlink != 0 {
		logf("skipped symlink %s/%s", agentsSourceLabel, entry.Name())
		return parsedAgent{}, true, nil
	}
	// Chỉ `.md` là định nghĩa agent; entry khác (`.gitkeep`, README,
	// thư mục) bị bỏ qua kèm thông báo thay vì làm hỏng cả lần đồng bộ.
	if !entry.Type().IsRegular() || filepath.Ext(entry.Name()) != ".md" {
		logf("skipped %s/%s: not a .md agent definition", agentsSourceLabel, entry.Name())
		return parsedAgent{}, true, nil
	}
	label := agentsSourceLabel + "/" + entry.Name()
	contents, err := readFileLabel(sourcePath, label)
	if err != nil {
		return parsedAgent{}, false, err
	}
	agent, err := ParseAgentSource(string(contents), label)
	if err != nil {
		return parsedAgent{}, false, err
	}
	expectedName := strings.TrimSuffix(entry.Name(), ".md")
	// `name` là danh tính agent cho cả hai đích, còn tên file quyết định
	// agent ID ở opencode; lệch nhau thì hai đích thấy hai agent khác tên.
	if agent.Name != expectedName {
		return parsedAgent{}, false, fmt.Errorf("%s: \"name\" must match the file name (%q), got %q", label, expectedName, agent.Name)
	}
	return parsedAgent{name: agent.Name, agent: agent}, false, nil
}

// syncAgents sinh định nghĩa subagent cho mọi đích. Đích là bản sao đúng của
// nguồn: file không còn ở nguồn bị xoá. Nguồn vắng mặt thì mọi đích giữ nguyên.
func syncAgents(dir string, checker *ignoreChecker) error {
	source, err := assertNoSymlinkPath(dir, ".agents", "agents")
	if err != nil {
		return err
	}
	agents, err := readAgents(source, checker)
	if err != nil {
		return err
	}
	if agents == nil {
		logf("Skipped agents sync: %s does not exist", agentsSourceLabel)
		return nil
	}
	names := make(map[string]bool, len(agents))
	for _, a := range agents {
		names[a.name+".md"] = true
	}
	for _, t := range targets {
		if err := syncAgentsTarget(dir, t, agents, names); err != nil {
			return err
		}
	}
	return nil
}

// syncAgentsTarget sinh định nghĩa cho một đích: dọn stale rồi ghi song song
// theo format của đích.
func syncAgentsTarget(dir string, t target, agents []parsedAgent, names map[string]bool) error {
	dest, err := ensureDestDir(dir, t.agents, t.agents)
	if err != nil {
		return err
	}
	destEntries, err := readDirOrEmpty(dest)
	if err != nil {
		return err
	}
	if err := removeStale(dest, dest, dir, names, destEntries); err != nil {
		return err
	}
	var writeFns []func() error
	for _, a := range agents {
		writeFns = append(writeFns, func() error {
			return writeAgentForTarget(dir, dest, t, a)
		})
	}
	return parallelCall(writeFns...)
}

// writeAgentForTarget render và ghi một định nghĩa agent cho một đích; cảnh
// báo render được in trước khi ghi.
func writeAgentForTarget(dir, dest string, t target, a parsedAgent) error {
	destPath := filepath.Join(dest, a.name+".md")
	rel, relErr := filepath.Rel(dir, destPath)
	if relErr != nil {
		rel = destPath
	}
	if t.format == "claude" {
		return writeFileLabel(destPath, RenderClaudeAgent(a.agent), dest, rel)
	}
	rendered, err := RenderOpencodeAgent(a.agent)
	if err != nil {
		return err
	}
	for _, warning := range rendered.Warnings {
		logf("%s/%s.md: %s", agentsSourceLabel, a.name, warning)
	}
	return writeFileLabel(destPath, rendered.Contents, dest, rel)
}
