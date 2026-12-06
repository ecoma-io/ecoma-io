// Package config parse cờ dòng lệnh và biến môi trường thành Config cho
// một lần chạy review.
package config

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"ecoma.io/tools/cli/code-review/internal/rules"
)

// Config chứa toàn bộ tham số của một lần chạy review.
type Config struct {
	BaseURL, APIKey, Model, Format, Output string
	Mode                                   string // "workspace" | "commit" | "range"
	Commit, From, To                       string
	Timeout                                time.Duration
	Concurrency, MaxRounds                 int
	MaxTokensBudget                        int64
	DiffContext, MaxRetries                int
	// Effort là preset mức độ kỹ lưỡng review ("low"|"medium"|"high").
	// Background là ngữ cảnh nghiệp vụ/yêu cầu đã phân giải: file
	// --background-file thắng văn bản --background. BackgroundFile giữ
	// đường dẫn gốc; Rule là đường dẫn rule.json tường minh.
	Effort, Background, BackgroundFile, Rule string
	// EnvFiles là các file .env đã load; chỉ có ý nghĩa trong Parse, không
	// được engine bên dưới dùng.
	EnvFiles []string
}

// Parse dựng Config từ args (không tên chương trình) và hàm tra biến môi
// trường. Thứ tự ưu tiên: default < biến môi trường < cờ CLI: env chỉ áp
// dụng cho cờ không được truyền trên dòng lệnh. Mọi cờ cấu hình đều có biến
// môi trường tương ứng với prefix "CODE_REVIEW_", tên env suy ra từ tên cờ
// bằng cách viết hoa và thay gạch nối bằng gạch dưới (--max-tokens-budget →
// CODE_REVIEW_MAX_TOKENS_BUDGET). Lỗi cú pháp cờ, giá trị env sai định dạng
// hoặc sai hợp đồng trả về error có tiền tố "usage:"; --help/-h trả về
// error chứa nguyên văn usage.
func Parse(args []string, env func(string) string) (Config, error) {
	var (
		cfg Config
		buf strings.Builder
	)

	fs := flag.NewFlagSet("ecoma-code-review", flag.ContinueOnError)
	fs.SetOutput(&buf)
	fs.StringVar(&cfg.BaseURL, "base-url", "", "LLM API base URL")
	fs.StringVar(&cfg.APIKey, "api-key", "", "LLM API key")
	fs.StringVar(&cfg.Model, "model", "", "LLM model name (required)")
	fs.StringVar(&cfg.Format, "format", "text", "output format: text, json, or sarif")
	fs.StringVar(&cfg.Output, "output", "-", "output file path, or - for stdout")
	fs.StringVar(&cfg.Commit, "commit", "", "review a single commit")
	fs.StringVar(&cfg.From, "from", "", "range start ref, enables range mode")
	fs.StringVar(&cfg.To, "to", "HEAD", "range end ref, range mode only")
	fs.DurationVar(&cfg.Timeout, "timeout", 120*time.Second, "per-request timeout for model API calls")
	fs.IntVar(&cfg.Concurrency, "concurrency", 4, "number of groups reviewed in parallel")
	fs.IntVar(&cfg.MaxRounds, "max-rounds", 20, "maximum agent rounds per group")
	fs.Int64Var(&cfg.MaxTokensBudget, "max-tokens-budget", 1_000_000, "total token budget for the run")
	fs.IntVar(&cfg.DiffContext, "diff-context", 3, "context lines around each hunk")
	fs.IntVar(&cfg.MaxRetries, "max-retries", 3, "maximum retries per LLM request")
	fs.StringVar(&cfg.Effort, "effort", "medium", "review effort preset: low, medium, or high")
	fs.StringVar(&cfg.Background, "background", "", "requirement or business context text for the review")
	fs.StringVar(&cfg.BackgroundFile, "background-file", "", "file with requirement or business context; wins over --background")
	fs.StringVar(&cfg.Rule, "rule", "", "explicit path to rule.json (content loaded in a later stage)")
	var envFiles envFilesFlag
	fs.Var(&envFiles, "env-file", "load .env files; repeatable, later files override earlier ones")

	if err := fs.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			// Trả nguyên văn usage (đã ghi vào buf) thay vì lỗi "usage:" để
			// caller phân biệt help với lỗi cú pháp.
			return cfg, errors.New(buf.String())
		}
		return cfg, fmt.Errorf("usage: %w", err)
	}

	// Chế độ: --commit thắng --from, thiếu cả hai thì workspace. set ghi
	// nguồn đã đặt giá trị (cờ hoặc env) để validate áp hợp đồng bất kể
	// nguồn, ví dụ --to đòi kèm --from.
	set := map[string]bool{}
	fs.Visit(func(f *flag.Flag) { set[f.Name] = true })

	// Auto-load: khi --env-file không được truyền, nạp .env ở repo root nếu
	// có; nguồn chỉ định tường minh qua --env-file thay thế hoàn toàn
	// auto-load.
	if len(envFiles) == 0 {
		if p, ok := autoEnvFile(); ok {
			envFiles = envFilesFlag{p}
		}
	}
	cfg.EnvFiles = envFiles

	// File .env mở rộng nguồn env lookup: process env thắng giá trị file,
	// còn giữa các file thì file sau đè file trước.
	if len(envFiles) > 0 {
		vars, err := loadEnvFiles(envFiles, env)
		if err != nil {
			return cfg, err
		}
		base := env
		env = func(key string) string {
			if v := base(key); v != "" {
				return v
			}
			return vars[key]
		}
	}

	var envErr error
	fs.VisitAll(func(f *flag.Flag) {
		if envErr != nil || set[f.Name] {
			return
		}
		key := "CODE_REVIEW_" + strings.ToUpper(strings.ReplaceAll(f.Name, "-", "_"))
		if v := env(key); v != "" {
			set[f.Name] = true
			if err := f.Value.Set(v); err != nil {
				envErr = fmt.Errorf("usage: invalid %s: %w", key, err)
			}
		}
	})
	if envErr != nil {
		return cfg, envErr
	}

	// --rule chỉ validate file tồn tại và parse được; nội dung được nạp ở
	// giai đoạn sau (report).
	if cfg.Rule != "" {
		if _, err := rules.LoadFile(cfg.Rule); err != nil {
			//nolint:wrapcheck // lỗi đã mang ngữ cảnh đầy đủ và tiền tố
			// "usage:" là hợp đồng exit code 2; wrap thêm sẽ phá tiền tố.
			return cfg, err
		}
	}

	// Ngữ cảnh nghiệp vụ: file thắng văn bản cờ; hai nguồn cùng đi qua
	// sanitize và trần 8000 ký tự. Trần mềm 2000 ký tự không lỗi ở đây;
	// report log warning.
	bg, err := resolveBackground(cfg)
	if err != nil {
		return cfg, err
	}
	cfg.Background = bg

	switch {
	case cfg.Commit != "":
		cfg.Mode = "commit"
	case cfg.From != "":
		cfg.Mode = "range"
	default:
		cfg.Mode = "workspace"
	}

	if err := validate(cfg, set); err != nil {
		return cfg, err
	}
	return cfg, nil
}

func resolveBackground(cfg Config) (string, error) {
	switch {
	case cfg.BackgroundFile != "":
		return loadBackgroundFile(cfg.BackgroundFile)
	case cfg.Background != "":
		return sanitizeBackground(cfg.Background)
	}
	return "", nil
}

func validate(cfg Config, set map[string]bool) error {
	if cfg.Model == "" {
		return errors.New("usage: --model is required")
	}
	switch cfg.Format {
	case "text", "json", "sarif":
	default:
		return fmt.Errorf("usage: invalid --format %q (want text, json, or sarif)", cfg.Format)
	}
	if cfg.Timeout <= 0 {
		return errors.New("usage: --timeout must be positive")
	}
	if cfg.Concurrency <= 0 {
		return errors.New("usage: --concurrency must be positive")
	}
	if cfg.MaxRounds <= 0 {
		return errors.New("usage: --max-rounds must be positive")
	}
	if cfg.MaxTokensBudget <= 0 {
		return errors.New("usage: --max-tokens-budget must be positive")
	}
	if cfg.DiffContext <= 0 {
		return errors.New("usage: --diff-context must be positive")
	}
	if cfg.MaxRetries <= 0 {
		return errors.New("usage: --max-retries must be positive")
	}
	switch cfg.Effort {
	case "low", "medium", "high":
	default:
		return fmt.Errorf("usage: invalid --effort %q (want low, medium, or high)", cfg.Effort)
	}
	// Hợp đồng mode: --commit thắng --from nên hai cờ cùng giá trị không
	// phải lỗi; chỉ chặn --to dùng ngoài range mode.
	if set["to"] && cfg.Mode != "range" {
		return errors.New("usage: --to requires --from (range mode only)")
	}
	return nil
}

// envFilesFlag là flag.Value lặp được cho --env-file: mỗi lần Set thêm một
// (hoặc nhiều, phân tách bằng dấu phẩy) đường dẫn, giữ nguyên thứ tự.
type envFilesFlag []string

func (f *envFilesFlag) String() string { return strings.Join(*f, ",") }

func (f *envFilesFlag) Set(v string) error {
	for p := range strings.SplitSeq(v, ",") {
		if p = strings.TrimSpace(p); p != "" {
			*f = append(*f, p)
		}
	}
	return nil
}

const (
	maxBackgroundBytes = 1 << 20
	maxBackgroundRunes = 8000
)

func loadBackgroundFile(path string) (string, error) {
	// #nosec G304 -- đọc file do người dùng chỉ định qua --background-file
	// là mục đích của hàm; lỗi đọc được bọc thành usage error ngay dưới.
	data, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("usage: cannot read background file %s: %w", path, err)
	}
	if len(data) > maxBackgroundBytes {
		return "", fmt.Errorf("usage: background file %s exceeds 1 MiB", path)
	}
	return sanitizeBackground(string(data))
}

// sanitizeBackground loại ký tự điều khiển (giữ \n \t) và ký tự zero-width
// khỏi văn bản ngữ cảnh, rồi kiểm tra trần cứng 8000 ký tự. Trần mềm 2000
// ký tự giữ nguyên văn bản, không lỗi; report log warning.
func sanitizeBackground(s string) (string, error) {
	s = strings.Map(func(r rune) rune {
		if (r != '\n' && r != '\t' && unicode.IsControl(r)) || isZeroWidth(r) {
			return -1
		}
		return r
	}, s)
	if utf8.RuneCountInString(s) > maxBackgroundRunes {
		return "", errors.New("usage: background exceeds 8000 characters")
	}
	return s, nil
}

// isZeroWidth nhận diện các ký tự zero-width thường dùng để giấu payload
// trong văn bản dán vào prompt.
func isZeroWidth(r rune) bool {
	switch r {
	case '\u200b', '\u200c', '\u200d', '\u2060', '\ufeff':
		return true
	}
	return false
}
