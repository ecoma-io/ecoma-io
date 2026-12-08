package release

import "context"

// Asset là một file đính kèm release; URL mang ngữ nghĩa riêng của adapter.
type Asset struct {
	Name string
	URL  string
}

// Release là một GitHub release ở dạng tối giản cho PoC.
type Release struct {
	Tag        string
	Draft      bool
	Prerelease bool
	Assets     []Asset
}

// Asset trả về asset theo tên; missing trả về false.
func (r Release) Asset(name string) (Asset, bool) {
	for _, a := range r.Assets {
		if a.Name == name {
			return a, true
		}
	}
	return Asset{}, false
}

// Store là seam duy nhất mà domain logic dùng để nói chuyện với hệ thống
// release; mọi adapter (REST, gh CLI) cài interface này và phải có khả năng
// chạy hoàn toàn offline trong test.
type Store interface {
	ListReleases(ctx context.Context) ([]Release, error)
	DownloadAsset(ctx context.Context, r Release, a Asset) ([]byte, error)
}
