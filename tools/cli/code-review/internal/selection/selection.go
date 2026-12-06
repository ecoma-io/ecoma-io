// Package selection lọc file phù hợp để đưa vào review.
package selection

import (
	"path"
	"strconv"
	"strings"

	"ecoma.io/tools/cli/code-review/internal/diff"
	"ecoma.io/tools/cli/code-review/internal/rules"
)

// maxDiffTokens là ngưỡng ước lượng token của diff một file (chars/4);
// vượt ngưỡng thì file bị loại để không nhét diff khổng lồ vào prompt.
const maxDiffTokens = 160000

// secretGlobPatterns chặn đường dẫn credential built-in qua
// rules.MatchGlob (không phân biệt hoa/thường); hard veto kiểm tra trước
// mọi rule khác kể cả bộ lọc user.
var secretGlobPatterns = []string{
	"**/.ssh/**", "**/id_rsa", "**/id_dsa", "**/id_ecdsa", "**/id_ed25519",
	"**/.netrc", "**/_netrc", "**/.npmrc", "**/.pypirc", "**/.dockercfg",
}

// secretEnvAllowed là các basename .env.* được phép review (template mẫu
// không chứa secret thật).
var secretEnvAllowed = map[string]bool{
	".env.example": true, ".env.sample": true, ".env.template": true,
}

func isSecretPath(p string) bool {
	base := strings.ToLower(path.Base(p))
	if base == ".env" || (strings.HasPrefix(base, ".env.") && !secretEnvAllowed[base]) {
		return true
	}
	for _, pat := range secretGlobPatterns {
		if rules.MatchGlob(pat, p) {
			return true
		}
	}
	return false
}

// defaultExcludePatterns loại test/lock/generated file khỏi review.
var defaultExcludePatterns = []string{
	"**/*_test.go", "**/*.test.ts", "**/*.spec.ts", "**/testdata/**",
	"**/fixtures/**", "**/__snapshots__/**", "**/*.snap", "**/*.pb.go",
	"**/*.pb.cc", "**/*.gen.go", "**/*.generated.*", "**/pnpm-lock.yaml",
	"**/package-lock.json", "**/yarn.lock", "**/go.sum", "**/Cargo.lock",
	"**/*.min.js",
}

// sourceExtensions là tập mở rộng file nguồn được review.
var sourceExtensions = map[string]bool{
	".go": true, ".rs": true, ".py": true, ".java": true, ".ts": true,
	".tsx": true, ".js": true, ".jsx": true, ".mjs": true, ".cjs": true,
	".c": true, ".h": true, ".cpp": true, ".cc": true, ".hpp": true,
	".cs": true, ".rb": true, ".php": true, ".swift": true, ".kt": true,
	".scala": true, ".sql": true, ".sh": true, ".bash": true, ".ps1": true,
	".proto": true, ".vue": true, ".svelte": true, ".astro": true, ".tf": true,
	".md": true, ".css": true, ".yaml": true, ".yml": true,
}

// Select tách danh sách file thành phần được review và phần bị loại, giữ
// nguyên thứ tự input và không đột biến input. Mỗi file nhận lý do của
// rule khớp ĐẦU TIÊN theo thứ tự: secret → binary → deleted → diff quá
// lớn → sai loại file → pattern loại mặc định → bộ lọc user từ rule.json
// (exclude trước, rồi include). Filter rỗng là no-op.
func Select(files []diff.FileDiff, filter rules.Filter) (reviewed []diff.FileDiff, excluded []diff.ExcludedFile) {
	reviewed = make([]diff.FileDiff, 0, len(files))
	excluded = make([]diff.ExcludedFile, 0)
	for _, f := range files {
		reason, ok := excludeReason(f)
		if !ok {
			reason, ok = userExcludeReason(f.Path, filter)
		}
		if ok {
			excluded = append(excluded, diff.ExcludedFile{Path: f.Path, Reason: reason})
			continue
		}
		reviewed = append(reviewed, f)
	}
	return reviewed, excluded
}

// userExcludeReason áp bộ lọc user từ rule.json sau các rule nội bộ:
// exclude cấm trực tiếp, còn thiếu include thì loại vì không khớp.
func userExcludeReason(p string, filter rules.Filter) (string, bool) {
	if filter.Excluded(p) {
		return "excluded by rule.json exclude pattern", true
	}
	if !filter.Included(p) {
		return "not matched by rule.json include patterns", true
	}
	return "", false
}

// excludeReason trả về lý do loại file; false nếu file được review.
// Secret path đứng đầu: không pattern include/exclude nào của user được
// nhận một file secret vào review, và lý do loại không bao giờ là lý do
// user.
func excludeReason(f diff.FileDiff) (string, bool) {
	if isSecretPath(f.Path) {
		return "matches a built-in secret path", true
	}
	if f.Binary {
		return "binary file", true
	}
	if f.Status == "deleted" {
		return "deleted file", true
	}
	if diffChars(f)/4 > maxDiffTokens {
		return "diff too large", true
	}
	if !sourceExtensions[path.Ext(f.Path)] {
		return "unsupported file type", true
	}
	for _, p := range defaultExcludePatterns {
		if matchPattern(p, f.Path) {
			return "excluded by default pattern", true
		}
	}
	return "", false
}

// diffChars ước lượng số ký tự khi render diff của file thành unified
// diff (header + các hunk, mỗi dòng 1 prefix + text + newline). Ước lượng
// theo byte là đủ cho mục đích chặn ngưỡng token.
func diffChars(f diff.FileDiff) int {
	oldPath := f.OldPath
	if oldPath == "" {
		oldPath = f.Path
	}
	n := len("diff --git a/") + len(oldPath) + len(" b/") + len(f.Path) + 1
	n += len("--- a/") + len(oldPath) + 1
	n += len("+++ b/") + len(f.Path) + 1
	for _, h := range f.Hunks {
		n += 12 + len(strconv.Itoa(h.OldStart)) + len(strconv.Itoa(h.OldCount)) +
			len(strconv.Itoa(h.NewStart)) + len(strconv.Itoa(h.NewCount))
		for _, ln := range h.Lines {
			n += 2 + len(ln.Text)
		}
	}
	return n
}

// matchPattern so khớp pattern glob với path dạng forward-slash. "**"
// phủ nhiều cấp thư mục; "*" và "?" không vượt qua "/".
func matchPattern(pattern, target string) bool {
	return matchSegs(strings.Split(pattern, "/"), strings.Split(target, "/"), 0, 0)
}

// matchSegs duyệt bằng chỉ số thay vì cắt slice; không có slice hở nên
// luôn trong phạm vi (gosec G602 không suy ra điều này từ vòng lặp range).
func matchSegs(pat, tgt []string, pi, ti int) bool {
	if pi == len(pat) {
		return ti == len(tgt)
	}
	if pat[pi] == "**" {
		for i := ti; i <= len(tgt); i++ {
			if matchSegs(pat, tgt, pi+1, i) {
				return true
			}
		}
		return false
	}
	if ti == len(tgt) {
		return false
	}
	ok, err := path.Match(pat[pi], tgt[ti])
	// pattern hỏng thì coi như không khớp (fail-closed).
	return err == nil && ok && matchSegs(pat, tgt, pi+1, ti+1)
}
