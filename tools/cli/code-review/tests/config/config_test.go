package config_test

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"ecoma.io/libs/engineering/test-utils-go"
	"ecoma.io/tools/cli/code-review/internal/config"
)

func TestMain(m *testing.M) {
	testutils.ScrubGitEnv()
	// Chạy toàn bộ package trong thư mục ngoài repo để auto-load .env
	// (git rev-parse tìm root từ thư mục hiện tại) không đọc nhầm .env của
	// workspace thật; test tự động-load tự dựng repo git riêng.
	dir, err := os.MkdirTemp("", "code-review-config-test")
	if err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	if err := os.Chdir(dir); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	code := m.Run()
	if rmErr := os.RemoveAll(dir); rmErr != nil {
		fmt.Println(rmErr)
	}
	os.Exit(code)
}

// emptyEnv là env rỗng cho các test không quan tâm môi trường.
func emptyEnv(string) string { return "" }

func TestParseDefaults(t *testing.T) {
	cfg, err := config.Parse([]string{"--model", "claude-3"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	want := config.Config{
		Model:           "claude-3",
		Format:          "text",
		Output:          "-",
		Mode:            "workspace",
		To:              "HEAD",
		Timeout:         120 * time.Second,
		Concurrency:     4,
		MaxRounds:       20,
		MaxTokensBudget: 1_000_000,
		DiffContext:     3,
		MaxRetries:      3,
		Effort:          "medium",
	}
	if !reflect.DeepEqual(cfg, want) {
		t.Errorf("Parse() = %+v, want %+v", cfg, want)
	}
}

func TestParseFlagBeatsDefault(t *testing.T) {
	cfg, err := config.Parse([]string{
		"--model", "m",
		"--base-url", "http://flag.example",
		"--api-key", "flag-key",
		"--format", "json",
		"--output", "out.json",
		"--timeout", "30s",
		"--concurrency", "8",
		"--max-rounds", "5",
		"--max-tokens-budget", "2000",
		"--diff-context", "7",
		"--max-retries", "1",
	}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.BaseURL != "http://flag.example" {
		t.Errorf("BaseURL = %q, want %q", cfg.BaseURL, "http://flag.example")
	}
	if cfg.APIKey != "flag-key" {
		t.Errorf("APIKey = %q, want %q", cfg.APIKey, "flag-key")
	}
	if cfg.Format != "json" {
		t.Errorf("Format = %q, want %q", cfg.Format, "json")
	}
	if cfg.Output != "out.json" {
		t.Errorf("Output = %q, want %q", cfg.Output, "out.json")
	}
	if cfg.Timeout != 30*time.Second {
		t.Errorf("Timeout = %v, want %v", cfg.Timeout, 30*time.Second)
	}
	if cfg.Concurrency != 8 {
		t.Errorf("Concurrency = %d, want 8", cfg.Concurrency)
	}
	if cfg.MaxRounds != 5 {
		t.Errorf("MaxRounds = %d, want 5", cfg.MaxRounds)
	}
	if cfg.MaxTokensBudget != 2000 {
		t.Errorf("MaxTokensBudget = %d, want 2000", cfg.MaxTokensBudget)
	}
	if cfg.DiffContext != 7 {
		t.Errorf("DiffContext = %d, want 7", cfg.DiffContext)
	}
	if cfg.MaxRetries != 1 {
		t.Errorf("MaxRetries = %d, want 1", cfg.MaxRetries)
	}
}

func TestParseFlagBeatsEnv(t *testing.T) {
	env := func(key string) string {
		switch key {
		case "CODE_REVIEW_BASE_URL":
			return "http://env.example"
		case "CODE_REVIEW_API_KEY":
			return "env-key"
		}
		return ""
	}
	cfg, err := config.Parse([]string{
		"--model", "m",
		"--base-url", "http://flag.example",
		"--api-key", "flag-key",
	}, env)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.BaseURL != "http://flag.example" {
		t.Errorf("BaseURL = %q, want flag value %q", cfg.BaseURL, "http://flag.example")
	}
	if cfg.APIKey != "flag-key" {
		t.Errorf("APIKey = %q, want flag value %q", cfg.APIKey, "flag-key")
	}
}

func TestParseEnvBeatsDefaultWhenFlagMissing(t *testing.T) {
	env := func(key string) string {
		if key == "CODE_REVIEW_API_KEY" {
			return "env-key"
		}
		return ""
	}
	cfg, err := config.Parse([]string{"--model", "m"}, env)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "env-key" {
		t.Errorf("APIKey = %q, want %q", cfg.APIKey, "env-key")
	}
}

func TestParseEnvConfiguresEveryFlag(t *testing.T) {
	requested := map[string]bool{}
	cfg, err := config.Parse([]string{}, func(key string) string {
		requested[key] = true
		switch key {
		case "CODE_REVIEW_MODEL":
			return "env-model"
		case "CODE_REVIEW_FORMAT":
			return "json"
		case "CODE_REVIEW_OUTPUT":
			return "out.json"
		case "CODE_REVIEW_TIMEOUT":
			return "45s"
		case "CODE_REVIEW_CONCURRENCY":
			return "8"
		case "CODE_REVIEW_MAX_TOKENS_BUDGET":
			return "5000"
		case "CODE_REVIEW_BASE_URL":
			return "http://env.example"
		case "CODE_REVIEW_API_KEY":
			return "env-key"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	for key := range requested {
		if !strings.HasPrefix(key, "CODE_REVIEW_") {
			t.Errorf("env consulted for %q, want only keys with CODE_REVIEW_ prefix", key)
		}
	}
	if cfg.Model != "env-model" {
		t.Errorf("Model = %q, want env value %q", cfg.Model, "env-model")
	}
	if cfg.Format != "json" || cfg.Output != "out.json" {
		t.Errorf("Format/Output = %q/%q, want env values", cfg.Format, cfg.Output)
	}
	if cfg.Timeout != 45*time.Second {
		t.Errorf("Timeout = %v, want 45s from env", cfg.Timeout)
	}
	if cfg.Concurrency != 8 {
		t.Errorf("Concurrency = %d, want 8 from env", cfg.Concurrency)
	}
	if cfg.MaxTokensBudget != 5000 {
		t.Errorf("MaxTokensBudget = %d, want 5000 from env", cfg.MaxTokensBudget)
	}
	if cfg.BaseURL != "http://env.example" || cfg.APIKey != "env-key" {
		t.Errorf("BaseURL/APIKey = %q/%q, want env values", cfg.BaseURL, cfg.APIKey)
	}
}

func TestParseInvalidEnvValueIsUsageError(t *testing.T) {
	_, err := config.Parse([]string{"--model", "m"}, func(key string) string {
		if key == "CODE_REVIEW_TIMEOUT" {
			return "abc"
		}
		return ""
	})
	if err == nil {
		t.Fatal("Parse() error = nil, want usage error for invalid CODE_REVIEW_TIMEOUT")
	}
	if !strings.HasPrefix(err.Error(), "usage:") {
		t.Errorf("Parse() error = %q, want prefix %q", err.Error(), "usage:")
	}
}

func TestParseModeSelection(t *testing.T) {
	tests := []struct {
		name string
		args []string
		want string
	}{
		{name: "no flags defaults to workspace", args: []string{"--model", "m"}, want: "workspace"},
		{name: "commit flag selects commit mode", args: []string{"--model", "m", "--commit", "abc123"}, want: "commit"},
		{name: "from flag selects range mode", args: []string{"--model", "m", "--from", "main"}, want: "range"},
		{
			name: "commit takes precedence over from",
			args: []string{"--model", "m", "--commit", "abc123", "--from", "main"},
			want: "commit",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg, err := config.Parse(tt.args, emptyEnv)
			if err != nil {
				t.Fatalf("Parse() error = %v, want nil", err)
			}
			if cfg.Mode != tt.want {
				t.Errorf("Mode = %q, want %q", cfg.Mode, tt.want)
			}
		})
	}
}

func TestParseUsageErrors(t *testing.T) {
	tests := []struct {
		name string
		args []string
	}{
		{name: "missing model", args: []string{}},
		{name: "invalid format", args: []string{"--model", "m", "--format", "yaml"}},
		{name: "zero timeout", args: []string{"--model", "m", "--timeout", "0s"}},
		{name: "negative timeout", args: []string{"--model", "m", "--timeout", "-1s"}},
		{name: "zero concurrency", args: []string{"--model", "m", "--concurrency", "0"}},
		{name: "zero max rounds", args: []string{"--model", "m", "--max-rounds", "0"}},
		{name: "zero max tokens budget", args: []string{"--model", "m", "--max-tokens-budget", "0"}},
		{name: "zero diff context", args: []string{"--model", "m", "--diff-context", "0"}},
		{name: "zero max retries", args: []string{"--model", "m", "--max-retries", "0"}},
		{name: "unknown flag", args: []string{"--model", "m", "--bogus"}},
		{name: "invalid duration value", args: []string{"--model", "m", "--timeout", "abc"}},
		{name: "to outside range mode", args: []string{"--model", "m", "--to", "HEAD~1"}},
		{name: "to in commit mode", args: []string{"--model", "m", "--commit", "abc123", "--to", "HEAD~1"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := config.Parse(tt.args, emptyEnv)
			if err == nil {
				t.Fatal("Parse() error = nil, want usage error")
			}
			if !strings.HasPrefix(err.Error(), "usage:") {
				t.Errorf("Parse() error = %q, want prefix %q", err.Error(), "usage:")
			}
		})
	}
}

func TestParseToEnvRequiresFrom(t *testing.T) {
	_, err := config.Parse([]string{"--model", "m"}, func(key string) string {
		if key == "CODE_REVIEW_TO" {
			return "HEAD~1"
		}
		return ""
	})
	if err == nil {
		t.Fatal("Parse() error = nil, want usage error for CODE_REVIEW_TO without --from")
	}
	if !strings.Contains(err.Error(), "--to requires --from") {
		t.Errorf("Parse() error = %q, want --to/--from contract error", err.Error())
	}
}

// writeEnvFile ghi content vào một file .env trong temp dir của test.
func writeEnvFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "test.env")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	return path
}

func TestParseEnvFileProvidesValues(t *testing.T) {
	path := writeEnvFile(t, ""+
		"# comment line\n"+
		"\n"+
		"export CODE_REVIEW_API_KEY=file-key\n"+
		"CODE_REVIEW_CONCURRENCY = 9\n"+
		"NOT_A_CONFIG_VAR=ignored\n")
	cfg, err := config.Parse([]string{"--model", "m", "--env-file", path}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "file-key" {
		t.Errorf("APIKey = %q, want %q from env file", cfg.APIKey, "file-key")
	}
	if cfg.Concurrency != 9 {
		t.Errorf("Concurrency = %d, want 9 from env file", cfg.Concurrency)
	}
}

func TestParseEnvFilePrecedence(t *testing.T) {
	first := writeEnvFile(t, "CODE_REVIEW_MODEL=first\nCODE_REVIEW_TIMEOUT=10s\n")
	second := writeEnvFile(t, "CODE_REVIEW_MODEL=second\n")

	// File sau đè file trước; biến chỉ có ở file đầu vẫn giữ.
	cfg, err := config.Parse([]string{
		"--model", "flag-model", "--env-file", first, "--env-file", second,
	}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Model != "flag-model" {
		t.Errorf("Model = %q, want flag value %q (flag beats env file)", cfg.Model, "flag-model")
	}
	if cfg.Timeout != 10*time.Second {
		t.Errorf("Timeout = %v, want 10s from first file (later file only overrides its own keys)", cfg.Timeout)
	}

	// Process env thắng env file.
	cfg, err = config.Parse([]string{
		"--env-file", first,
	}, func(key string) string {
		if key == "CODE_REVIEW_TIMEOUT" {
			return "45s"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Timeout != 45*time.Second {
		t.Errorf("Timeout = %v, want 45s (process env beats env file)", cfg.Timeout)
	}
}

func TestParseEnvFileExpansion(t *testing.T) {
	host := writeEnvFile(t, "CODE_REVIEW_BASE_URL=https://api.example.com\n")
	expanded := writeEnvFile(t, ""+
		"CODE_REVIEW_API_KEY=${CODE_REVIEW_BASE_URL}/v1\n"+
		"CODE_REVIEW_FROM=$CODE_REVIEW_BASE_URL\n"+
		"CODE_REVIEW_OUTPUT=${CODE_REVIEW_UNDEFINED_VAR}\n"+
		"CODE_REVIEW_COMMIT='$CODE_REVIEW_BASE_URL'\n")
	// Expand ưu tiên process env theo thứ tự ưu tiên tổng thể; process env
	// rỗng ở đây nên giá trị lấy từ file trước.
	cfg, err := config.Parse([]string{
		"--model", "m", "--env-file", host, "--env-file", expanded,
	}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "https://api.example.com/v1" {
		t.Errorf("APIKey = %q, want expansion from earlier file", cfg.APIKey)
	}
	if cfg.From != "https://api.example.com" {
		t.Errorf("From = %q, want $NAME expansion from earlier file", cfg.From)
	}
	if cfg.Output != "-" {
		t.Errorf("Output = %q, want default (undefined var expands to empty)", cfg.Output)
	}
	if cfg.Commit != "$CODE_REVIEW_BASE_URL" {
		t.Errorf("Commit = %q, want literal (single quotes disable expansion)", cfg.Commit)
	}

	// Process env thắng file nên ${VAR} trong file nhận giá trị process env
	// dù biến cũng được định nghĩa trong file.
	proc := writeEnvFile(t, "CODE_REVIEW_BASE_URL=https://file.example\nCODE_REVIEW_API_KEY=${CODE_REVIEW_BASE_URL}\n")
	cfg, err = config.Parse([]string{"--model", "m", "--env-file", proc}, func(key string) string {
		if key == "CODE_REVIEW_BASE_URL" {
			return "http://process.example"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "http://process.example" {
		t.Errorf("APIKey = %q, want expansion from process env", cfg.APIKey)
	}
}

func TestParseEnvFileMissingIsUsageError(t *testing.T) {
	_, err := config.Parse([]string{"--model", "m", "--env-file", "/nonexistent/x.env"}, emptyEnv)
	if err == nil {
		t.Fatal("Parse() error = nil, want usage error for missing env file")
	}
	if !strings.HasPrefix(err.Error(), "usage:") {
		t.Errorf("Parse() error = %q, want prefix %q", err.Error(), "usage:")
	}
}

// initGitRepo tạo repo git rỗng tại dir.
func initGitRepo(t *testing.T, dir string) {
	t.Helper()
	cmd := exec.CommandContext(context.Background(), "git", "init", "-q")
	cmd.Dir = dir
	if err := cmd.Run(); err != nil {
		t.Fatalf("git init() error = %v", err)
	}
}

func TestParseAutoLoadsRootDotEnv(t *testing.T) {
	dir := t.TempDir()
	initGitRepo(t, dir)
	if err := os.WriteFile(filepath.Join(dir, ".env"), []byte("CODE_REVIEW_API_KEY=auto-key\n"), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	t.Chdir(dir)

	cfg, err := config.Parse([]string{"--model", "m"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "auto-key" {
		t.Errorf("APIKey = %q, want %q from auto-loaded root .env", cfg.APIKey, "auto-key")
	}
	if len(cfg.EnvFiles) != 1 || cfg.EnvFiles[0] != filepath.Join(dir, ".env") {
		t.Errorf("EnvFiles = %v, want [%s]", cfg.EnvFiles, filepath.Join(dir, ".env"))
	}

	// Process env vẫn thắng auto-load, cờ vẫn thắng process env.
	cfg, err = config.Parse([]string{"--model", "m"}, func(key string) string {
		if key == "CODE_REVIEW_API_KEY" {
			return "env-key"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "env-key" {
		t.Errorf("APIKey = %q, want %q (process env beats auto-loaded .env)", cfg.APIKey, "env-key")
	}

	// --env-file tường minh thay thế auto-load.
	explicit := writeEnvFile(t, "CODE_REVIEW_API_KEY=explicit-key\n")
	cfg, err = config.Parse([]string{"--model", "m", "--env-file", explicit}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "explicit-key" {
		t.Errorf("APIKey = %q, want %q (--env-file replaces auto-load)", cfg.APIKey, "explicit-key")
	}
	if len(cfg.EnvFiles) != 1 || cfg.EnvFiles[0] != explicit {
		t.Errorf("EnvFiles = %v, want [%s] (no auto-loaded file)", cfg.EnvFiles, explicit)
	}
}

func TestParseAutoLoadOnlyReadsDotEnv(t *testing.T) {
	dir := t.TempDir()
	initGitRepo(t, dir)
	local := filepath.Join(dir, ".env.local")
	if err := os.WriteFile(local, []byte("CODE_REVIEW_API_KEY=local-key\nCODE_REVIEW_CONCURRENCY=9\n"), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	t.Chdir(dir)

	// (a) Chỉ có .env.local (không có .env): auto-load không nhặt — config
	// chỉ đến từ cờ và process env.
	cfg, err := config.Parse([]string{"--model", "m"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "" {
		t.Errorf("APIKey = %q, want empty (.env.local must not auto-load)", cfg.APIKey)
	}
	if cfg.Concurrency != 4 {
		t.Errorf("Concurrency = %d, want default 4 (.env.local must not auto-load)", cfg.Concurrency)
	}
	if len(cfg.EnvFiles) != 0 {
		t.Errorf("EnvFiles = %v, want none", cfg.EnvFiles)
	}

	// (b) .env và .env.local cùng tồn tại: auto-load chỉ đọc .env, không
	// đọc biến thể .env.local.
	root := filepath.Join(dir, ".env")
	if err := os.WriteFile(root, []byte("CODE_REVIEW_API_KEY=root-key\n"), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	cfg, err = config.Parse([]string{"--model", "m"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "root-key" {
		t.Errorf("APIKey = %q, want %q from auto-loaded .env", cfg.APIKey, "root-key")
	}
	if cfg.Concurrency != 4 {
		t.Errorf("Concurrency = %d, want default 4 (.env.local must stay unread)", cfg.Concurrency)
	}
	if len(cfg.EnvFiles) != 1 || cfg.EnvFiles[0] != root {
		t.Errorf("EnvFiles = %v, want [%s] only", cfg.EnvFiles, root)
	}

	// (c) Đường dẫn tường minh --env-file .env.local vẫn được load.
	cfg, err = config.Parse([]string{"--model", "m", "--env-file", local}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.APIKey != "local-key" || cfg.Concurrency != 9 {
		t.Errorf("APIKey/Concurrency = %q/%d, want local-key/9 from explicit --env-file", cfg.APIKey, cfg.Concurrency)
	}
	if len(cfg.EnvFiles) != 1 || cfg.EnvFiles[0] != local {
		t.Errorf("EnvFiles = %v, want [%s]", cfg.EnvFiles, local)
	}
}

func TestParseHelpReturnsUsageText(t *testing.T) {
	_, err := config.Parse([]string{"-h"}, emptyEnv)
	if err == nil {
		t.Fatal("Parse(-h) error = nil, want usage text as error")
	}
	for _, want := range []string{"-model", "-format", "-concurrency"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("Parse(-h) error missing flag %q in usage text:\n%s", want, err.Error())
		}
	}
}

func TestParseEffort(t *testing.T) {
	// Cờ hợp lệ.
	cfg, err := config.Parse([]string{"--model", "m", "--effort", "high"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Effort != "high" {
		t.Errorf("Effort = %q, want %q", cfg.Effort, "high")
	}

	// Env tự hỗ trợ qua VisitAll.
	cfg, err = config.Parse([]string{"--model", "m"}, func(key string) string {
		if key == "CODE_REVIEW_EFFORT" {
			return "low"
		}
		return ""
	})
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Effort != "low" {
		t.Errorf("Effort = %q, want %q from env", cfg.Effort, "low")
	}

	// Giá trị ngoài enum bị chặn.
	_, err = config.Parse([]string{"--model", "m", "--effort", "ultra"}, emptyEnv)
	if err == nil || err.Error() != `usage: invalid --effort "ultra" (want low, medium, or high)` {
		t.Errorf("Parse() error = %v, want exact effort enum error", err)
	}
}

// writeTextFile ghi content vào một file trong temp dir của test.
func writeTextFile(t *testing.T, name, content string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}
	return p
}

func TestParseBackgroundFileWinsOverFlag(t *testing.T) {
	path := writeTextFile(t, "bg.txt", "file context\n")
	cfg, err := config.Parse([]string{
		"--model", "m",
		"--background", "flag context",
		"--background-file", path,
	}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Background != "file context\n" {
		t.Errorf("Background = %q, want file content (file beats flag)", cfg.Background)
	}
	if cfg.BackgroundFile != path {
		t.Errorf("BackgroundFile = %q, want %q", cfg.BackgroundFile, path)
	}

	// Chỉ có cờ → dùng văn bản cờ.
	cfg, err = config.Parse([]string{"--model", "m", "--background", "flag context"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Background != "flag context" {
		t.Errorf("Background = %q, want flag text when no file", cfg.Background)
	}
}

func TestParseBackgroundSanitizesControlAndZeroWidth(t *testing.T) {
	cfg, err := config.Parse([]string{
		"--model", "m",
		"--background", "a\x00b\x07c\nd\te" + "\u200b\u200c\ufeff" + "f",
	}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Background != "abc\nd\tef" {
		t.Errorf("Background = %q, want %q (strip control except \\n\\t and zero-width)", cfg.Background, "abc\nd\tef")
	}
}

func TestParseBackgroundHardCap(t *testing.T) {
	// Trần cứng 8000 ký tự: 8000 giữ nguyên, 8001 lỗi usage.
	ok := strings.Repeat("a", 8000)
	cfg, err := config.Parse([]string{"--model", "m", "--background", ok}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil at 8000 characters", err)
	}
	if len(cfg.Background) != 8000 {
		t.Errorf("Background length = %d, want 8000 (full text kept)", len(cfg.Background))
	}

	_, err = config.Parse([]string{"--model", "m", "--background", ok + "b"}, emptyEnv)
	if err == nil || err.Error() != "usage: background exceeds 8000 characters" {
		t.Errorf("Parse() error = %v, want exact 8000 character cap error", err)
	}
}

func TestParseBackgroundFileCaps(t *testing.T) {
	// Trần 1 MiB tính trên kích thước file.
	big := writeTextFile(t, "big.txt", strings.Repeat("a", 1<<20+1))
	_, err := config.Parse([]string{"--model", "m", "--background-file", big}, emptyEnv)
	if err == nil || err.Error() != "usage: background file "+big+" exceeds 1 MiB" {
		t.Errorf("Parse() error = %v, want exact 1 MiB cap error", err)
	}

	// Trần cứng 8000 ký tự áp cho cả văn bản từ file.
	long := writeTextFile(t, "long.txt", strings.Repeat("a", 8001))
	_, err = config.Parse([]string{"--model", "m", "--background-file", long}, emptyEnv)
	if err == nil || err.Error() != "usage: background exceeds 8000 characters" {
		t.Errorf("Parse() error = %v, want 8000 character cap error from file text", err)
	}

	// File không đọc được → usage error.
	_, err = config.Parse([]string{"--model", "m", "--background-file", "/nonexistent/bg.txt"}, emptyEnv)
	if err == nil || !strings.HasPrefix(err.Error(), "usage: cannot read background file ") {
		t.Errorf("Parse() error = %v, want usage: cannot read background file", err)
	}
}

func TestParseRuleValidation(t *testing.T) {
	// File không tồn tại → usage error từ rules.LoadFile.
	_, err := config.Parse([]string{"--model", "m", "--rule", "/nonexistent/rule.json"}, emptyEnv)
	if err == nil || !strings.HasPrefix(err.Error(), "usage: invalid rule file ") {
		t.Errorf("Parse() error = %v, want usage: invalid rule file", err)
	}

	// File hợp lệ được chấp nhận và giữ nguyên đường dẫn.
	valid := writeTextFile(t, "rule.json", `{"rules": [{"path": "**/*.go", "rule": "go"}]}`)
	cfg, err := config.Parse([]string{"--model", "m", "--rule", valid}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Rule != valid {
		t.Errorf("Rule = %q, want %q", cfg.Rule, valid)
	}

	// --rule rỗng không tự động nạp gì (auto-load thuộc wave sau).
	cfg, err = config.Parse([]string{"--model", "m"}, emptyEnv)
	if err != nil {
		t.Fatalf("Parse() error = %v, want nil", err)
	}
	if cfg.Rule != "" {
		t.Errorf("Rule = %q, want empty default", cfg.Rule)
	}
}
