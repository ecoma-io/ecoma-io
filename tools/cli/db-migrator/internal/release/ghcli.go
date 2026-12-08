package release

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"ecoma.io/tools/cli/db-migrator/internal/schema"
)

const ghPageSize = 100

type ghReleaseJSON struct {
	TagName    string `json:"tagName"`
	Draft      bool   `json:"isDraft"`
	Prerelease bool   `json:"isPrerelease"`
}

// GHStore là adapter gọi executable `gh`; surface lệnh do PoC định nghĩa và
// được mô phỏng bởi fake gh trong test (không bao giờ gọi gh thật trong test).
type GHStore struct {
	bin     string
	timeout time.Duration
}

// NewGHStore tạo adapter với timeout cho từng lệnh.
func NewGHStore(bin string, timeout time.Duration) *GHStore {
	if timeout <= 0 {
		timeout = 30 * time.Second
	}
	return &GHStore{bin: bin, timeout: timeout}
}

func (s *GHStore) run(ctx context.Context, args ...string) (string, error) {
	cctx, cancel := context.WithTimeout(ctx, s.timeout)
	defer cancel()
	var stdout, stderr bytes.Buffer
	// #nosec G204 -- Why: bản chất của gh adapter là chạy executable do caller
	// cấu hình (đường dẫn gh hoặc fake gh trong test); Safety: argv là chuỗi
	// cờ cố định của PoC, không ghép input người dùng vào shell; Scope: chỉ
	// duy nhất dòng exec này.
	cmd := exec.CommandContext(cctx, s.bin, args...)
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if cctx.Err() == context.DeadlineExceeded {
			return "", fmt.Errorf("gh %s: timed out after %s", strings.Join(args, " "), s.timeout)
		}
		return "", fmt.Errorf("gh %s: %w: %s", strings.Join(args, " "), err, msg)
	}
	return stdout.String(), nil
}

// ListReleases liệt kê release qua `gh release list`, phân trang tới trang
// trống; JSON trả về chỉ chứa tagName, isDraft, isPrerelease.
func (s *GHStore) ListReleases(ctx context.Context) ([]Release, error) {
	var out []Release
	for page := 1; page <= maxPages; page++ {
		output, err := s.run(ctx, "release", "list", "--limit", strconv.Itoa(ghPageSize), "--page", strconv.Itoa(page),
			"--json", "tagName,isDraft,isPrerelease")
		if err != nil {
			return nil, err
		}
		if strings.TrimSpace(output) == "" {
			return out, nil
		}
		var pageReleases []ghReleaseJSON
		if err := json.Unmarshal([]byte(output), &pageReleases); err != nil {
			return nil, fmt.Errorf("gh release list page %d: invalid JSON output: %w", page, err)
		}
		if len(pageReleases) == 0 {
			return out, nil
		}
		for _, gr := range pageReleases {
			if gr.TagName == "" {
				return nil, fmt.Errorf("gh release list page %d: release entry missing tagName", page)
			}
			out = append(out, Release{
				Tag:        gr.TagName,
				Draft:      gr.Draft,
				Prerelease: gr.Prerelease,
				Assets: []Asset{
					{Name: schema.ArtifactName},
					{Name: schema.ChecksumFileName},
				},
			})
		}
	}
	return out, fmt.Errorf("gh release list: exceeded %d pages", maxPages)
}

// DownloadAsset tải asset bằng `gh release download <tag> --pattern <name>
// --output -`; asset bytes ghi ra stdout.
func (s *GHStore) DownloadAsset(ctx context.Context, r Release, a Asset) ([]byte, error) {
	output, err := s.run(ctx, "release", "download", r.Tag, "--pattern", a.Name, "--output", "-")
	if err != nil {
		return nil, err
	}
	return []byte(output), nil
}
