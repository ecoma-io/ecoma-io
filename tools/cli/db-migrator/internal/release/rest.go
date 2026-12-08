package release

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
)

const (
	restPageSize = 100
	maxPages     = 100
)

type restRelease struct {
	TagName    string      `json:"tag_name"`
	Draft      bool        `json:"draft"`
	Prerelease bool        `json:"prerelease"`
	Assets     []restAsset `json:"assets"`
}

type restAsset struct {
	Name               string `json:"name"`
	BrowserDownloadURL string `json:"browser_download_url"`
}

// RESTStore là adapter GitHub REST API.
type RESTStore struct {
	apiBase string
	repo    string
	token   string
	client  *http.Client
}

// NewRESTStore tạo adapter; token trống nghĩa là gọi anonymous; client nil
// thì dùng http.Client mặc định.
func NewRESTStore(apiBase, repo, token string, client *http.Client) *RESTStore {
	if client == nil {
		client = http.DefaultClient
	}
	return &RESTStore{apiBase: apiBase, repo: repo, token: token, client: client}
}

func (s *RESTStore) do(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, fmt.Errorf("build github request %s: %w", url, err)
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if s.token != "" {
		req.Header.Set("Authorization", "Bearer "+s.token)
	}
	resp, err := s.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("github request %s: %w", url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("github response %s: %w", url, err)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("github request %s: unexpected HTTP %d", url, resp.StatusCode)
	}
	return body, nil
}

// ListReleases liệt kê toàn bộ release, phân trang tới trang trống.
func (s *RESTStore) ListReleases(ctx context.Context) ([]Release, error) {
	var out []Release
	for page := 1; page <= maxPages; page++ {
		u := s.apiBase + "/repos/" + url.PathEscape(s.repo) + "/releases?per_page=" + strconv.Itoa(restPageSize) + "&page=" + strconv.Itoa(page)
		body, err := s.do(ctx, u)
		if err != nil {
			return nil, err
		}
		var pageReleases []restRelease
		if err := json.Unmarshal(body, &pageReleases); err != nil {
			return nil, fmt.Errorf("github releases page %d: invalid JSON: %w", page, err)
		}
		if len(pageReleases) == 0 {
			return out, nil
		}
		for _, rr := range pageReleases {
			if rr.TagName == "" {
				return nil, fmt.Errorf("github releases page %d: release entry missing tag_name", page)
			}
			r := Release{Tag: rr.TagName, Draft: rr.Draft, Prerelease: rr.Prerelease}
			for _, ra := range rr.Assets {
				r.Assets = append(r.Assets, Asset{Name: ra.Name, URL: ra.BrowserDownloadURL})
			}
			out = append(out, r)
		}
	}
	return out, fmt.Errorf("github releases: exceeded %d pages, listing appears truncated", maxPages)
}

// DownloadAsset tải asset qua browser_download_url; redirect được http.Client
// tự theo dõi (path 302).
func (s *RESTStore) DownloadAsset(ctx context.Context, _ Release, a Asset) ([]byte, error) {
	if a.URL == "" {
		return nil, fmt.Errorf("asset %s has no download URL", a.Name)
	}
	return s.do(ctx, a.URL)
}
