package config

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// loadEnvFiles đọc tuần tự các file .env theo paths, gộp biến vào một map:
// file sau đè file trước. Giá trị được expand ngay khi lưu, ưu tiên process
// env rồi mới đến biến đã định nghĩa ở các file trước; biến chỉ định nghĩa
// ở file sau sẽ không thấy được ở file trước.
func loadEnvFiles(paths []string, env func(string) string) (map[string]string, error) {
	vars := map[string]string{}
	for _, p := range paths {
		// #nosec G304 -- đọc .env do người dùng chỉ định là mục đích của
		// hàm; lỗi đọc được bọc thành usage error ngay dưới.
		data, err := os.ReadFile(p)
		if err != nil {
			return nil, fmt.Errorf("usage: cannot read env file %s: %w", p, err)
		}
		for line := range strings.SplitSeq(string(data), "\n") {
			key, value, ok := parseEnvLine(line)
			if !ok {
				continue
			}
			// Quote đơn giữ nguyên văn, không expand (quy ước dotenv).
			if len(value) >= 2 && strings.HasPrefix(value, "'") && strings.HasSuffix(value, "'") {
				vars[key] = value[1 : len(value)-1]
				continue
			}
			vars[key] = expandEnvVar(strings.Trim(value, `"`), vars, env)
		}
	}
	return vars, nil
}

// autoEnvFile trả về đường dẫn .env ở repo root, xác định qua
// "git rev-parse --show-toplevel" chạy ở thư mục hiện tại; ok=false khi
// không xác định được repo root hoặc file không tồn tại.
func autoEnvFile() (string, bool) {
	out, err := exec.CommandContext(context.Background(), "git", "rev-parse", "--show-toplevel").Output() // shortcut: no ctx available in this helper, upgrade when threading ctx through config parsing
	if err != nil {
		return "", false
	}
	p := filepath.Join(strings.TrimSpace(string(out)), ".env")
	if _, err := os.Stat(p); err != nil {
		return "", false
	}
	return p, true
}

func parseEnvLine(line string) (string, string, bool) {
	line = strings.TrimSpace(line)
	if line == "" || strings.HasPrefix(line, "#") {
		return "", "", false
	}
	line = strings.TrimPrefix(line, "export ")
	key, value, found := strings.Cut(line, "=")
	if !found {
		return "", "", false
	}
	key = strings.TrimSpace(key)
	value = strings.TrimSpace(value)
	if key == "" {
		return "", "", false
	}
	return key, value, true
}

// expandEnvVar thay $VAR và ${VAR} bằng giá trị từ env rồi vars, thống
// nhất thứ tự ưu tiên tổng thể "process env > file"; biến không tìm thấy
// thành chuỗi rỗng, "$" không mở đầu tên biến được giữ nguyên. Giá trị tra
// cứu được chèn nguyên văn, không expand đệ quy để giá trị env quá trình
// chứa "$" không bị phân giải thêm.
func expandEnvVar(s string, vars map[string]string, env func(string) string) string {
	lookup := func(name string) string {
		if v := env(name); v != "" {
			return v
		}
		return vars[name]
	}
	var b strings.Builder
	for i := 0; i < len(s); {
		c := s[i]
		if c != '$' || i == len(s)-1 {
			b.WriteByte(c)
			i++
			continue
		}
		rest := s[i+1:]
		name := ""
		if strings.HasPrefix(rest, "{") {
			if end := strings.IndexByte(rest, '}'); end > 1 {
				name = rest[1:end]
				i += end + 2
			}
		} else if isNameStart(rest[0]) {
			j := 1
			for j < len(rest) && isNameChar(rest[j]) {
				j++
			}
			name = rest[:j]
			i += j + 1
		}
		if name == "" {
			b.WriteByte(c)
			i++
			continue
		}
		b.WriteString(lookup(name))
	}
	return b.String()
}

func isNameStart(c byte) bool {
	return c == '_' || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z')
}

func isNameChar(c byte) bool {
	return isNameStart(c) || (c >= '0' && c <= '9')
}
