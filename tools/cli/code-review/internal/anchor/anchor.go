// Package anchor định vị lại trích dẫn code của model về số dòng thật
// trong file: so khớp sliding-window đã chuẩn hoá, ưu tiên dòng new-side
// của hunk, rồi toàn bộ file mới, rồi duy nhất hoá qua các file khác
// trong diff.
package anchor

import (
	"strings"

	"ecoma.io/tools/cli/code-review/internal/diff"
)

// line là dòng ứng viên đã chuẩn hoá kèm số dòng 1-based thật trên file
// mới; dòng rỗng sau chuẩn hoá bị loại khỏi chuỗi ứng viên.
type line struct {
	no   int
	text string
}

// Anchor tìm vị trí của quote trong FileDiff fd; khi không thấy trong fd,
// tìm trong mọi file của all để tái định vị cross-file. Chỉ chấp nhận tái
// định vị khi đúng MỘT file chứa quote — boilerplate giống nhau xuất hiện
// ở nhiều file thì từ chối vì mập mờ. Trả về path và khoảng dòng 1-based
// inclusive trên file mới; ok=false khi không neo được (kể cả quote rỗng).
func Anchor(quote string, fd diff.FileDiff, all []diff.FileDiff) (path string, start, end int, ok bool) {
	q := normalize(quote)
	if len(q) == 0 {
		return "", 0, 0, false
	}
	if s, e, found := findRun(q, hunkLines(fd)); found {
		return fd.Path, s, e, true
	}
	if s, e, found := findRun(q, fileLines(fd)); found {
		return fd.Path, s, e, true
	}
	hitPath, hitStart, hitEnd, filesWithHit := "", 0, 0, 0
	for _, f := range all {
		s, e, found := findRun(q, hunkLines(f))
		if !found {
			s, e, found = findRun(q, fileLines(f))
		}
		if !found {
			continue
		}
		filesWithHit++
		if filesWithHit == 1 {
			hitPath, hitStart, hitEnd = f.Path, s, e
		}
	}
	if filesWithHit != 1 {
		return "", 0, 0, false
	}
	return hitPath, hitStart, hitEnd, true
}

// findRun tìm quote như một run liên tiếp trong chuỗi dòng ứng viên đã
// chuẩn hoá; trả về số dòng thật của điểm đầu và điểm cuối của run đầu
// tiên tìm thấy.
func findRun(quote []string, lines []line) (start, end int, ok bool) {
	n := len(quote)
	for i := 0; i+n <= len(lines); i++ {
		match := true
		for j := range n {
			if lines[i+j].text != quote[j] {
				match = false
				break
			}
		}
		if match {
			return lines[i].no, lines[i+n-1].no, true
		}
	}
	return 0, 0, false
}

// hunkLines thu thập dòng new-side của mọi hunk (Kind ' ' và '+'):
// counter chạy từ hunk.NewStart và chỉ tiến trên ' ' và '+'; dòng '-'
// không tồn tại trên file mới nên bị bỏ qua hoàn toàn.
func hunkLines(fd diff.FileDiff) []line {
	var out []line
	for _, h := range fd.Hunks {
		no := h.NewStart
		for _, l := range h.Lines {
			if l.Kind != ' ' && l.Kind != '+' {
				continue
			}
			if t := normLine(l.Text); t != "" {
				out = append(out, line{no: no, text: t})
			}
			no++
		}
	}
	return out
}

// fileLines thu thập toàn bộ NewContent dưới dạng (i+1, dòng); NewContent
// nil (file deleted/binary) trả chuỗi rỗng.
func fileLines(fd diff.FileDiff) []line {
	out := make([]line, 0, len(fd.NewContent))
	for i, t := range fd.NewContent {
		if n := normLine(t); n != "" {
			out = append(out, line{no: i + 1, text: n})
		}
	}
	return out
}

// normalize tách quote thành các dòng đã chuẩn hoá, bỏ dòng rỗng.
func normalize(quote string) []string {
	var out []string
	for l := range strings.SplitSeq(quote, "\n") {
		if n := normLine(l); n != "" {
			out = append(out, n)
		}
	}
	return out
}

// normLine chuẩn hoá một dòng: trim khoảng trắng, bỏ MỘT ký tự '+' hoặc
// '-' đầu nếu có (model hay copy kèm marker diff), trim lại.
func normLine(s string) string {
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "+") || strings.HasPrefix(s, "-") {
		s = strings.TrimSpace(s[1:])
	}
	return s
}
