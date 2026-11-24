package diff

import (
	"fmt"
	"strconv"
	"strings"
)

// parseUnifiedDiff parse stdout của git diff/git show thành []FileDiff.
// Các dòng trước "diff --git" đầu tiên (header commit của git show) được
// bỏ qua; sau đó mọi dòng không nhận diện được là lỗi "malformed diff at
// line N". Số dòng mỗi hunk được kiểm tra chặt với khai báo @@ để bắt
// hunk bị cắt cụt.
func parseUnifiedDiff(data []byte) ([]FileDiff, error) {
	lines := diffLines(data)
	var (
		files  []FileDiff
		cur    *fileState
		counts *hunkCounts
	)
	for i, ln := range lines {
		n := i + 1
		if cur == nil {
			if strings.HasPrefix(ln, "diff --git ") {
				cur = newFileState(ln)
			}
			continue
		}
		if counts != nil {
			finished, err := applyHunkLine(cur, counts, ln, n)
			if err != nil {
				return nil, err
			}
			if finished {
				counts = nil
			}
			continue
		}
		switch {
		case strings.HasPrefix(ln, "diff --git "):
			files = append(files, cur.finalize())
			cur = newFileState(ln)
		case strings.HasPrefix(ln, "@@ "):
			h, c, err := parseHunk(ln, n)
			if err != nil {
				return nil, err
			}
			cur.fd.Hunks = append(cur.fd.Hunks, h)
			counts = c
		default:
			if err := applyFileLine(cur, ln, n); err != nil {
				return nil, err
			}
		}
	}
	if cur != nil {
		files = append(files, cur.finalize())
	}
	if counts != nil {
		return nil, malformed(len(lines) + 1)
	}
	return files, nil
}

// applyHunkLine áp một dòng thân hunk vào hunk đang mở và cập nhật counter;
// trả về finished khi hunk đã đủ dòng khai báo. `n` là số dòng 1-based để
// báo lỗi.
func applyHunkLine(cur *fileState, counts *hunkCounts, ln string, n int) (finished bool, err error) {
	kind, text, counted := classifyBody(ln)
	if !counted {
		return false, nil
	}
	if kind != ' ' && kind != '-' && kind != '+' {
		return false, malformed(n)
	}
	h := &cur.fd.Hunks[len(cur.fd.Hunks)-1]
	h.Lines = append(h.Lines, Line{Kind: kind, Text: text})
	switch kind {
	case ' ':
		counts.seenOld++
		counts.seenNew++
	case '-':
		counts.seenOld++
	case '+':
		counts.seenNew++
	}
	if counts.seenOld > counts.expOld || counts.seenNew > counts.expNew {
		return false, malformed(n)
	}
	return counts.seenOld == counts.expOld && counts.seenNew == counts.expNew, nil
}

// applyFileLine áp một dòng header/metadata file (không phải hunk, không
// phải "diff --git") vào fileState; trả lỗi malformed cho dòng không nhận
// diện được. `n` là số dòng 1-based để báo lỗi.
func applyFileLine(cur *fileState, ln string, n int) error {
	switch {
	case strings.HasPrefix(ln, "\\"):
		return nil
	case strings.HasPrefix(ln, "Binary files "):
		if !cur.setBinaryLine(ln) {
			return malformed(n)
		}
	case ln == "GIT binary patch":
		cur.fd.Binary = true
	case strings.HasPrefix(ln, "new file mode"):
		cur.newFile = true
	case strings.HasPrefix(ln, "deleted file mode"):
		cur.deleted = true
	case strings.HasPrefix(ln, "rename from "):
		cur.fd.OldPath = unquoteToken(ln[len("rename from "):])
		cur.renamed = true
	case strings.HasPrefix(ln, "rename to "):
		cur.fd.Path = unquoteToken(ln[len("rename to "):])
		cur.renamed = true
	case strings.HasPrefix(ln, "--- "):
		if !cur.setOldSide(ln) {
			return malformed(n)
		}
	case strings.HasPrefix(ln, "+++ "):
		if !cur.setNewSide(ln) {
			return malformed(n)
		}
	case strings.HasPrefix(ln, "index "),
		strings.HasPrefix(ln, "similarity index "),
		strings.HasPrefix(ln, "dissimilarity index "),
		strings.HasPrefix(ln, "old mode "),
		strings.HasPrefix(ln, "new mode "):
	default:
		return malformed(n)
	}
	return nil
}

// hunkCounts theo dõi số dòng đã thấy so với khai báo của header @@.
type hunkCounts struct {
	expOld, expNew, seenOld, seenNew int
}

// fileState là trạng thái parse của một file đang được đọc.
type fileState struct {
	fd      FileDiff
	headOld string // path a-side từ dòng "diff --git"
	headNew string // path b-side từ dòng "diff --git"
	oldSide string // path từ dòng "---"
	newSide string // path từ dòng "+++"
	binOld  string
	binNew  string
	newFile bool
	deleted bool
	renamed bool
}

func newFileState(line string) *fileState {
	fs := &fileState{}
	fs.headOld, fs.headNew = parseDiffGitLine(line)
	return fs
}

// setOldSide parse dòng "--- a/x"; "/dev/null" nghĩa là file mới.
func (fs *fileState) setOldSide(ln string) bool {
	p, isNull, ok := headerSide(ln)
	if !ok {
		return false
	}
	if isNull {
		fs.newFile = true
	} else {
		fs.oldSide = p
	}
	return true
}

// setNewSide parse dòng "+++ b/x"; "/dev/null" nghĩa là file bị xoá.
func (fs *fileState) setNewSide(ln string) bool {
	p, isNull, ok := headerSide(ln)
	if !ok {
		return false
	}
	if isNull {
		fs.deleted = true
	} else {
		fs.newSide = p
	}
	return true
}

func (fs *fileState) setBinaryLine(ln string) bool {
	old, nw, ok := parseBinaryLine(ln)
	if !ok {
		return false
	}
	fs.fd.Binary = true
	fs.binOld, fs.binNew = old, nw
	return true
}

// finalize chốt FileDiff: Path theo thứ tự ưu tiên rename to > dòng "+++"
// > dòng "---" > Binary b-side > header "diff --git"; Status chốt theo
// rename > deleted > added > modified.
func (fs *fileState) finalize() FileDiff {
	fd := fs.fd
	if fd.Path == "" {
		fd.Path = firstPath(fs.newSide, fs.binNew, fs.headNew, fs.oldSide, fs.binOld, fs.headOld)
	}
	if fd.Status == "" {
		switch {
		case fs.renamed:
			fd.Status = "renamed"
		case fs.deleted:
			fd.Status = "deleted"
		case fs.newFile:
			fd.Status = "added"
		default:
			fd.Status = "modified"
		}
	}
	return fd
}

// firstPath trả về path khác rỗng và khác "/dev/null" đầu tiên.
func firstPath(cands ...string) string {
	for _, c := range cands {
		if c != "" && c != "/dev/null" {
			return c
		}
	}
	return ""
}

// classifyBody phân loại dòng thân hunk: ' ' context, '-' bớt, '+' thêm;
// dòng bắt đầu '\' là marker "\ No newline"; dòng rỗng coi là context
// rỗng (git luôn emit prefix, đây chỉ là phòng hờ).
func classifyBody(ln string) (kind byte, text string, counted bool) {
	switch {
	case ln == "":
		return ' ', "", true
	case ln[0] == '\\':
		return 0, "", false
	default:
		return ln[0], ln[1:], true
	}
}

// diffLines tách output thành dòng: tách theo '\n', bỏ '\r' cuối dòng và
// bỏ đúng một phần tử rỗng sinh ra bởi '\n' kết thúc output.
func diffLines(data []byte) []string {
	lines := strings.Split(string(data), "\n")
	if len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	for i := range lines {
		lines[i] = strings.TrimSuffix(lines[i], "\r")
	}
	return lines
}

// splitLines tách nội dung file thành dòng: tách theo '\n', bỏ '\r' cuối
// mỗi dòng và bỏ phần tử rỗng do '\n' kết thúc file; nội dung rỗng trả
// nil. Cùng ngữ nghĩa với cách parser đếm dòng hunk.
func splitLines(data []byte) []string {
	if len(data) == 0 {
		return nil
	}
	lines := diffLines(data)
	if len(lines) == 1 && lines[0] == "" {
		return nil
	}
	return lines
}

func malformed(line int) error {
	return fmt.Errorf("malformed diff at line %d", line)
}

// parseHunk parse header "@@ -a,b +c,d @@ context"; dạng "-a" (không dấu
// phẩy) nghĩa là count 1, "-a,0" nghĩa là 0 dòng.
func parseHunk(ln string, lineNo int) (Hunk, *hunkCounts, error) {
	rest, ok := strings.CutPrefix(ln, "@@ ")
	if !ok {
		return Hunk{}, nil, malformed(lineNo)
	}
	oldStart, oldCount, rest, ok := parseRange(rest)
	if !ok || !strings.HasPrefix(rest, " ") {
		return Hunk{}, nil, malformed(lineNo)
	}
	newStart, newCount, rest, ok := parseRange(rest[1:])
	if !ok || !strings.HasPrefix(rest, " @@") {
		return Hunk{}, nil, malformed(lineNo)
	}
	h := Hunk{OldStart: oldStart, OldCount: oldCount, NewStart: newStart, NewCount: newCount}
	return h, &hunkCounts{expOld: oldCount, expNew: newCount}, nil
}

// parseRange parse "a,b" hoặc "a" từ đầu chuỗi; trả về start, count và
// phần chuỗi còn lại.
func parseRange(s string) (start, count int, rest string, ok bool) {
	if len(s) == 0 || (s[0] != '-' && s[0] != '+') {
		return 0, 0, "", false
	}
	i := 1
	j := i
	for j < len(s) && s[j] >= '0' && s[j] <= '9' {
		j++
	}
	if j == i {
		return 0, 0, "", false
	}
	start, _ = strconv.Atoi(s[i:j])
	count = 1
	if j < len(s) && s[j] == ',' {
		k := j + 1
		m := k
		for m < len(s) && s[m] >= '0' && s[m] <= '9' {
			m++
		}
		if m == k {
			return 0, 0, "", false
		}
		count, _ = strconv.Atoi(s[k:m])
		j = m
	}
	return start, count, s[j:], true
}

// parseDiffGitLine tách "diff --git a/x b/y" thành cặp path. Git quote
// path chứa ký tự đặc biệt (C-style); path chỉ chứa dấu cách thì emit thô,
// khi đó tách tại " b/" cuối cùng — đúng với mọi output git thực tế.
func parseDiffGitLine(ln string) (old, nw string) {
	rest, ok := strings.CutPrefix(ln, "diff --git ")
	if !ok {
		return "", ""
	}
	if strings.HasPrefix(rest, `"`) {
		end := endQuoted(rest)
		if end < 0 {
			return "", ""
		}
		old = unquoteToken(rest[:end+1])
		nw = unquoteToken(strings.TrimPrefix(rest[end+1:], " "))
	} else if i := strings.LastIndex(rest, " b/"); i >= 0 {
		old, nw = rest[:i], rest[i+1:]
	} else {
		old, nw = rest, rest
	}
	return stripPrefix(old), stripPrefix(nw)
}

// headerSide tách path từ dòng "--- a/x" hoặc "+++ b/x"; git thêm TAB sau
// path khi path chứa dấu cách để tránh nhập nhằng. Trả về isNull khi
// marker là /dev/null.
func headerSide(ln string) (p string, isNull, ok bool) {
	rest, has := strings.CutPrefix(ln, "--- ")
	if !has {
		rest, has = strings.CutPrefix(ln, "+++ ")
		if !has {
			return "", false, false
		}
	}
	tok := rest
	if i := strings.IndexByte(rest, '\t'); i >= 0 {
		tok = rest[:i]
	}
	tok = unquoteToken(tok)
	if tok == "/dev/null" {
		return "", true, true
	}
	return stripPrefix(tok), false, true
}

// parseBinaryLine tách "Binary files X and Y differ" thành 2 path, hỗ trợ
// cả dạng C-quoted lẫn path thô chứa dấu cách.
func parseBinaryLine(ln string) (old, nw string, ok bool) {
	rest, has := strings.CutPrefix(ln, "Binary files ")
	if !has {
		return "", "", false
	}
	rest, has = strings.CutSuffix(rest, " differ")
	if !has {
		return "", "", false
	}
	if strings.HasPrefix(rest, `"`) {
		end := endQuoted(rest)
		if end < 0 {
			return "", "", false
		}
		old = unquoteToken(rest[:end+1])
		tail := strings.TrimPrefix(rest[end+1:], " and ")
		if tail == "" {
			return "", "", false
		}
		nw = unquoteToken(tail)
		return stripPrefix(old), stripPrefix(nw), true
	}
	for i := strings.Index(rest, " and "); i >= 0; i = strings.Index(rest, " and ") {
		tail := rest[i+len(" and "):]
		if strings.HasPrefix(tail, `"`) || strings.HasPrefix(tail, "b/") || tail == "/dev/null" {
			return stripPrefix(rest[:i]), stripPrefix(tail), true
		}
		rest = rest[i+1:]
	}
	return "", "", false
}

// stripPrefix bỏ "a/" hoặc "b/" mà git thêm vào path trong diff.
func stripPrefix(p string) string {
	if p == "/dev/null" {
		return p
	}
	return strings.TrimPrefix(strings.TrimPrefix(p, "a/"), "b/")
}

// unquoteToken đổi token path C-quoted của git ("a/x y") về path thường;
// token không hợp lệ C-quote thì giữ nguyên.
func unquoteToken(tok string) string {
	if len(tok) >= 2 && tok[0] == '"' && tok[len(tok)-1] == '"' {
		if u, err := strconv.Unquote(tok); err == nil {
			return u
		}
	}
	return tok
}

// endQuoted trả về index của dấu " đóng của chuỗi C-quoted bắt đầu tại
// s[0] == '"', không tính ký tự bị escape bằng '\'.
func endQuoted(s string) int {
	esc := false
	for i := 1; i < len(s); i++ {
		if esc {
			esc = false
			continue
		}
		switch s[i] {
		case '\\':
			esc = true
		case '"':
			return i
		}
	}
	return -1
}
