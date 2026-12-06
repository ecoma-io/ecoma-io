package rules

import (
	"path"
	"strings"
)

// MatchGlob so khớp pattern glob với path repo-relative (dấu gạch chéo
// forward), không phân biệt hoa/thường. Nhóm "{" được mở rộng thành các
// phương án thay thế (hỗ trợ một mức lồng); pattern không chứa "/" chỉ áp
// dụng cho basename của path; pattern chứa "/" so khớp theo đoạn: "**"
// khớp không hoặc nhiều đoạn path, các đoạn còn lại theo ngữ nghĩa
// path.Match ("*" và "?" không vượt qua "/"). Pattern hỏng (ví dụ lớp ký
// tự chưa đóng) trả false, không panic.
func MatchGlob(pattern, target string) bool {
	pattern = strings.ToLower(pattern)
	target = strings.ToLower(target)
	for _, p := range expandBraces(pattern) {
		if !strings.Contains(p, "/") {
			if matchSegs(strings.Split(p, "/"), []string{path.Base(target)}, 0, 0) {
				return true
			}
			continue
		}
		if matchSegs(strings.Split(p, "/"), strings.Split(target, "/"), 0, 0) {
			return true
		}
	}
	return false
}

// expandBraces mở rộng mỗi nhóm {a,b,c} thành các pattern thay thế, hỗ trợ
// một mức lồng (dấu phẩy bên trong nhóm lồng không tách); nhóm chưa đóng
// "{" được giữ nguyên văn: path.Match coi là ký tự thường nên chỉ không
// khớp, không panic.
func expandBraces(s string) []string {
	start := strings.IndexByte(s, '{')
	if start < 0 {
		return []string{s}
	}
	depth := 0
	for i := start; i < len(s); i++ {
		switch s[i] {
		case '{':
			depth++
		case '}':
			depth--
			if depth != 0 {
				continue
			}
			var out []string
			for _, alt := range splitAlts(s[start+1 : i]) {
				out = append(out, expandBraces(s[:start]+alt+s[i+1:])...)
			}
			return out
		}
	}
	return []string{s}
}

// splitAlts tách các phương án ở mức cao nhất của một nhóm brace.
func splitAlts(s string) []string {
	var alts []string
	depth, last := 0, 0
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '{':
			depth++
		case '}':
			depth--
		case ',':
			if depth == 0 {
				alts = append(alts, s[last:i])
				last = i + 1
			}
		}
	}
	return append(alts, s[last:])
}

// matchSegs so khớp đoạn pattern từ pi với target từ ti; "**" khớp không
// hoặc nhiều đoạn, đoạn còn lại theo ngữ nghĩa path.Match. Pattern hỏng
// thì coi như không khớp (fail-closed). Duyệt bằng chỉ số thay vì cắt
// slice để đệ quy không cấp phát; matchSegs không nhận slice hở nên luôn
// trong phạm vi (gosec G602 không suy ra điều này từ vòng lặp range).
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
	return err == nil && ok && matchSegs(pat, tgt, pi+1, ti+1)
}
